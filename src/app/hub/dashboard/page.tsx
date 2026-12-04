"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowUpRight, BookOpenCheck, CalendarRange, CheckCircle2, CircleAlert, ClipboardList, Clock3, Database, Footprints, GraduationCap, Info, Loader2, Search, ShieldAlert, Sparkles, TrendingUp, UserMinus, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { councilFetch } from "@/lib/class-council/client";
import { subjectAbbreviation } from "@/lib/class-council/presentation";
import { useDebounce } from "use-debounce";
import { STUDENT_OCCURRENCE_LABELS } from "@/lib/students/occurrences";
import { STUDENT_SITUATION_LABELS } from "@/lib/students/situations";
import type { DashboardMatrixCell, DashboardStudent, DashboardStudentsPage, PedagogicalDashboardOverviewData } from "@/types/dashboard";

type MetricKey = "students" | "flow" | "monitoring" | "retentionRisk" | "completionRisk" | "lowAttendance" | "infrequent" | "dropout" | "missingGrades" | "pendingInterventions";

const shiftLabels: Record<string, string> = { morning: "Manhã", afternoon: "Tarde", evening: "Noite" };
const academicLabels = { normal: "No ritmo", monitoring: "Monitoramento", retention_risk: "Risco de retenção", completion_risk: "Risco de não conclusão" } as const;

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "Não informada";
}

function DashboardSkeleton() {
  return <main aria-label="Carregando dashboard pedagógico" className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8 min-[1800px]:max-w-[1600px] min-[2400px]:max-w-[1800px]">
    <div className="mb-7 flex flex-col justify-between gap-5 lg:flex-row lg:items-end"><div className="space-y-3"><Skeleton className="h-4 w-48" /><Skeleton className="h-9 w-72 max-w-full" /><Skeleton className="h-4 w-[34rem] max-w-full" /></div><Skeleton className="h-14 w-72 max-w-full rounded-2xl" /></div>
    <Skeleton className="mb-5 h-12 w-full rounded-2xl" />
    <Skeleton className="mb-5 h-16 w-full rounded-2xl" />
    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{Array.from({ length: 10 }, (_, index) => <div key={index} className="rounded-2xl border bg-white p-4 dark:bg-slate-900"><Skeleton className="size-9 rounded-xl" /><Skeleton className="mt-4 h-8 w-16" /><Skeleton className="mt-2 h-3 w-28" /><Skeleton className="mt-2 h-2.5 w-32" /></div>)}</section>
    <section className="mt-6 grid gap-6 rounded-3xl border bg-white p-6 dark:bg-slate-900 lg:grid-cols-[0.85fr_1.4fr]"><div className="space-y-4"><Skeleton className="h-4 w-32" /><Skeleton className="h-14 w-44" /><Skeleton className="h-4 w-full" /><Skeleton className="h-24 w-full rounded-2xl" /></div><div className="space-y-5"><Skeleton className="h-6 w-28" />{Array.from({ length: 3 }, (_, index) => <div key={index} className="space-y-2"><div className="flex justify-between"><Skeleton className="h-3 w-24" /><Skeleton className="h-3 w-28" /></div><Skeleton className="h-2.5 w-full rounded-full" /></div>)}</div></section>
    <section className="mt-6 rounded-3xl border bg-white p-6 dark:bg-slate-900"><Skeleton className="h-6 w-64" /><Skeleton className="mt-5 h-64 w-full rounded-2xl" /></section>
  </main>;
}

