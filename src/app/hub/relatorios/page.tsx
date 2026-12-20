"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { BookOpenCheck, Check, ChevronDown, CircleAlert, ClipboardCheck, FileBarChart, FileText, FileWarning, GraduationCap, Loader2, Search, UsersRound } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { councilFetch } from "@/lib/class-council/client";
import type { CouncilClassOption } from "@/types/class-council";
import type { InterventionReportData } from "@/types/intervention";
import type { StudentDirectoryData } from "@/types/student-directory";

type CouncilListItem = { id: string; school_year: number; term: number; meeting_date: string; status: string; current_import_id: string | null };
type ReportId = "council" | "class" | "missingGrades" | "interventions" | "student";

const statusLabels: Record<string, string> = { open: "Pendentes e em andamento", all: "Todos os status", pending: "Pendentes", in_progress: "Em andamento", completed: "Concluídas", cancelled: "Canceladas" };
const CATALOG_STALE_TIME = 2 * 60 * 1000;

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").trim();
}

function councilLabel(item: CouncilListItem) {
  return `${item.school_year} · ${item.term}º bimestre · ${new Date(`${item.meeting_date}T12:00:00`).toLocaleDateString("pt-BR")}`;
}

function selectedCouncilId(councils: CouncilListItem[], id: string) {
  return councils.find((council) => council.id === id)?.id ?? councils[0]?.id ?? "";
}

