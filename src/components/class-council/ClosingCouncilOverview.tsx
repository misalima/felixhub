"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowLeft, BarChart3, BookOpenCheck, CalendarDays, CheckCircle2, ChevronDown, ChevronRight, ClipboardList, Download, GraduationCap, Loader2, Megaphone, Printer, RefreshCw, RotateCcw, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { FlowTargetBar, ItineraryToggleControl } from "@/components/class-council/FinalCouncilWidgets";
import { closingFlowTargetSummary } from "@/lib/class-council/closingCouncil";
import { councilFetch } from "@/lib/class-council/client";
import { classStatusBadgeClass, classStatusLabel } from "@/lib/class-council/presentation";
import { classCouncilQueryKeys } from "@/hooks/useClassCouncils";
import type { CouncilPageData } from "@/services/server/classCouncilService";

const statusLabels: Record<string, string> = { draft: "Rascunho", preparation: "Preparação", in_progress: "Em andamento", completed: "Concluído", reopened: "Reaberto" };

export function ClosingCouncilOverview({ data, councilId }: { data: CouncilPageData; councilId: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { council } = data;
  const summary = data.closingSummary;
  const [busy, setBusy] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [error, setError] = useState("");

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

  const cards = summary ? [
    { label: "Aprovados", value: summary.approved },
    { label: "Progressão parcial", value: summary.partialProgression },
    { label: "Em recuperação", value: summary.conditionalApproval },
    { label: "Aguardando decisão", value: summary.pendingDecision },
    { label: "Reprovados", value: summary.notApproved },
    { label: "Para deliberação", value: summary.forDeliberation },
  ] : [];

  const reports = [
    { href: `/hub/conselhos/${councilId}/imprimir`, label: "Relatório de decisões", description: "Decisões por turma e estudante", icon: Printer },
    { href: `/hub/conselhos/${councilId}/recuperacao/imprimir`, label: "Estudantes em recuperação", description: "Quem deve comparecer para prova pendente", icon: ClipboardList },
    { href: `/hub/conselhos/${councilId}/fluxo/imprimir`, label: "Relatório de fluxo", description: "Fluxo por turma do conselho final", icon: BarChart3 },
    { href: `/hub/conselhos/${councilId}/divulgacao/imprimir`, label: "Divulgação alunos", description: "Provas pendentes e reprovados", icon: Megaphone },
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
            <div key={card.label} className="rounded-xl border bg-white p-4 shadow-sm dark:bg-card">
              <p className="text-2xl font-bold tabular-nums">{card.value}</p>
              <p className="text-sm text-muted-foreground">{card.label}</p>
            </div>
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