export default function PedagogicalDashboardPage() {
  const [filters, setFilters] = useState<{ year?: number; term?: number }>({});
  const [activeMetric, setActiveMetric] = useState<MetricKey | null>(null);
  const [activeCell, setActiveCell] = useState<DashboardMatrixCell | null>(null);
  const [search, setSearch] = useState("");
  const [studentSearch, setStudentSearch] = useState("");
  const [debouncedStudentSearch] = useDebounce(studentSearch, 300);
  const [debouncedDetailSearch] = useDebounce(search, 300);
  const query = new URLSearchParams();
  if (filters.year) query.set("year", String(filters.year));
  if (filters.term) query.set("term", String(filters.term));
  const { data, isPending, isFetching, error } = useQuery({
    queryKey: ["pedagogical-dashboard", filters.year ?? "latest", filters.term ?? "latest"],
    queryFn: () => councilFetch<PedagogicalDashboardOverviewData>(`/api/dashboard/summary${query.size ? `?${query}` : ""}`),
    placeholderData: keepPreviousData,
    retry: 1,
    staleTime: 2 * 60 * 1000,
  });

  const years = [...new Set(data?.periods.map((period) => period.year) ?? [])];
  const selectedYear = filters.year ?? data?.selected?.year;
  const selectedTerm = filters.term ?? data?.selected?.term;
  const terms = data?.periods.filter((period) => period.year === selectedYear).map((period) => period.term) ?? [];
  const subjects = useMemo(() => [...new Map((data?.matrix ?? []).map((cell) => [cell.normalizedName, cell.displayName])).entries()].sort((a, b) => a[1].localeCompare(b[1], "pt-BR")), [data?.matrix]);
  const gradeLevels = [...new Set((data?.matrix ?? []).map((cell) => cell.gradeLevel).filter((grade): grade is 1 | 2 | 3 => grade !== null))].sort();
  const selectedPeriodKey = data?.selected ? `${data.selected.year}:${data.selected.term}` : "none";
  const studentSearchQuery = useQuery({
    queryKey: ["dashboard-students", selectedPeriodKey, "search", debouncedStudentSearch.trim()],
    queryFn: () => {
      const params = new URLSearchParams({ year: String(data!.selected!.year), term: String(data!.selected!.term), q: debouncedStudentSearch.trim(), limit: "8" });
      return councilFetch<DashboardStudentsPage>(`/api/dashboard/students?${params}`);
    },
    enabled: Boolean(data?.selected && debouncedStudentSearch.trim().length >= 2),
    staleTime: 2 * 60 * 1000,
  });
  const detailOpen = activeMetric !== null || activeCell !== null;
  const detailQuery = useInfiniteQuery({
    queryKey: ["dashboard-students", selectedPeriodKey, "detail", activeMetric, activeCell?.gradeLevel, activeCell?.subjectIds.join(","), debouncedDetailSearch.trim()],
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ year: String(data!.selected!.year), term: String(data!.selected!.term), cursor: String(pageParam), limit: "30" });
      if (activeMetric) params.set("metric", activeMetric);
      if (activeCell?.gradeLevel) params.set("gradeLevel", String(activeCell.gradeLevel));
      for (const subjectId of activeCell?.subjectIds ?? []) params.append("subjectId", subjectId);
      if (debouncedDetailSearch.trim()) params.set("q", debouncedDetailSearch.trim());
      return councilFetch<DashboardStudentsPage>(`/api/dashboard/students?${params}`);
    },
    enabled: Boolean(data?.selected && detailOpen),
    initialPageParam: 0,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    staleTime: 2 * 60 * 1000,
  });
  const searchedStudents = studentSearchQuery.data?.items ?? [];
  const detailStudents = detailQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const detailTotal = detailQuery.data?.pages[0]?.total ?? 0;
  const studentSearchLoading = studentSearch.trim().length >= 2 && (studentSearch.trim() !== debouncedStudentSearch.trim() || studentSearchQuery.isFetching);
  const detailLoading = detailOpen && (search.trim() !== debouncedDetailSearch.trim() || detailQuery.isPending);

  if (isPending) return <DashboardSkeleton />;
  if (error || !data) return <main className="mx-auto max-w-5xl p-8"><div className="rounded-2xl border border-rose-200 bg-white p-6 text-sm text-rose-700 dark:bg-slate-900">{error instanceof Error ? error.message : "Não foi possível carregar o dashboard."}</div></main>;

  if (!data.selected) return <main className="mx-auto max-w-5xl p-6 py-12"><div className="rounded-3xl border border-dashed bg-white p-10 text-center dark:bg-slate-900"><Database className="mx-auto size-9 text-slate-400" /><h1 className="mt-4 text-xl font-bold">Ainda não há dados confirmados</h1><p className="mt-2 text-sm text-muted-foreground">Confirme uma importação no Conselho de Classe para alimentar esta visão.</p><Button asChild className="mt-6"><Link href="/hub/conselhos">Ir para Conselhos</Link></Button></div></main>;

  const metricCards: Array<{ key: MetricKey; label: string; value: number | string; icon: typeof UsersRound; tone: string; detail: string }> = [
    { key: "students", label: "Estudantes analisados", value: data.metrics.students, icon: UsersRound, tone: "text-sky-700 bg-sky-50 dark:bg-sky-950/40 dark:text-sky-300", detail: "Presentes na versão ativa" },
    {
      key: "flow",
      label: data.flow.isFinalCouncil ? "Fluxo do conselho" : "Fluxo projetado",
      value: data.flow.overall.projectedApprovalRate === null ? "—" : `${data.flow.overall.projectedApprovalRate.toLocaleString("pt-BR")}%`,
      icon: TrendingUp,
      tone: "text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-300",
      detail: data.flow.isFinalCouncil && data.flow.flowTargetRate !== null && data.flow.flowTargetRate !== undefined
        ? `Meta: ${data.flow.flowTargetRate.toLocaleString("pt-BR")}%`
        : `${data.flow.overall.coverageRate.toLocaleString("pt-BR")}% dos estudantes com projeção`,
    },
    { key: "monitoring", label: "Em monitoramento", value: data.metrics.monitoring, icon: CircleAlert, tone: "text-amber-700 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-300", detail: "Fora do ritmo, sem risco projetado" },
    { key: "retentionRisk", label: "Risco de retenção", value: data.metrics.retentionRisk, icon: ShieldAlert, tone: "text-rose-700 bg-rose-50 dark:bg-rose-950/40 dark:text-rose-300", detail: "1ª e 2ª séries" },
    { key: "completionRisk", label: "Risco de não conclusão", value: data.metrics.completionRisk, icon: GraduationCap, tone: "text-violet-700 bg-violet-50 dark:bg-violet-950/40 dark:text-violet-300", detail: "3ª série" },
    { key: "lowAttendance", label: "Baixa frequência", value: data.metrics.lowAttendance, icon: Clock3, tone: "text-orange-700 bg-orange-50 dark:bg-orange-950/40 dark:text-orange-300", detail: "Atenção ou risco por frequência" },
    { key: "infrequent", label: "Infrequentes", value: data.metrics.infrequent, icon: Footprints, tone: "text-amber-700 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-300", detail: "Observados no conselho" },
    { key: "dropout", label: "Desistentes", value: data.metrics.dropout, icon: UserMinus, tone: "text-rose-700 bg-rose-50 dark:bg-rose-950/40 dark:text-rose-300", detail: "Contabilizados como abandono" },
    { key: "missingGrades", label: "Notas pendentes", value: data.metrics.missingGrades, icon: ClipboardList, tone: "text-slate-700 bg-slate-100 dark:bg-slate-800 dark:text-slate-200", detail: "Nunca contabilizadas como zero" },
    { key: "pendingInterventions", label: "Intervenções abertas", value: data.metrics.pendingInterventions, icon: BookOpenCheck, tone: "text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-300", detail: "Pendentes ou em andamento" },
  ];

  return <TooltipProvider delayDuration={350}><main className="mx-auto w-full max-w-7xl p-4 py-8 sm:p-6 lg:p-8 min-[1800px]:max-w-[1600px] min-[2400px]:max-w-[1800px]">
    <header className="mb-7 flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
      <div><p className="flex items-center gap-2 text-sm font-bold uppercase tracking-[0.18em] text-sky-700 dark:text-sky-300"><Sparkles className="size-3.5" />Inteligência pedagógica</p><h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950 dark:text-white">Visão geral da escola</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Ritmo acadêmico, qualidade dos dados e acompanhamento das turmas com critérios explicáveis.</p></div>
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border bg-white p-2 shadow-sm dark:bg-slate-900">
        {isFetching ? <span role="status" className="flex items-center gap-1.5 px-2 text-sm font-medium text-sky-700 dark:text-sky-300"><Loader2 className="size-3.5 animate-spin" />Atualizando</span> : null}
        <Select value={selectedYear ? String(selectedYear) : undefined} onValueChange={(value) => { const year = Number(value); const latestTerm = data.periods.find((period) => period.year === year)?.term; setFilters({ year, term: latestTerm }); }}><SelectTrigger aria-label="Ano" className="h-10 w-[108px] rounded-xl border-0 bg-slate-100 pl-3 pr-5 font-semibold shadow-none dark:bg-slate-800"><SelectValue placeholder="Ano" /></SelectTrigger><SelectContent position="popper" side="bottom" sideOffset={6} align="start" avoidCollisions={false}>{years.map((year) => <SelectItem key={year} value={String(year)}>{year}</SelectItem>)}</SelectContent></Select>
        <Select value={selectedTerm ? String(selectedTerm) : undefined} onValueChange={(value) => setFilters({ year: selectedYear, term: Number(value) })}><SelectTrigger aria-label="Bimestre" className="h-10 w-[164px] rounded-xl border-0 bg-slate-100 pl-3 pr-5 font-semibold shadow-none dark:bg-slate-800"><SelectValue placeholder="Bimestre" /></SelectTrigger><SelectContent position="popper" side="bottom" sideOffset={6} align="start" avoidCollisions={false}>{terms.map((term) => <SelectItem key={term} value={String(term)}>{term}º bimestre</SelectItem>)}</SelectContent></Select>
      </div>
    </header>

    <section className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl border bg-white px-4 py-3 text-sm text-muted-foreground shadow-sm dark:bg-slate-900">
      <span className="flex items-center gap-1.5"><CalendarRange className="size-3.5" />Relatório gerado: <strong className="text-foreground">{formatDate(data.source?.generatedAt ?? null)}</strong></span><span>Importação confirmada: <strong className="text-foreground">{formatDate(data.source?.confirmedAt ?? null)}</strong></span><span>Versão <strong className="text-foreground">{data.source?.version}</strong></span><span>Política <strong className="text-foreground">v{data.source?.policyVersion}</strong></span>{data.source?.warningCount ? <span className="flex items-center gap-1.5 text-amber-700 dark:text-amber-300"><AlertTriangle className="size-3.5" />{data.source.warningCount} avisos de qualidade</span> : <span className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="size-3.5" />Importação sem avisos</span>}
    </section>

    <section className="mb-5 rounded-2xl border bg-white p-3 shadow-sm dark:bg-slate-900"><div className="relative"><Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={studentSearch} onChange={(event) => setStudentSearch(event.target.value)} placeholder="Pesquisar estudante por nome, matrícula ou turma" className="h-11 rounded-xl border-0 bg-slate-50 pl-10 pr-10 shadow-none focus-visible:ring-sky-500 dark:bg-slate-800/70" />{studentSearchLoading ? <Loader2 aria-label="Pesquisando estudantes" className="absolute right-3.5 top-1/2 size-4 -translate-y-1/2 animate-spin text-sky-600" /> : null}</div>{studentSearch.trim() ? studentSearch.trim().length < 2 ? <p className="px-3 pb-1 pt-3 text-sm text-muted-foreground">Digite pelo menos dois caracteres.</p> : <div className="mt-3 grid gap-2 lg:grid-cols-2">{searchedStudents.map((student) => <Link key={student.studentId} href={`/hub/alunos/${student.studentId}`} className="group rounded-xl border p-3 transition hover:border-sky-300 hover:bg-sky-50/50 dark:hover:border-sky-800 dark:hover:bg-sky-950/20"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><strong className="block truncate text-sm">{student.name}</strong><p className="mt-0.5 text-sm text-muted-foreground">{student.enrollmentNumber} · Turma {student.className}</p><StudentSituationNote student={student} /></div><ArrowUpRight className="mt-0.5 size-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-sky-600" /></div>{student.alerts.reasons.length ? <p className="mt-2 line-clamp-2 text-sm leading-5 text-muted-foreground">{student.alerts.reasons.join(" · ")}</p> : <p className="mt-2 text-sm text-muted-foreground">Dentro dos critérios normais de acompanhamento.</p>}<StudentSubjectContext student={student} /><StudentOccurrenceContext student={student} /></Link>)}{!studentSearchLoading && searchedStudents.length === 0 ? <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground lg:col-span-2">Nenhum estudante encontrado.</p> : null}</div> : null}</section>

    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 min-[1800px]:grid-cols-10">{metricCards.map(({ key, label, value, icon: Icon, tone, detail }) => <button key={key} type="button" onClick={() => { setActiveMetric(key); setActiveCell(null); setSearch(""); }} className="group rounded-2xl border bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md dark:bg-slate-900 dark:hover:border-slate-700"><span className={`flex size-9 items-center justify-center rounded-xl ${tone}`}><Icon className="size-4.5" /></span><strong className="mt-4 block text-2xl font-black tracking-tight">{typeof value === "number" ? value.toLocaleString("pt-BR") : value}</strong><span className="mt-1 block text-sm font-bold text-slate-700 dark:text-slate-200">{label}</span><span className="mt-1 block text-sm leading-4 text-muted-foreground">{detail}</span></button>)}</section>

    <section className="mt-6 grid gap-6 rounded-3xl border bg-white p-5 shadow-sm dark:bg-slate-900 sm:p-6 lg:grid-cols-[0.85fr_1.4fr]"><div><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-bold uppercase tracking-[0.16em] text-emerald-700 dark:text-emerald-300">{data.flow.isFinalCouncil ? "Fluxo do conselho final" : "Fluxo projetado"}</p>{data.flow.isFinalCouncil ? <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">{data.flow.considerFormativeItineraries ? "Considerando itinerários" : "Sem reprovação em itinerários"}</span> : null}<Tooltip><TooltipTrigger asChild><button type="button" aria-label="Como o fluxo projetado é calculado" className="grid size-6 place-items-center rounded-full text-muted-foreground transition hover:bg-slate-100 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-slate-800"><Info className="size-3.5" /></button></TooltipTrigger><TooltipContent side="top" className="max-w-sm p-3 text-sm leading-5">{data.flow.isFinalCouncil ? "Reflete as deliberações do conselho do 4º bimestre (ajustes de nota, regra de itinerários formativos e decisões manuais). Aprovados e Progressão Parcial (1ª/2ª série) contam positivamente no fluxo; desistentes e reprovados reduzem a taxa; transferidos ficam fora." : "Esta projeção estima o resultado ao fim do ano caso o desempenho atual se mantenha. Considera 24 pontos anuais, frequência mínima de 75% e progressão parcial em até quatro componentes. Componentes marcados como “s/n” não entram no cálculo. Uma nota pendente só deixa o caso sem projeção quando ainda pode mudar o resultado. Desistências contam como abandono; transferências não entram na taxa."}</TooltipContent></Tooltip></div><div className="mt-3 flex items-end gap-3"><strong className="text-5xl font-black tracking-tight">{data.flow.overall.projectedApprovalRate === null ? "—" : `${data.flow.overall.projectedApprovalRate.toLocaleString("pt-BR")}%`}</strong><span className="pb-1 text-sm text-muted-foreground">{data.flow.isFinalCouncil ? "fluxo deliberado" : "aprovação projetada"}</span></div>{data.flow.isFinalCouncil && data.flow.finalSummary && data.flow.flowTargetRate !== null && data.flow.flowTargetRate !== undefined ? <div className="mt-4"><div className="mb-1 flex items-center justify-between text-xs text-muted-foreground"><span>Meta: <strong className="text-foreground">{data.flow.flowTargetRate.toLocaleString("pt-BR")}%</strong></span><span className={data.flow.finalSummary.targetGapPoints !== null && data.flow.finalSummary.targetGapPoints >= 0 ? "font-semibold text-emerald-700 dark:text-emerald-400" : "font-semibold text-amber-700 dark:text-amber-300"}>{data.flow.finalSummary.targetGapPoints !== null && data.flow.finalSummary.targetGapPoints >= 0 ? `Meta atingida (+${data.flow.finalSummary.targetGapPoints.toLocaleString("pt-BR")} p.p.)` : `Faltam ${Math.abs(data.flow.finalSummary.targetGapPoints ?? 0).toLocaleString("pt-BR")} p.p. (${data.flow.finalSummary.studentsNeededForTarget} ${data.flow.finalSummary.studentsNeededForTarget === 1 ? "aluno" : "alunos"})`}</span></div><div className="relative h-2 overflow-visible rounded-full bg-slate-100 dark:bg-slate-800"><div className={`h-full rounded-full transition-all ${data.flow.finalSummary.targetGapPoints !== null && data.flow.finalSummary.targetGapPoints >= 0 ? "bg-emerald-500" : "bg-sky-500"}`} style={{ width: `${Math.min(100, data.flow.overall.projectedApprovalRate ?? 0)}%` }} /><span aria-hidden="true" className="absolute -top-1 bottom-[-4px] w-0.5 rounded-full bg-slate-900 dark:bg-white" style={{ left: `${Math.min(100, Math.max(0, data.flow.flowTargetRate))}%` }} /></div></div> : null}{data.flow.isFinalCouncil && data.flow.finalSummary ? <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm"><span><strong>{data.flow.finalSummary.approved}</strong> aprovados</span><span><strong>{data.flow.finalSummary.partialProgression}</strong> prog. parcial</span><span><strong>{data.flow.finalSummary.failedGrade + data.flow.finalSummary.failedAttendance}</strong> reprovados</span><span><strong>{data.flow.finalSummary.dropout}</strong> desistentes</span><span><strong>{data.flow.finalSummary.inFinalExam}</strong> na final</span><span><strong>{data.flow.finalSummary.totalAdjustments}</strong> ajustes</span></div> : <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm"><span><strong>{data.flow.overall.projectedApproved}</strong> aprovados</span><span><strong>{data.flow.overall.projectedRetained}</strong> retidos</span><span><strong>{data.flow.overall.abandonment}</strong> abandono</span><span><strong>{data.flow.overall.insufficientData}</strong> sem dados suficientes</span></div>}{data.flow.overall.thirdGradeProjectedConclusionRate !== null ? <div className="mt-5 rounded-2xl bg-violet-50 p-4 text-violet-950 dark:bg-violet-950/35 dark:text-violet-100"><p className="text-sm font-bold">{data.flow.isFinalCouncil ? "Conclusão da 3ª série" : "Conclusão projetada da 3ª série"}</p><strong className="mt-1 block text-2xl">{data.flow.overall.thirdGradeProjectedConclusionRate.toLocaleString("pt-BR")}%</strong><p className="mt-1 text-sm opacity-75">Aprovação com dependência conta no fluxo, mas não como conclusão.</p></div> : null}</div><div><h2 className="text-lg font-extrabold">Por série</h2><div className="mt-4 space-y-4">{data.flow.byGrade.map((item) => <div key={item.id}><div className="mb-1.5 flex items-center justify-between text-sm"><span className="font-bold">{item.label}</span><span><strong>{item.projectedApprovalRate === null ? "—" : `${item.projectedApprovalRate.toLocaleString("pt-BR")}%`}</strong> · {item.coverageRate.toLocaleString("pt-BR")}% com projeção</span></div><div className="h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${item.projectedApprovalRate ?? 0}%` }} /></div></div>)}</div><div className="mt-6 border-t pt-4"><div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-bold">Turmas com menor projeção</h3><span className="text-sm text-muted-foreground">mínimo 1 estudante com projeção</span></div><div className="grid gap-2 sm:grid-cols-2">{data.flow.byClass.filter((item) => item.resolved > 0).slice(0, 6).map((item) => <div key={item.id} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5 text-sm dark:bg-slate-800"><span className="font-semibold">{item.label}</span><strong>{item.projectedApprovalRate?.toLocaleString("pt-BR") ?? "—"}%</strong></div>)}</div></div></div></section>

    <section className="mt-6 rounded-3xl border bg-white p-5 shadow-sm dark:bg-slate-900 sm:p-6"><div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-extrabold">Ritmo por série e disciplina</h2><p className="mt-1 text-sm text-muted-foreground">Quantidade e percentual de estudantes abaixo da pontuação acumulada esperada.</p></div><span className="text-sm text-muted-foreground">Clique em uma célula para ver os estudantes</span></div><div className="overflow-x-auto"><table className="w-full min-w-[900px] text-sm"><thead><tr className="border-b"><th className="sticky left-0 bg-white px-3 py-3 text-left text-sm font-bold text-muted-foreground dark:bg-slate-900">Série</th>{subjects.map(([key, name]) => <th key={key} className="min-w-32 px-3 py-3 text-center text-sm font-bold text-muted-foreground">{name}</th>)}</tr></thead><tbody>{gradeLevels.map((grade) => <tr key={grade} className="border-b last:border-0"><th className="sticky left-0 bg-white px-3 py-4 text-left font-extrabold dark:bg-slate-900">{grade}ª série</th>{subjects.map(([subjectKey]) => { const cell = data.matrix.find((item) => item.gradeLevel === grade && item.normalizedName === subjectKey); return <td key={subjectKey} className="px-2 py-2 text-center">{cell ? <button type="button" onClick={() => { setActiveCell(cell); setActiveMetric(null); setSearch(""); }} className={`w-full rounded-xl px-3 py-2 transition hover:ring-2 hover:ring-sky-300 ${cell.percentage >= 30 ? "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200" : cell.percentage >= 15 ? "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200" : "bg-slate-50 text-slate-700 dark:bg-slate-800 dark:text-slate-200"}`}><strong>{cell.offPace}</strong><span className="ml-1 text-sm opacity-75">· {cell.percentage}%</span></button> : <span className="text-slate-300 dark:text-slate-700">—</span>}</td>; })}</tr>)}</tbody></table></div></section>

    <div className="mt-6 grid gap-6 xl:grid-cols-[1.35fr_0.9fr]">
      <section className="rounded-3xl border bg-white p-5 shadow-sm dark:bg-slate-900 sm:p-6"><div className="mb-4"><h2 className="text-lg font-extrabold">Turmas que pedem acompanhamento</h2><p className="mt-1 text-sm text-muted-foreground">Dimensões separadas, sem pontuação opaca.</p></div><div className="space-y-2">{data.classes.map((item) => <Link key={item.id} href={`/hub/conselhos/${data.selected!.councilId}/turmas/${item.id}`} className="group grid gap-3 rounded-2xl border p-4 transition hover:border-sky-300 hover:bg-sky-50/40 dark:hover:border-sky-800 dark:hover:bg-sky-950/20 md:grid-cols-[minmax(140px,1fr)_repeat(8,minmax(58px,auto))_24px] md:items-center"><div><strong>{item.name}</strong><p className="text-sm text-muted-foreground">{item.gradeLevel ? `${item.gradeLevel}ª série` : "Série não identificada"} · {shiftLabels[item.shift] ?? item.shift}</p></div><SmallMetric value={item.monitoring} label="Monitor." description="Estudantes fora do ritmo esperado, ainda sem risco acadêmico projetado." /><SmallMetric value={item.academicRisk} label="Risco" description="Estudantes com risco acadêmico de retenção ou de não conclusão." /><SmallMetric value={item.lowAttendance} label="Frequência" description="Estudantes com frequência numérica abaixo de 80%." /><SmallMetric value={item.infrequent} label="Infrequentes" description="Estudantes marcados manualmente como infrequentes no Conselho de Classe." /><SmallMetric value={item.dropout} label="Desistentes" description="Estudantes marcados como desistentes; entram como abandono no fluxo projetado." /><SmallMetric value={item.transferred} label="Transferidos" description="Estudantes transferidos para outra escola; ficam fora do cálculo de fluxo." /><SmallMetric value={item.behaviorRecords} label="Registros" description="Total de registros de comportamento feitos pela equipe no conselho." /><SmallMetric value={item.riskWithoutRecord} label="Sem registro" description="Estudantes em risco acadêmico ainda sem discussão, observação, comportamento ou intervenção registrada." /><ArrowUpRight className="size-4 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-sky-600" /></Link>)}</div></section>
      <section className="rounded-3xl border bg-white p-5 shadow-sm dark:bg-slate-900 sm:p-6"><div className="mb-4"><h2 className="text-lg font-extrabold">Qualidade dos dados</h2><p className="mt-1 text-sm text-muted-foreground">Pendências da versão atual, sem impacto artificial no risco.</p></div><div className="grid grid-cols-2 gap-3"><QualityTotal value={data.metrics.missingGrades} label="Notas pendentes" /><QualityTotal value={data.quality.missingAttendance} label="Frequências ausentes" /><QualityTotal value={data.metrics.infrequent} label="Infrequentes observados" /><QualityTotal value={data.metrics.dropout} label="Desistentes observados" /></div><div className="mt-5 space-y-3">{data.quality.bySubject.slice(0, 8).map((item) => <div key={item.id}><div className="flex items-center justify-between gap-3 text-sm"><span className="truncate font-medium">{item.label}</span><strong>{item.missingGrades}</strong></div><div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full rounded-full bg-amber-500" style={{ width: `${Math.min(100, data.metrics.missingGrades ? item.missingGrades / data.metrics.missingGrades * 100 : 0)}%` }} /></div></div>)}</div></section>
    </div>

    <StudentDialog open={detailOpen} onOpenChange={(open) => { if (!open) { setActiveMetric(null); setActiveCell(null); setSearch(""); } }} title={activeCell ? `${activeCell.displayName} · ${activeCell.gradeLevel}ª série` : metricCards.find((item) => item.key === activeMetric)?.label ?? "Estudantes"} description={activeCell ? `${activeCell.offPace} estudantes abaixo do ritmo esperado.` : `${detailTotal} estudantes nesta visão.`} students={detailStudents} total={detailTotal} search={search} onSearch={setSearch} activeCell={activeCell} actionHref={activeMetric === "pendingInterventions" ? "/hub/intervencoes" : undefined} loading={detailLoading} hasMore={Boolean(detailQuery.hasNextPage)} loadingMore={detailQuery.isFetchingNextPage} onLoadMore={() => void detailQuery.fetchNextPage()} />
  </main></TooltipProvider>;
}

function SmallMetric({ value, label, description }: { value: number; label: string; description: string }) { return <Tooltip><TooltipTrigger asChild><span tabIndex={0} className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"><strong className="block text-sm">{value}</strong><span className="text-sm text-muted-foreground underline decoration-dotted underline-offset-2">{label}</span></span></TooltipTrigger><TooltipContent side="top" className="max-w-64 text-sm leading-5">{description}</TooltipContent></Tooltip>; }
function QualityTotal({ value, label }: { value: number; label: string }) { return <div className="rounded-2xl bg-slate-50 p-4 dark:bg-slate-800"><strong className="text-xl font-black">{value}</strong><p className="mt-1 text-sm text-muted-foreground">{label}</p></div>; }

function SubjectAbbreviationList({ label, subjects }: { label: string; subjects: DashboardStudent["alerts"]["subjectDetails"] }) {
  if (!subjects.length) return null;
  return <p className="text-sm leading-5 text-muted-foreground"><span className="font-medium text-foreground">{label}:</span>{" "}{subjects.map((subject, index) => <span key={subject.subjectId}>{index > 0 ? ", " : ""}<Tooltip><TooltipTrigger asChild><span tabIndex={0} className="cursor-help font-semibold text-foreground underline decoration-dotted underline-offset-2">{subjectAbbreviation(subject.subjectName)}</span></TooltipTrigger><TooltipContent side="top">{subject.subjectName}</TooltipContent></Tooltip></span>)}</p>;
}

function StudentSubjectContext({ student }: { student: DashboardStudent }) {
  const offPace = student.alerts.subjectDetails.filter((subject) => subject.offPace);
  const pending = student.alerts.subjectDetails.filter((subject) => subject.missingGradeCount > 0);
  if (!offPace.length && !pending.length) return null;
  return <div className="mt-2 border-t pt-2"><SubjectAbbreviationList label="Fora do ritmo" subjects={offPace} /><SubjectAbbreviationList label="Notas pendentes" subjects={pending} /></div>;
}

function StudentOccurrenceContext({ student }: { student: DashboardStudent }) {
  if (!student.occurrences.latest) return null;
  return <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/25 dark:text-amber-200"><strong>{student.occurrences.count} {student.occurrences.count === 1 ? "ocorrência" : "ocorrências"}</strong><span className="mx-1.5">·</span>Última: {STUDENT_OCCURRENCE_LABELS[student.occurrences.latest.category]}</div>;
}

function StudentSituationNote({ student }: { student: DashboardStudent }) {
  if (student.attendanceSituation === "regular") return null;
  const tone = student.attendanceSituation === "dropout" ? "text-rose-700 dark:text-rose-300" : student.attendanceSituation === "transferred" ? "text-sky-700 dark:text-sky-300" : "text-amber-700 dark:text-amber-300";
  return <p className={`mt-1 text-sm font-semibold ${tone}`}>{STUDENT_SITUATION_LABELS[student.attendanceSituation]}{student.attendanceSituation === "transferred" ? " · fora do fluxo" : ""}</p>;
}

function StudentDialog({ open, onOpenChange, title, description, students, total, search, onSearch, activeCell, actionHref, loading, hasMore, loadingMore, onLoadMore }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; description: string; students: DashboardStudent[]; total: number; search: string; onSearch: (value: string) => void; activeCell: DashboardMatrixCell | null; actionHref?: string; loading: boolean; hasMore: boolean; loadingMore: boolean; onLoadMore: () => void }) {
  const scrollRootRef = useRef<HTMLDivElement>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);
  const automaticLoadsRef = useRef(0);

  useEffect(() => {
    automaticLoadsRef.current = 0;
  }, [open, search, title]);

  useEffect(() => {
    const root = scrollRootRef.current;
    const sentinel = loadMoreSentinelRef.current;
    if (!open || !root || !sentinel || !hasMore || loading || loadingMore || automaticLoadsRef.current >= 3 || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      automaticLoadsRef.current += 1;
      observer.disconnect();
      onLoadMore();
    }, { root, rootMargin: "0px 0px 240px 0px" });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, loading, loadingMore, onLoadMore, open, students.length]);

  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[86vh] grid-rows-[auto_auto_minmax(0,1fr)] sm:max-w-3xl"><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription>{actionHref ? <Button asChild size="sm" className="mt-2 w-fit rounded-xl"><Link href={actionHref}><BookOpenCheck className="size-4" />Abrir acompanhamento de intervenções</Link></Button> : null}</DialogHeader><div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={search} onChange={(event) => onSearch(event.target.value)} placeholder="Buscar por estudante, matrícula ou turma" className="pl-9 pr-9" />{loading ? <Loader2 className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-sky-600" /> : null}</div><div ref={scrollRootRef} className="min-h-0 space-y-2 overflow-y-auto pr-1">{loading && students.length === 0 ? Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-28 w-full rounded-2xl" />) : students.map((student) => { const detail = activeCell ? student.alerts.subjectDetails.find((item) => activeCell.subjectIds.includes(item.subjectId)) : null; return <Link key={student.enrollmentId} href={`/hub/alunos/${student.studentId}`} className="group block rounded-2xl border p-4 transition hover:border-sky-300 hover:bg-sky-50/40 dark:hover:border-sky-800 dark:hover:bg-sky-950/20"><div className="flex flex-wrap items-start justify-between gap-2"><div><strong className="text-sm">{student.name}</strong><p className="mt-0.5 text-sm text-muted-foreground">{student.enrollmentNumber} · Turma {student.className}</p><StudentSituationNote student={student} /></div><div className="flex items-center gap-2"><span className="rounded-full bg-slate-100 px-2.5 py-1 text-sm font-bold dark:bg-slate-800">{academicLabels[student.alerts.academicStatus]}</span><ArrowUpRight className="size-4 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-sky-600" /></div></div>{detail ? <p className="mt-3 text-sm text-muted-foreground">{detail.accumulatedPoints.toLocaleString("pt-BR")} pontos acumulados · esperado {detail.expectedPoints.toLocaleString("pt-BR")}{detail.requiredAverage !== null ? ` · precisa de média ${detail.requiredAverage.toLocaleString("pt-BR")} nos próximos bimestres` : ""}</p> : <>{student.alerts.reasons.length ? <p className="mt-3 text-sm leading-5 text-muted-foreground">{student.alerts.reasons.join(" · ")}</p> : null}<StudentSubjectContext student={student} /></>}<StudentOccurrenceContext student={student} /></Link>; })}{!loading && students.length === 0 ? <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">Nenhum estudante encontrado.</div> : null}{students.length > 0 ? <div className="space-y-2 pb-1 pt-2 text-center"><div ref={loadMoreSentinelRef} aria-hidden className="h-px" /><p aria-live="polite" className="text-sm text-muted-foreground">{loadingMore ? "Carregando mais estudantes..." : `${students.length.toLocaleString("pt-BR")} de ${total.toLocaleString("pt-BR")} estudantes carregados`}</p>{hasMore ? <Button type="button" variant="outline" className="w-full rounded-xl" onClick={onLoadMore} disabled={loadingMore}>{loadingMore ? <Loader2 className="size-4 animate-spin" /> : null}{loadingMore ? "Carregando..." : "Carregar mais estudantes"}</Button> : <p className="text-sm font-medium text-muted-foreground">Fim da lista</p>}</div> : null}</div></DialogContent></Dialog>;
}