export default function ReportsPage() {
  const router = useRouter();
  const [openReport, setOpenReport] = useState<ReportId | null>(null);
  const [preferredCouncilId, setCouncilId] = useState("");
  const [preferredClassCouncilId, setClassCouncilId] = useState("");
  const [preferredClassId, setClassId] = useState("");
  const [preferredMissingGradesCouncilId, setMissingGradesCouncilId] = useState("");
  const [interventionYear, setInterventionYear] = useState("");
  const [selectedInterventionClasses, setSelectedInterventionClasses] = useState<string[]>([]);
  const [interventionStatus, setInterventionStatus] = useState("open");
  const [interventionMode, setInterventionMode] = useState("compact");
  const [studentSelectionMode, setStudentSelectionMode] = useState<"students" | "class">("students");
  const [studentSearch, setStudentSearch] = useState("");
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [selectedStudentClass, setSelectedStudentClass] = useState("");
  const [includeHistory, setIncludeHistory] = useState(true);
  const [includeInterventions, setIncludeInterventions] = useState(true);
  const [includeOccurrences, setIncludeOccurrences] = useState(true);

  const councilsQuery = useQuery({
    queryKey: ["class-councils", "report-catalog"],
    queryFn: ({ signal }) => councilFetch<CouncilListItem[]>("/api/class-councils", { signal }),
    enabled: openReport === "council" || openReport === "class" || openReport === "missingGrades",
    staleTime: CATALOG_STALE_TIME,
  });
  const studentsQuery = useQuery({
    queryKey: ["student-directory"],
    queryFn: ({ signal }) => councilFetch<StudentDirectoryData>("/api/students", { signal }),
    enabled: openReport === "student",
    staleTime: CATALOG_STALE_TIME,
  });
  const interventionsQuery = useQuery({
    queryKey: ["interventions", "metadata"],
    queryFn: ({ signal }) => councilFetch<InterventionReportData>("/api/interventions?metadata=1", { signal }),
    enabled: openReport === "interventions",
    staleTime: CATALOG_STALE_TIME,
  });

  const councils = useMemo(() => (councilsQuery.data ?? []).filter((item) => item.current_import_id), [councilsQuery.data]);
  const registeredCouncilCount = councilsQuery.data?.length ?? 0;
  const councilId = selectedCouncilId(councils, preferredCouncilId);
  const classCouncilId = selectedCouncilId(councils, preferredClassCouncilId);
  const classImportId = councils.find((council) => council.id === classCouncilId)?.current_import_id;
  const missingGradesCouncilId = selectedCouncilId(councils, preferredMissingGradesCouncilId);
  const classCouncilQuery = useQuery({
    queryKey: ["class-council", classCouncilId, "class-options", classImportId],
    queryFn: ({ signal }) => councilFetch<{ classes: CouncilClassOption[] }>(`/api/class-councils/${classCouncilId}?view=class-options`, { signal }),
    enabled: openReport === "class" && Boolean(classImportId),
    staleTime: CATALOG_STALE_TIME,
  });
  const classes = classCouncilQuery.data?.classes ?? [];
  const classId = classes.find((item) => item.id === preferredClassId)?.id ?? "";

  const interventionYears = useMemo(() => interventionsQuery.data?.meta.years ?? [], [interventionsQuery.data?.meta.years]);
  const interventionClasses = useMemo(() => (interventionsQuery.data?.meta.classes ?? []).filter((item) => !interventionYear || item.year === Number(interventionYear)).map((item) => [item.key, item.name] as [string, string]), [interventionYear, interventionsQuery.data?.meta.classes]);
  const studentClasses = useMemo(() => [...new Map((studentsQuery.data?.students ?? []).flatMap((student) => student.current ? [[student.current.classId, student.current.className] as const] : [])).entries()].sort((a, b) => a[1].localeCompare(b[1], "pt-BR")), [studentsQuery.data]);
  const studentClassCounts = useMemo(() => (studentsQuery.data?.students ?? []).reduce((counts, student) => { if (student.current) counts.set(student.current.classId, (counts.get(student.current.classId) ?? 0) + 1); return counts; }, new Map<string, number>()), [studentsQuery.data]);
  const studentResults = useMemo(() => { const query = normalize(studentSearch); if (query.length < 2) return []; return (studentsQuery.data?.students ?? []).filter((student) => normalize(`${student.name} ${student.enrollmentNumber} ${student.current?.className ?? ""}`).includes(query)); }, [studentSearch, studentsQuery.data]);
  const selectedClassStudentCount = studentClassCounts.get(selectedStudentClass) ?? 0;

  useEffect(() => { if (!interventionYear && interventionYears[0]) setInterventionYear(String(interventionYears[0])); }, [interventionYear, interventionYears]);
  useEffect(() => { setSelectedInterventionClasses((current) => current.filter((selected) => interventionClasses.some(([key]) => key === selected))); }, [interventionClasses]);

  function toggle(report: ReportId) { setOpenReport((current) => current === report ? null : report); }
  function openMissingGradesReport() { const council = councils.find((item) => item.id === missingGradesCouncilId); if (!council) return; router.push(`/hub/relatorios/notas-pendentes?ano=${council.school_year}&bimestre=${council.term}`); }
  function openInterventionReport() { const params = new URLSearchParams({ year: interventionYear, status: interventionStatus, mode: interventionMode, report: "1" }); selectedInterventionClasses.forEach((classKey) => params.append("class", classKey)); router.push(`/hub/relatorios/intervencoes?${params.toString()}`); }
  function toggleStudent(studentId: string) { setSelectedStudentIds((current) => { if (current.includes(studentId)) return current.filter((id) => id !== studentId); if (current.length >= 60) { toast.error("Selecione no máximo 60 estudantes por relatório."); return current; } return [...current, studentId]; }); }
  function selectAllStudentResults() { setSelectedStudentIds((current) => { const combined = [...new Set([...current, ...studentResults.map((student) => student.studentId)])]; if (combined.length > 60) toast.info("Foram selecionados os primeiros 60 estudantes. Para imprimir uma turma inteira, use a opção “Turma inteira”."); return combined.slice(0, 60); }); }
  function openStudentReport() {
    const params = new URLSearchParams({ history: includeHistory ? "1" : "0", interventions: includeInterventions ? "1" : "0", occurrences: includeOccurrences ? "1" : "0" });
    if (studentSelectionMode === "class") params.set("class", selectedStudentClass);
    else params.set("students", selectedStudentIds.join(","));
    router.push(`/hub/relatorios/prontuario?${params.toString()}`);
  }

  const noCouncils = !councils.length
    ? <DependencyMessage message={registeredCouncilCount ? "Há Conselho registrado, mas ainda não existe um Relatório de Desempenho confirmado. Confirme a importação para liberar estes documentos." : "Nenhum Conselho foi registrado. Crie o primeiro Conselho para liberar estes documentos."} href="/hub/conselhos" action={registeredCouncilCount ? "Abrir Conselhos" : "Criar primeiro Conselho"} />
    : null;
  const noInterventions = !interventionYears.length ? <DependencyMessage message="Ainda não há intervenções registradas. Crie a primeira ação no prontuário de um estudante ou na Central de intervenções." href="/hub/intervencoes" action="Abrir Central de intervenções" /> : null;
  const noStudents = !studentsQuery.data?.students.length ? <DependencyMessage message="Nenhum estudante está cadastrado. O diretório será preenchido ao confirmar o primeiro Relatório de Desempenho." href="/hub/conselhos" action="Ir para Conselhos" /> : null;

  return <main className="mx-auto w-full max-w-7xl p-4 py-8 sm:p-6 lg:p-8 min-[1800px]:max-w-[1600px] min-[2400px]:max-w-[1800px]">
    <header className="border-b border-slate-200 pb-7 dark:border-slate-800"><div className="flex items-start gap-4"><span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300"><FileBarChart className="size-5" /></span><div><p className="text-sm font-bold uppercase tracking-[0.18em] text-sky-700 dark:text-sky-300">Documentos institucionais</p><h1 className="mt-1.5 text-3xl font-black tracking-tight">Central de relatórios</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Escolha um documento, defina o recorte e abra a versão pronta para imprimir — sem entrar no fluxo operacional dos módulos.</p></div></div></header>
    <div className="mt-7 space-y-8">
      <ReportSection title="Conselho de Classe" description="Sínteses institucionais das reuniões e das turmas.">
        <ReportRow query={councilsQuery} empty={noCouncils} open={openReport === "council"} onToggle={() => toggle("council")} icon={BookOpenCheck} title="Relatório geral do Conselho" description="Visão consolidada da reunião, indicadores, turmas e intervenções registradas."><div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"><Field label="Conselho"><Select value={councilId} onValueChange={setCouncilId}><SelectTrigger className="data-[size=default]:h-11 w-full rounded-xl bg-white dark:bg-slate-900"><SelectValue placeholder="Selecione um Conselho" /></SelectTrigger><SelectContent position="popper" side="bottom" sideOffset={6}>{councils.map((item) => <SelectItem key={item.id} value={item.id}>{councilLabel(item)}</SelectItem>)}</SelectContent></Select></Field><Button className="h-11 rounded-xl px-5" disabled={!councilId} onClick={() => router.push(`/hub/relatorios/conselho?id=${councilId}`)}><FileText className="size-4" />Visualizar e imprimir</Button></div></ReportRow>
        <ReportRow query={councilsQuery} empty={noCouncils} open={openReport === "class"} onToggle={() => toggle("class")} icon={UsersRound} title="Relatório de uma turma" description="Síntese pedagógica, estudantes discutidos e intervenções de uma turma específica.">
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
            <Field label="Conselho"><Select value={classCouncilId} onValueChange={(id) => { setClassCouncilId(id); setClassId(""); }}><SelectTrigger className="data-[size=default]:h-11 w-full rounded-xl bg-white dark:bg-slate-900"><SelectValue placeholder="Selecione um Conselho" /></SelectTrigger><SelectContent position="popper" side="bottom" sideOffset={6}>{councils.map((item) => <SelectItem key={item.id} value={item.id}>{councilLabel(item)}</SelectItem>)}</SelectContent></Select></Field>
            <ReportData query={classCouncilQuery} empty={!classes.length ? <p className="text-sm text-muted-foreground">Nenhuma turma neste Conselho.</p> : null}>
              <Field label="Turma"><Select value={classId} onValueChange={setClassId}><SelectTrigger className="data-[size=default]:h-11 w-full rounded-xl bg-white dark:bg-slate-900"><SelectValue placeholder="Selecione uma turma" /></SelectTrigger><SelectContent position="popper" side="bottom" sideOffset={6}>{classes.map((item) => <SelectItem key={item.id} value={item.id}>{item.display_name} · {item.official_code}</SelectItem>)}</SelectContent></Select></Field>
            </ReportData>
            <Button className="h-11 rounded-xl px-5" disabled={!classCouncilId || !classId} onClick={() => router.push(`/hub/relatorios/turma?conselho=${classCouncilId}&turma=${classId}`)}><FileText className="size-4" />Visualizar e imprimir</Button>
          </div>
        </ReportRow>
      </ReportSection>
      <ReportSection title="Acompanhamento pedagógico" description="Documentos de trabalho para organização e execução das ações.">
        <ReportRow query={councilsQuery} empty={noCouncils} open={openReport === "missingGrades"} onToggle={() => toggle("missingGrades")} icon={FileWarning} title="Relatório de notas pendentes" description="Quantidade de notas não lançadas, detalhada por turma, disciplina e bimestre; componentes sem nota ficam fora."><div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"><Field label="Conselho / versão do relatório"><Select value={missingGradesCouncilId} onValueChange={setMissingGradesCouncilId}><SelectTrigger className="data-[size=default]:h-11 w-full rounded-xl bg-white dark:bg-slate-900"><SelectValue placeholder="Selecione um Conselho" /></SelectTrigger><SelectContent position="popper" side="bottom" sideOffset={6}>{councils.map((item) => <SelectItem key={item.id} value={item.id}>{councilLabel(item)}</SelectItem>)}</SelectContent></Select></Field><Button className="h-11 rounded-xl px-5" disabled={!missingGradesCouncilId} onClick={openMissingGradesReport}><FileText className="size-4" />Visualizar e imprimir</Button></div></ReportRow>
        <ReportRow query={interventionsQuery} empty={noInterventions} open={openReport === "interventions"} onToggle={() => toggle("interventions")} icon={ClipboardCheck} title="Relatório de intervenções" description="Intervenções individuais e coletivas agrupadas por turma, em formato compacto ou de acompanhamento."><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[150px_minmax(0,1fr)_minmax(0,1fr)_190px_auto] xl:items-end"><Field label="Ano"><Select value={interventionYear} onValueChange={setInterventionYear}><SelectTrigger className="data-[size=default]:h-11 w-full rounded-xl bg-white dark:bg-slate-900"><SelectValue /></SelectTrigger><SelectContent position="popper" side="bottom" sideOffset={6}>{interventionYears.map((year) => <SelectItem key={year} value={String(year)}>{year}</SelectItem>)}</SelectContent></Select></Field><Field label="Turmas"><InterventionClassMultiSelect options={interventionClasses} value={selectedInterventionClasses} onChange={setSelectedInterventionClasses} /></Field><Field label="Status"><Select value={interventionStatus} onValueChange={setInterventionStatus}><SelectTrigger className="data-[size=default]:h-11 w-full rounded-xl bg-white dark:bg-slate-900"><SelectValue /></SelectTrigger><SelectContent position="popper" side="bottom" sideOffset={6}>{Object.entries(statusLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></Field><Field label="Formato"><Select value={interventionMode} onValueChange={setInterventionMode}><SelectTrigger className="data-[size=default]:h-11 w-full rounded-xl bg-white dark:bg-slate-900"><SelectValue /></SelectTrigger><SelectContent position="popper" side="bottom" sideOffset={6}><SelectItem value="compact">Lista compacta</SelectItem><SelectItem value="follow_up">Folha de acompanhamento</SelectItem></SelectContent></Select></Field><Button className="h-11 rounded-xl px-5 sm:col-span-2 xl:col-span-1" disabled={!interventionYear} onClick={openInterventionReport}><FileText className="size-4" />Visualizar e imprimir</Button></div></ReportRow>
      </ReportSection>
      <ReportSection title="Estudantes" description="Documentos individuais reunindo o histórico pedagógico do estudante.">
        <ReportRow query={studentsQuery} empty={noStudents} open={openReport === "student"} onToggle={() => toggle("student")} icon={GraduationCap} title="Prontuários dos estudantes" description="Gere um ou vários prontuários, com cada estudante iniciando em uma nova página.">
          <div className="mb-4 flex w-fit rounded-xl border bg-white p-1 dark:bg-slate-900"><button type="button" onClick={() => setStudentSelectionMode("students")} className={`rounded-lg px-3 py-2 text-sm font-bold transition ${studentSelectionMode === "students" ? "bg-slate-950 text-white dark:bg-white dark:text-slate-950" : "text-muted-foreground"}`}>Selecionar estudantes</button><button type="button" onClick={() => setStudentSelectionMode("class")} className={`rounded-lg px-3 py-2 text-sm font-bold transition ${studentSelectionMode === "class" ? "bg-slate-950 text-white dark:bg-white dark:text-slate-950" : "text-muted-foreground"}`}>Turma inteira</button></div>
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(280px,.8fr)]">
            <div>{studentSelectionMode === "students" ? <><Field label="Pesquisar por nome, matrícula ou turma"><div className="relative"><Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={studentSearch} onChange={(event) => setStudentSearch(event.target.value)} placeholder="Ex.: 1MA, Maria ou número da matrícula" className="h-11 rounded-xl bg-white pl-10 dark:bg-slate-900" /></div></Field>{studentSearch.trim().length >= 2 ? <div className="mt-2 overflow-hidden rounded-xl border bg-white shadow-sm dark:bg-slate-900"><div className="flex items-center justify-between border-b bg-slate-50 px-3.5 py-2 text-sm text-muted-foreground dark:bg-slate-800/60"><span>{studentResults.length} {studentResults.length === 1 ? "estudante encontrado" : "estudantes encontrados"}</span>{studentResults.length ? <button type="button" onClick={selectAllStudentResults} className="font-bold text-sky-700 hover:underline dark:text-sky-300">Selecionar todos os resultados</button> : null}</div><div className="max-h-72 overflow-y-auto">{studentResults.length ? studentResults.map((student) => { const selected = selectedStudentIds.includes(student.studentId); return <button key={student.studentId} type="button" onClick={() => toggleStudent(student.studentId)} className={`flex w-full items-center justify-between gap-3 border-b px-3.5 py-2.5 text-left transition last:border-0 ${selected ? "bg-sky-50 dark:bg-sky-950/30" : "hover:bg-slate-50 dark:hover:bg-white/[0.025]"}`}><span className="min-w-0"><strong className="block truncate text-sm">{student.name}</strong><span className="text-sm text-muted-foreground">Matrícula {student.enrollmentNumber}{student.current ? ` · Turma ${student.current.className}` : ""}</span></span><span className={`grid size-5 shrink-0 place-items-center rounded border ${selected ? "border-sky-600 bg-sky-600 text-white" : "border-slate-300 text-transparent"}`}><Check className="size-3.5" /></span></button>; }) : <p className="px-4 py-3 text-sm text-muted-foreground">Nenhum estudante encontrado.</p>}</div></div> : <p className="mt-2 text-sm text-muted-foreground">Ao pesquisar pelo nome da turma, todos os estudantes correspondentes serão exibidos.</p>}{selectedStudentIds.length ? <div className="mt-3 flex items-center justify-between rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-200"><strong>{selectedStudentIds.length} {selectedStudentIds.length === 1 ? "estudante selecionado" : "estudantes selecionados"}</strong><button type="button" onClick={() => setSelectedStudentIds([])} className="font-bold hover:underline">Limpar seleção</button></div> : null}</> : <div><p className="mb-2 text-sm font-bold text-slate-600 dark:text-slate-300">Escolha uma turma</p><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{studentClasses.map(([id, name]) => { const selected = selectedStudentClass === id; const count = studentClassCounts.get(id) ?? 0; return <button key={id} type="button" aria-pressed={selected} onClick={() => setSelectedStudentClass(id)} className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition ${selected ? "border-sky-400 bg-sky-50 ring-1 ring-sky-300 dark:border-sky-700 dark:bg-sky-950/35 dark:ring-sky-800" : "bg-white hover:border-sky-300 hover:bg-sky-50/50 dark:bg-slate-900 dark:hover:border-sky-800 dark:hover:bg-sky-950/20"}`}><span><strong className="block text-sm">Turma {name}</strong><span className="mt-0.5 block text-sm text-muted-foreground">{count} {count === 1 ? "estudante" : "estudantes"}</span></span><span className={`grid size-5 shrink-0 place-items-center rounded-full border ${selected ? "border-sky-600 bg-sky-600 text-white" : "border-slate-300 text-transparent"}`}><Check className="size-3.5" /></span></button>; })}</div>{selectedStudentClass ? <p className="mt-2 text-sm text-muted-foreground">{selectedClassStudentCount} {selectedClassStudentCount === 1 ? "estudante será incluído" : "estudantes serão incluídos"}. Cada prontuário começará em uma nova página.</p> : null}</div>}</div>
            <div><p className="text-sm font-bold text-slate-700 dark:text-slate-200">Incluir no documento</p><div className="mt-2 space-y-2"><ReportCheckbox checked={includeHistory} onChange={setIncludeHistory} label="Histórico dos Conselhos" /><ReportCheckbox checked={includeInterventions} onChange={setIncludeInterventions} label="Intervenções" /><ReportCheckbox checked={includeOccurrences} onChange={setIncludeOccurrences} label="Ocorrências" /></div><Button className="mt-4 h-11 w-full rounded-xl" disabled={(studentSelectionMode === "students" ? !selectedStudentIds.length : !selectedStudentClass) || (!includeHistory && !includeInterventions && !includeOccurrences)} onClick={openStudentReport}><FileText className="size-4" />Visualizar e imprimir</Button></div>
          </div>
        </ReportRow>
      </ReportSection>
    </div>
  </main>;
}

function ReportSection({ title, description, children }: { title: string; description: string; children: React.ReactNode }) { return <section><div className="mb-3"><h2 className="text-sm font-extrabold text-slate-900 dark:text-white">{title}</h2><p className="mt-0.5 text-sm text-muted-foreground">{description}</p></div><div className="overflow-hidden rounded-2xl border bg-white shadow-sm dark:bg-slate-900">{children}</div></section>; }
function DependencyMessage({ message, href, action }: { message: string; href: string; action: string }) { return <div className="flex flex-col gap-3 border-b bg-amber-50/70 px-4 py-3 text-sm text-amber-950 dark:bg-amber-950/20 dark:text-amber-100 sm:flex-row sm:items-center sm:justify-between sm:px-5"><p className="flex items-start gap-2 leading-5"><CircleAlert className="mt-0.5 size-4 shrink-0" />{message}</p><Button asChild variant="outline" size="sm" className="shrink-0 rounded-lg bg-white/80 dark:bg-slate-900"><Link href={href}>{action}</Link></Button></div>; }
type CatalogQuery = Pick<UseQueryResult, "isPending" | "isLoadingError" | "refetch">;

function ReportData({ query, empty, children }: { query: CatalogQuery; empty?: ReactNode; children: ReactNode }) {
  if (query.isPending) {
    return <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 aria-hidden className="size-4 animate-spin" />Carregando opções...</p>;
  }
  if (query.isLoadingError) {
    return <div className="flex flex-wrap items-center gap-2"><p role="alert" className="text-sm text-destructive">Não foi possível carregar as opções.</p><Button type="button" size="sm" variant="outline" onClick={() => void query.refetch()}>Tentar novamente</Button></div>;
  }
  return empty ?? children;
}

function ReportRow({ open, onToggle, icon: Icon, title, description, query, empty, children }: { open: boolean; onToggle: () => void; icon: typeof FileText; title: string; description: string; query: CatalogQuery; empty?: ReactNode; children: ReactNode }) {
  return <motion.article layout="position" transition={{ layout: { duration: 0.26, ease: [0.22, 1, 0.36, 1] } }} className="border-b last:border-b-0">
    <button type="button" aria-expanded={open} onClick={onToggle} className="group flex w-full items-center gap-3 px-4 py-4 text-left transition hover:bg-slate-50 dark:hover:bg-white/[0.025] sm:px-5">
      <span className={`grid size-10 shrink-0 place-items-center rounded-xl transition-colors duration-300 ${open ? "bg-sky-50 text-sky-700 dark:bg-sky-950/45 dark:text-sky-300" : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"}`}><Icon className="size-4.5" /></span>
      <span className="min-w-0 flex-1"><strong className="block text-sm font-extrabold">{title}</strong><span className="mt-0.5 block text-sm leading-5 text-muted-foreground">{description}</span></span>
      <span className="hidden shrink-0 text-sm font-bold uppercase tracking-[.12em] text-sky-700 sm:block dark:text-sky-300">{open ? "Recolher" : "Configurar"}</span>
      <ChevronDown className={`size-4 shrink-0 text-slate-400 transition-transform duration-300 ease-out ${open ? "rotate-180" : ""}`} />
    </button>
    <AnimatePresence initial={false}>
      {open ? <motion.div key="report-options" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ height: { duration: 0.3, ease: [0.22, 1, 0.36, 1] }, opacity: { duration: 0.2, ease: "easeOut" } }} className="overflow-hidden">
        <motion.div initial={{ y: -6 }} animate={{ y: 0 }} exit={{ y: -4 }} transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }} className="border-t bg-slate-50/80 px-4 py-4 dark:bg-slate-950/35 sm:px-5 sm:py-5">
          <ReportData query={query} empty={empty}>{children}</ReportData>
        </motion.div>
      </motion.div> : null}
    </AnimatePresence>
  </motion.article>;
}
function InterventionClassMultiSelect({ options, value, onChange }: { options: Array<[string, string]>; value: string[]; onChange: (value: string[]) => void }) {
  const label = value.length === 0 ? "Todas as turmas" : value.length === 1 ? options.find(([key]) => key === value[0])?.[1] ?? "1 turma selecionada" : `${value.length} turmas selecionadas`;
  return <DropdownMenu.Root><DropdownMenu.Trigger asChild><button type="button" className="flex h-11 w-full items-center justify-between gap-3 rounded-xl border border-input bg-white px-3 text-sm shadow-xs outline-none transition focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-slate-900"><span className="truncate">{label}</span><ChevronDown className="size-4 shrink-0 text-muted-foreground" /></button></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content align="start" sideOffset={6} className="z-50 max-h-80 min-w-[250px] overflow-y-auto rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg outline-none"><DropdownMenu.CheckboxItem checked={value.length === 0} onSelect={(event) => event.preventDefault()} onCheckedChange={() => onChange([])} className="relative flex cursor-pointer select-none items-center rounded-lg py-2 pl-8 pr-3 text-sm outline-none transition-colors focus:bg-accent"><DropdownMenu.ItemIndicator className="absolute left-2.5"><Check className="size-4" /></DropdownMenu.ItemIndicator>Todas as turmas</DropdownMenu.CheckboxItem><DropdownMenu.Separator className="my-1 h-px bg-border" />{options.map(([key, name]) => <DropdownMenu.CheckboxItem key={key} checked={value.includes(key)} onSelect={(event) => event.preventDefault()} onCheckedChange={(checked) => onChange(checked ? [...new Set([...value, key])] : value.filter((selected) => selected !== key))} className="relative flex cursor-pointer select-none items-center rounded-lg py-2 pl-8 pr-3 text-sm outline-none transition-colors focus:bg-accent"><DropdownMenu.ItemIndicator className="absolute left-2.5"><Check className="size-4" /></DropdownMenu.ItemIndicator>{name}</DropdownMenu.CheckboxItem>)}</DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>;
}
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block min-w-0"><span className="mb-1.5 block text-sm font-bold text-slate-600 dark:text-slate-300">{label}</span>{children}</label>; }
function ReportCheckbox({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) { return <label className="flex cursor-pointer items-center gap-2 rounded-xl border bg-white px-3 py-2.5 text-sm font-medium dark:bg-slate-900"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="size-4 rounded border-slate-300 accent-sky-600" />{label}</label>; }
