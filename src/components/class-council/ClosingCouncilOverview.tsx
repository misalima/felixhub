"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowLeft, ArrowUpRight, BarChart3, BookOpenCheck, CalendarDays, CheckCircle2, ChevronDown, ChevronRight, ClipboardList, Download, FileCheck2, GraduationCap, Loader2, Megaphone, Printer, RefreshCw, RotateCcw, Search, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { FlowTargetBar, ItineraryToggleControl } from "@/components/class-council/FinalCouncilWidgets";
import { closingFlowTargetSummary, closingStatusLabel } from "@/lib/class-council/closingCouncil";
import { councilFetch } from "@/lib/class-council/client";
import { classStatusBadgeClass, classStatusLabel, shortSubjectName } from "@/lib/class-council/presentation";
import { classCouncilQueryKeys } from "@/hooks/useClassCouncils";
import type { CouncilPageData } from "@/services/server/classCouncilService";
import type { ClosingCouncilStatus } from "@/types/class-council";

const statusLabels: Record<string, string> = { draft: "Rascunho", preparation: "Preparação", in_progress: "Em andamento", completed: "Concluído", reopened: "Reaberto" };

type SummaryCardKey = "approved" | "partial_progression" | "conditional_approval" | "pending_decision" | "not_approved" | "for_deliberation";

const summaryCards: Array<{ key: SummaryCardKey; label: string; description: string; empty: string }> = [
  { key: "approved", label: "Aprovados", description: "Estudantes aprovados em todas as disciplinas.", empty: "Nenhum estudante aprovado." },
  { key: "partial_progression", label: "Progressão parcial", description: "Estudantes da 1ª e da 2ª séries com 1 a 4 disciplinas reprovadas.", empty: "Nenhum estudante em progressão parcial." },
  { key: "conditional_approval", label: "Em recuperação", description: "Estudantes com aprovação condicionada ao comparecimento para a prova pendente.", empty: "Nenhum estudante em recuperação." },
  { key: "pending_decision", label: "Aguardando decisão", description: "Estudantes com prova pendente ainda sem decisão do conselho.", empty: "Nenhum estudante aguardando decisão." },
  { key: "not_approved", label: "Reprovados", description: "Estudantes reprovados por nota, por frequência ou por desistência.", empty: "Nenhum estudante reprovado." },
  { key: "for_deliberation", label: "Para deliberação", description: "Estudantes que ainda não estão aprovados e ainda não foram marcados como discutidos.", empty: "Nenhum estudante para deliberação." },
];

function normalizeSearch(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").trim();
}

function studentMatchesCard(student: CouncilPageData["studentDetails"][number], key: SummaryCardKey) {
  const evaluation = student.closingEvaluation;
  if (!evaluation) return false;
  if (key === "not_approved") return evaluation.status === "failed_grade" || evaluation.status === "failed_attendance" || evaluation.status === "dropout";
  if (key === "for_deliberation") return evaluation.needsDeliberation;
  return evaluation.status === key;
}

function cardCount(summary: NonNullable<CouncilPageData["closingSummary"]>, key: SummaryCardKey) {
  if (key === "approved") return summary.approved;
  if (key === "partial_progression") return summary.partialProgression;
  if (key === "conditional_approval") return summary.conditionalApproval;
  if (key === "pending_decision") return summary.pendingDecision;
  if (key === "not_approved") return summary.notApproved;
  return summary.forDeliberation;
}

export function ClosingCouncilOverview({ data, councilId }: { data: CouncilPageData; councilId: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { council } = data;
  const summary = data.closingSummary;
  const [busy, setBusy] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [error, setError] = useState("");
  const [activeCard, setActiveCard] = useState<SummaryCardKey | null>(null);
  const [cardSearch, setCardSearch] = useState("");
  const activeCardMeta = summaryCards.find((card) => card.key === activeCard) ?? null;

  const cardStudents = useMemo(() => {
    if (!activeCard) return [];
    return data.studentDetails
      .filter((student) => studentMatchesCard(student, activeCard))
      .sort((a, b) => a.className.localeCompare(b.className, "pt-BR") || a.name.localeCompare(b.name, "pt-BR"));
  }, [activeCard, data.studentDetails]);

  const visibleCardStudents = useMemo(() => {
    const query = normalizeSearch(cardSearch);
    if (!query) return cardStudents;
    return cardStudents.filter((student) => {
      const evaluation = student.closingEvaluation;
      const subjects = [
        ...(evaluation?.failedSubjects.map((subject) => subject.subjectName) ?? []),
        ...(evaluation?.pendingExamSubjects.map((subject) => subject.subjectName) ?? []),
      ].join(" ");
      const status = evaluation ? closingStatusLabel(evaluation.status as ClosingCouncilStatus, evaluation.gradeLevel) : "";
      return normalizeSearch(`${student.name} ${student.enrollmentNumber} ${student.className} ${subjects} ${status} ${evaluation?.reasonLabel ?? ""}`).includes(query);
    });
  }, [cardSearch, cardStudents]);

  const cardGroups = useMemo(() => {
    const groups: Array<{ classId: string; className: string; students: typeof visibleCardStudents }> = [];
    for (const student of visibleCardStudents) {
      const current = groups.at(-1);
      if (current && current.classId === student.classId) current.students.push(student);
      else groups.push({ classId: student.classId, className: student.className, students: [student] });
    }
    return groups;
  }, [visibleCardStudents]);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: classCouncilQueryKeys.overview(councilId) }),
      queryClient.invalidateQueries({ queryKey: classCouncilQueryKeys.list() }),
    ]);
  };

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setError("");
    try {
      await action();
      await refresh();
      toast.success(success);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível concluir a ação.");
    } finally {
      setBusy(false);
    }
  }

  async function updateFlowTarget(next: number | null) {
    setSavingSettings(true);
    try {
      await councilFetch(`/api/class-councils/${councilId}`, { method: "PATCH", body: JSON.stringify({ flowTargetRate: next }) });
      await refresh();
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Não foi possível salvar a meta de fluxo.");
    } finally {
      setSavingSettings(false);
    }
  }

  async function updateItineraries(next: boolean) {
    setSavingSettings(true);
    try {
      await councilFetch(`/api/class-councils/${councilId}`, { method: "PATCH", body: JSON.stringify({ considerFormativeItineraries: next }) });
      await refresh();
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Não foi possível salvar a configuração dos itinerários.");
    } finally {
      setSavingSettings(false);
    }
  }

  const cards = summary ? summaryCards.map((card) => ({ ...card, value: cardCount(summary, card.key) })) : [];

  const reports = [
    { href: `/hub/conselhos/${councilId}/imprimir`, label: "Relatório de decisões", description: "Decisões por turma e estudante", icon: Printer },
    { href: `/hub/conselhos/${councilId}/recuperacao/imprimir`, label: "Estudantes em recuperação", description: "Quem deve comparecer para prova pendente", icon: ClipboardList },
    { href: `/hub/conselhos/${councilId}/fluxo/imprimir`, label: "Relatório de fluxo", description: "Fluxo por turma do conselho final", icon: BarChart3 },
    { href: `/hub/conselhos/${councilId}/divulgacao/imprimir`, label: "Divulgação alunos", description: "Situação de cada estudante", icon: Megaphone },
    { href: `/hub/conselhos/${councilId}/divulgacao-professores/imprimir`, label: "Divulgação professores", description: "Pendências por turma e disciplina", icon: GraduationCap },
    { href: `/hub/conselhos/${councilId}/ajustes/imprimir`, label: "Relatório de ajustes", description: "Decisões por disciplina do conselho", icon: ClipboardList },
  ];
  const completed = data.classes.filter((item) => item.status === "completed").length;

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <Button variant="ghost" asChild className="mb-4"><Link href="/hub/conselhos"><ArrowLeft className="h-4 w-4" />Todos os conselhos</Link></Button>
      <div className="mb-7 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold">{council.school_year} · Conselho final</h1>
            <Badge>{statusLabels[council.status] ?? council.status}</Badge>
          </div>
          <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground"><CalendarDays className="h-4 w-4" />{new Date(`${council.meeting_date}T12:00:00`).toLocaleDateString("pt-BR")} · Ensino Regular</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {council.current_import_id && (
            <Button variant="outline" asChild>
              <Link href={`/hub/conselhos/${councilId}/monitoramento`}>
                <FileCheck2 className="h-4 w-4" />
                Monitoramento SAGEAL
              </Link>
            </Button>
          )}
          {council.current_import_id && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline"><Printer className="h-4 w-4" />Relatórios<ChevronDown className="h-4 w-4 opacity-70" /></Button></DropdownMenuTrigger>
              <DropdownMenuContent className="w-72">
                {reports.map((report, index) => (
                  <div key={report.href}>
                    {index === 2 && <DropdownMenuSeparator />}
                    <DropdownMenuItem asChild>
                      <Link href={report.href} className="items-start">
                        <report.icon className="mt-0.5 h-4 w-4 text-muted-foreground" />
                        <div><p className="font-medium leading-tight">{report.label}</p><p className="mt-0.5 text-xs text-muted-foreground">{report.description}</p></div>
                      </Link>
                    </DropdownMenuItem>
                  </div>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {!council.current_import_id
            ? <Button asChild><Link href={`/hub/conselhos/${councilId}/importar`}><Upload className="h-4 w-4" />Importar relatório</Link></Button>
            : council.status !== "completed" && <Button variant="outline" asChild><Link href={`/hub/conselhos/${councilId}/importar`}><RefreshCw className="h-4 w-4" />Nova versão</Link></Button>}
          {council.status === "completed" && (
            <Button variant="outline" disabled={busy} onClick={() => void run(() => councilFetch(`/api/class-councils/${councilId}/reopen`, { method: "POST", body: "{}" }), "Conselho reaberto.")}>
              <RotateCcw className="h-4 w-4" />Reabrir conselho
            </Button>
          )}
          {council.status !== "completed" && council.current_import_id && (
            <Button disabled={busy} onClick={() => void run(() => councilFetch(`/api/class-councils/${councilId}/complete`, { method: "POST", body: "{}" }), "Conselho final concluído.")}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}Concluir conselho
            </Button>
          )}
          <AlertDialog>
            <AlertDialogTrigger asChild><Button variant="outline" className="border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"><Trash2 className="h-4 w-4" />Excluir conselho</Button></AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader><AlertDialogTitle>Excluir este conselho final?</AlertDialogTitle><AlertDialogDescription>O conselho final de {council.school_year} sairá da listagem. O conselho do 4º bimestre permanece como está.</AlertDialogDescription></AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction className="bg-destructive text-white hover:bg-destructive/90" onClick={() => void run(async () => {
                  await councilFetch(`/api/class-councils/${councilId}`, { method: "DELETE" });
                  router.push("/hub/conselhos");
                }, "Conselho final excluído.")}>Excluir</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>

      {error && <div className="mb-5 flex items-center gap-2 rounded-xl bg-destructive/10 p-3 text-sm text-destructive"><AlertCircle className="h-4 w-4" />{error}</div>}

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        {summary && (
          <section className="flex flex-col justify-between gap-3 rounded-2xl border bg-white p-4 shadow-sm dark:bg-card">
            <div>
              <h2 className="text-sm font-semibold">Fluxo projetado</h2>
              <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                Acompanhamento em tempo real das decisões do conselho final. Quem ainda não está reprovado conta como aprovado no fluxo; só reprovação ou desistência reduzem a taxa.
                {summary.pendingDecision > 0 ? ` ${summary.pendingDecision} ${summary.pendingDecision === 1 ? "estudante aguarda" : "estudantes aguardam"} decisão.` : ""}
                {summary.conditionalApproval > 0 ? ` ${summary.conditionalApproval} ${summary.conditionalApproval === 1 ? "estudante está" : "estudantes estão"} em recuperação.` : ""}
              </p>
            </div>
            <FlowTargetBar
              summary={closingFlowTargetSummary(summary, council.flow_target_rate)}
              editable={council.status !== "completed"}
              saving={savingSettings}
              onSaveTarget={updateFlowTarget}
            />
          </section>
        )}
        <section className="rounded-2xl border bg-blue-50/60 p-4 dark:bg-blue-950/20">
          <div className="flex gap-3">
            <BookOpenCheck className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />
            <div>
              <h2 className="text-sm font-semibold">Critérios do conselho final</h2>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Na 1ª e na 2ª séries, o estudante fica retido com cinco ou mais disciplinas reprovadas; com até quatro, é aprovado com progressão parcial. Na 3ª série, precisa ser aprovado em todas as disciplinas. Frequência abaixo de 75% resulta em reprovação. Disciplinas em recuperação aparecem como prova pendente, e o conselho decide se aprova, reprova ou mantém a prova. A situação “Em recuperação” é marcada manualmente para quem será aprovado com a condição de comparecer à prova pendente.
              </p>
            </div>
          </div>
        </section>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 px-4 py-2.5">
        <p className="text-xs text-muted-foreground">
          {council.consider_formative_itineraries
            ? "Itinerários formativos estão contando normalmente nas decisões do conselho final."
            : "Itinerários formativos abaixo de 24 pontos não reprovam e entram automaticamente como aprovados."}
        </p>
        <ItineraryToggleControl checked={Boolean(council.consider_formative_itineraries)} disabled={council.status === "completed"} saving={savingSettings} onChange={(next) => void updateItineraries(next)} />
      </div>

      {cards.length > 0 && (
        <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {cards.map((card) => (
            <button
              key={card.key}
              type="button"
              onClick={() => { setCardSearch(""); setActiveCard(card.key); }}
              className="rounded-xl border bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-primary/40 hover:bg-muted/20 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-card"
            >
              <p className="text-2xl font-bold tabular-nums">{card.value}</p>
              <p className="text-sm text-muted-foreground">{card.label}</p>
              <span className="mt-2 block text-xs font-medium text-muted-foreground">Ver alunos</span>
            </button>
          ))}
        </div>
      )}

      <section>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="font-semibold">Turmas</h2>
          <span className="text-sm text-muted-foreground">{completed}/{data.classes.length} concluídas</span>
        </div>
        {data.classes.length === 0 ? (
          <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">Importe o relatório para criar as turmas.</div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {data.classes.map((item) => {
              const stats = [
                { label: "Aprovados", value: item.closingSummary?.approved ?? 0 },
                ...(item.grade_level !== 3 ? [{ label: "Prog. parcial", value: item.closingSummary?.partialProgression ?? 0 }] : []),
                { label: "Em recuperação", value: item.closingSummary?.conditionalApproval ?? 0 },
                { label: "Aguardando", value: item.closingSummary?.pendingDecision ?? 0 },
                { label: "Reprovados", value: item.closingSummary?.notApproved ?? 0 },
              ];
              return (
                <Link
                  key={item.id}
                  href={`/hub/conselhos/${councilId}/turmas/${item.id}`}
                  className="group flex flex-col rounded-2xl border bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-primary/50 hover:bg-muted/20 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-card"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-base font-semibold">{item.display_name}</p>
                      <p className="mt-0.5 truncate text-sm text-muted-foreground">
                        {item.official_code}
                        {item.studentCount != null ? ` · ${item.studentCount} ${item.studentCount === 1 ? "estudante" : "estudantes"}` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Badge variant="secondary" className={classStatusBadgeClass(item.status)}>{classStatusLabel(item.status)}</Badge>
                      <ChevronRight className="h-4 w-4 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5" />
                    </div>
                  </div>
                  {item.closingSummary && (
                    <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-3">
                      {stats.map((stat) => (
                        <div key={stat.label}>
                          <dt className="text-xs text-muted-foreground">{stat.label}</dt>
                          <dd className="text-sm font-semibold tabular-nums">{stat.value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </Link>
              );
            })}
          </div>
        )}
      </section>

      <Dialog open={activeCard !== null} onOpenChange={(open) => { if (!open) { setActiveCard(null); setCardSearch(""); } }}>
        <DialogContent className="grid max-h-[85vh] grid-rows-[auto_auto_minmax(0,1fr)] sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{activeCardMeta?.label}</DialogTitle>
            <DialogDescription>
              {cardStudents.length} {cardStudents.length === 1 ? "estudante" : "estudantes"}. {activeCardMeta?.description}
            </DialogDescription>
          </DialogHeader>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={cardSearch} onChange={(event) => setCardSearch(event.target.value)} placeholder="Buscar por nome, matrícula, turma ou disciplina" className="pl-9" />
          </div>
          <div className="min-h-0 space-y-4 overflow-y-auto pr-1">
            {cardGroups.map((group) => (
              <section key={group.classId}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{group.className}</h3>
                  <span className="text-xs text-muted-foreground tabular-nums">{group.students.length}</span>
                </div>
                <div className="space-y-2">
                  {group.students.map((student) => {
                    const evaluation = student.closingEvaluation;
                    const failed = evaluation?.failedSubjects ?? [];
                    const pending = evaluation?.pendingExamSubjects ?? [];
                    const showStatus = activeCard === "not_approved" || activeCard === "for_deliberation";
                    return (
                      <article key={student.enrollmentId} className="rounded-xl border bg-muted/20 p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-medium">{student.name}</p>
                            <p className="mt-0.5 text-sm text-muted-foreground">Matrícula {student.enrollmentNumber}</p>
                          </div>
                          <Button variant="ghost" size="sm" asChild className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground">
                            <Link href={`/hub/conselhos/${councilId}/turmas/${student.classId}`}>Abrir turma<ArrowUpRight className="h-3.5 w-3.5" /></Link>
                          </Button>
                        </div>
                        {showStatus && evaluation && (
                          <p className="mt-2 text-sm font-medium">{closingStatusLabel(evaluation.status as ClosingCouncilStatus, evaluation.gradeLevel)}</p>
                        )}
                        {evaluation?.reasonLabel && activeCard !== "approved" && (
                          <p className="mt-1 text-sm text-muted-foreground">{evaluation.reasonLabel}</p>
                        )}
                        {failed.length > 0 && (
                          <p className="mt-1 text-sm text-muted-foreground">
                            <span className="font-medium text-foreground">Reprovadas:</span> {failed.map((subject) => shortSubjectName(subject.subjectName)).join(", ")}
                          </p>
                        )}
                        {pending.length > 0 && (
                          <p className="mt-1 text-sm text-muted-foreground">
                            <span className="font-medium text-foreground">Provas pendentes:</span> {pending.map((subject) => shortSubjectName(subject.subjectName)).join(", ")}
                          </p>
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
            {visibleCardStudents.length === 0 && (
              <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
                {cardStudents.length === 0 ? activeCardMeta?.empty : "Nenhum estudante encontrado."}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {data.imports.length > 0 && (
        <section className="mt-6 rounded-2xl border bg-white p-5 dark:bg-card">
          <h2 className="font-semibold">Versões do relatório</h2>
          <p className="mt-1 text-sm text-muted-foreground">A reimportação mantém as decisões registradas no conselho final.</p>
          <div className="mt-4 divide-y rounded-xl border">
            {data.imports.map((item) => (
              <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <div>
                  <strong className="text-sm">Versão {item.version}</strong>
                  {item.id === council.current_import_id && <Badge variant="success" className="ml-2">Atual</Badge>}
                  <p className="mt-1 text-sm text-muted-foreground">{item.original_file_name}</p>
                </div>
                <Button variant="ghost" size="sm" asChild><a href={`/api/class-councils/${councilId}/imports/${item.id}/file`}><Download className="h-4 w-4" />Baixar</a></Button>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
