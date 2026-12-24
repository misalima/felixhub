"use client";

import { Fragment, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock3,
  Copy,
  Eye,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  History,
  Loader2,
  Printer,
  Search,
  Upload,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { closingStatusClass } from "@/components/class-council/ClosingStudentPanel";
import { classCouncilQueryKeys, useClosingMonitoring } from "@/hooks/useClassCouncils";
import { councilFetch } from "@/lib/class-council/client";
import {
  formatMonitoringSummaryWhatsApp,
  groupMonitoringByTeacher,
  monitoringActionLabel,
} from "@/lib/class-council/monitoringReports";
import { shortSubjectName } from "@/lib/class-council/presentation";
import { cn } from "@/lib/utils";
import type {
  ClosingMonitoringResponse,
  MonitoringDivergenceItem,
  MonitoringDivergenceStatus,
  MonitoringTeacherAction,
  SagealUploadBatchResponse,
  SystemDerivedStudentStatus,
} from "@/types/closing-monitoring";

const DIVERGENCE_STATUS_META: Record<
  MonitoringDivergenceStatus,
  { label: string; dotClass: string; triggerClass: string }
> = {
  pending_entry: {
    label: "Pendente de lançamento",
    dotClass: "bg-amber-500",
    triggerClass:
      "border-amber-200 bg-amber-50/70 text-amber-950 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200",
  },
  corrected: {
    label: "Corrigido",
    dotClass: "bg-emerald-500",
    triggerClass:
      "border-emerald-200 bg-emerald-50/70 text-emerald-950 dark:border-emerald-900/70 dark:bg-emerald-950/30 dark:text-emerald-200",
  },
  review_decision: {
    label: "Decisão a rever",
    dotClass: "bg-violet-500",
    triggerClass:
      "border-violet-200 bg-violet-50/70 text-violet-950 dark:border-violet-900/70 dark:bg-violet-950/30 dark:text-violet-200",
  },
};

function systemStatusBadgeClass(status: SystemDerivedStudentStatus): string {
  if (status === "approved") {
    return "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300";
  }
  if (status === "partial_progression") {
    return "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200";
  }
  if (status === "incomplete") {
    return "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300";
  }
  return "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200";
}

function actionPillClass(action: MonitoringTeacherAction): string {
  if (action === "approve") {
    return "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300";
  }
  if (action === "fail") {
    return "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200";
  }
  return "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200";
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatGradeValue(value: number | null, raw?: string | null): string {
  if (value !== null) {
    return value.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  }
  if (raw && !/^[-–—*]+$/.test(raw)) return raw;
  return "—";
}

function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .trim();
}

function MonitoringSkeleton() {
  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <Skeleton className="mb-4 h-9 w-40 rounded-lg" />
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-8 w-80" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </div>
        <Skeleton className="h-10 w-52 rounded-lg" />
      </div>
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-24 rounded-2xl" />
      </div>
      <Skeleton className="h-80 rounded-2xl" />
    </main>
  );
}

export function ClosingResultMonitoring({ councilId }: { councilId: string }) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const { data, error, isPending } = useClosingMonitoring(councilId);

  const [activeTab, setActiveTab] = useState<"divergences" | "observations" | "classes">("divergences");
  const [uploading, setUploading] = useState(false);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [dragActive, setDragActive] = useState(false);
  const [uploadReport, setUploadReport] = useState<SagealUploadBatchResponse | null>(null);
  const [uploadError, setUploadError] = useState("");
  const [savingKeys, setSavingKeys] = useState<Set<string>>(() => new Set());

  // Filtros da aba de divergências
  const [groupBy, setGroupBy] = useState<"class" | "teacher">("class");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | MonitoringDivergenceStatus>("all");
  const [classFilter, setClassFilter] = useState<string>("all");
  const [teacherFilter, setTeacherFilter] = useState<string>("all");
  const [onlyCritical, setOnlyCritical] = useState(false);

  // Filtros da aba de observação (retidos com disciplina aprovada no conselho)
  const [observationSearch, setObservationSearch] = useState("");
  const [observationClassFilter, setObservationClassFilter] = useState<string>("all");

  // Filtros da aba de turmas e histórico
  const [classTabFilter, setClassTabFilter] = useState<"all" | "pending" | "divergent" | "matched">("all");
  const [expandedHistoryClassIds, setExpandedHistoryClassIds] = useState<Set<string>>(() => new Set());

  const teacherOptions = useMemo(() => {
    if (!data) return [];
    return groupMonitoringByTeacher(data.divergencesByClass).map((teacher) => ({
      key: teacher.teacherKey,
      name: teacher.teacherName,
      count: teacher.totalAdjustments,
    }));
  }, [data]);

  const filteredGroups = useMemo(() => {
    if (!data) return [];
    const query = normalizeSearch(search);

    return data.divergencesByClass
      .filter((group) => classFilter === "all" || group.classId === classFilter)
      .map((group) => {
        const students = group.students
          .filter((student) => !onlyCritical || student.isCriticalApprovalMismatch)
          .map((student) => {
            const matchingItems = student.items.filter((item) => {
              if (statusFilter !== "all" && item.status !== statusFilter) return false;
              if (!query) return true;
              const haystack = normalizeSearch(
                `${group.displayName} ${group.officialCode} ${student.studentName} ${student.enrollmentNumber ?? ""} ${student.councilStatusLabel} ${student.systemStatusLabel} ${item.subjectName} ${item.teacherName ?? ""} ${item.councilSubjectLabel} ${item.systemSubjectLabel}`,
              );
              return haystack.includes(query);
            });
            return { ...student, items: matchingItems };
          })
          .filter((student) => student.items.length > 0);
        return { ...group, students };
      })
      .filter((group) => group.students.length > 0);
  }, [classFilter, data, onlyCritical, search, statusFilter]);

  const filteredTeacherGroups = useMemo(() => {
    if (!data) return [];
    return groupMonitoringByTeacher(data.divergencesByClass, {
      includeStatuses: statusFilter === "all" ? undefined : new Set([statusFilter]),
      classIds: classFilter === "all" ? null : new Set([classFilter]),
      teacherKey: teacherFilter === "all" ? null : teacherFilter,
      onlyCritical,
      search,
    });
  }, [classFilter, data, onlyCritical, search, statusFilter, teacherFilter]);

  const filteredObservationGroups = useMemo(() => {
    if (!data) return [];
    const query = normalizeSearch(observationSearch);

    return data.observationsByClass
      .filter((group) => observationClassFilter === "all" || group.classId === observationClassFilter)
      .map((group) => {
        const students = group.students
          .map((student) => {
            const matchingItems = student.items.filter((item) => {
              if (!query) return true;
              const haystack = normalizeSearch(
                `${group.displayName} ${group.officialCode} ${student.studentName} ${student.enrollmentNumber ?? ""} ${student.councilStatusLabel} ${student.systemStatusLabel} ${item.subjectName} ${item.teacherName ?? ""} ${item.councilSubjectLabel} ${item.systemSubjectLabel}`,
              );
              return haystack.includes(query);
            });
            return { ...student, items: matchingItems };
          })
          .filter((student) => student.items.length > 0);
        return { ...group, students };
      })
      .filter((group) => group.students.length > 0);
  }, [data, observationClassFilter, observationSearch]);

  const visibleStudentCount = useMemo(
    () =>
      groupBy === "class"
        ? filteredGroups.reduce((sum, group) => sum + group.students.length, 0)
        : filteredTeacherGroups.reduce((sum, teacher) => sum + teacher.totalAdjustments, 0),
    [filteredGroups, filteredTeacherGroups, groupBy],
  );
  const visibleItemCount = useMemo(
    () =>
      groupBy === "class"
        ? filteredGroups.reduce(
            (sum, group) => sum + group.students.reduce((inner, student) => inner + student.items.length, 0),
            0,
          )
        : filteredTeacherGroups.reduce((sum, teacher) => sum + teacher.totalAdjustments, 0),
    [filteredGroups, filteredTeacherGroups, groupBy],
  );

  const filteredClasses = useMemo(() => {
    if (!data) return [];
    return data.classes.filter((item) => {
      if (classTabFilter === "pending") return !item.hasMap;
      if (classTabFilter === "divergent") return item.hasMap && item.divergentStudents > 0;
      if (classTabFilter === "matched") return item.hasMap && item.divergentStudents === 0;
      return true;
    });
  }, [classTabFilter, data]);

  const hasActiveFilters =
    search.trim().length > 0
    || statusFilter !== "all"
    || classFilter !== "all"
    || (groupBy === "teacher" && teacherFilter !== "all")
    || onlyCritical;

  async function copyQuickSummary(mode: "teacher" | "class") {
    if (!data) return;
    const text = formatMonitoringSummaryWhatsApp(data, {
      groupBy: mode,
      includeStatuses: new Set<MonitoringDivergenceStatus>(["pending_entry", "review_decision"]),
    });
    try {
      await navigator.clipboard.writeText(text);
      toast.success(
        mode === "teacher"
          ? "Resumo por professor copiado para colar no grupo."
          : "Resumo por turma copiado para colar no grupo.",
      );
    } catch {
      toast.error("Não foi possível copiar o resumo automaticamente.");
    }
  }

  async function handleFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    if (!files.length || uploading) return;

    setUploading(true);
    setUploadingCount(files.length);
    setUploadError("");

    try {
      const form = new FormData();
      for (const file of files) {
        form.append("files", file);
      }
      const report = await councilFetch<SagealUploadBatchResponse>(
        `/api/class-councils/${councilId}/monitoring/upload`,
        { method: "POST", body: form },
      );
      setUploadReport(report);
      await queryClient.invalidateQueries({ queryKey: classCouncilQueryKeys.monitoring(councilId) });

      if (report.uploadedCount > 0 && report.failedCount === 0) {
        const resolvedNote =
          report.resolvedDivergencesCount > 0
            ? ` · ${report.resolvedDivergencesCount} ${report.resolvedDivergencesCount === 1 ? "divergência resolvida removida" : "divergências resolvidas removidas"}`
            : "";
        toast.success(
          `${report.uploadedCount} ${report.uploadedCount === 1 ? "mapa processado" : "mapas processados"}${resolvedNote}.`,
        );
      } else if (report.uploadedCount > 0 && report.failedCount > 0) {
        toast.warning(
          `${report.uploadedCount} ${report.uploadedCount === 1 ? "mapa enviado" : "mapas enviados"}, mas ${report.failedCount} ${report.failedCount === 1 ? "arquivo falhou" : "arquivos falharam"}.`,
        );
      } else {
        toast.error("Nenhum arquivo pôde ser processado. Verifique os detalhes abaixo.");
      }
    } catch (reason) {
      const message =
        reason instanceof Error ? reason.message : "Não foi possível enviar os mapas do SAGEAL.";
      setUploadError(message);
      toast.error(message);
    } finally {
      setUploading(false);
      setUploadingCount(0);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function onFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files?.length) {
      void handleFiles(event.target.files);
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragActive(false);
    if (event.dataTransfer.files?.length) {
      void handleFiles(event.dataTransfer.files);
    }
  }

  async function updateStatus(
    classId: string,
    enrollmentId: string | null,
    item: MonitoringDivergenceItem,
    nextStatus: MonitoringDivergenceStatus,
  ) {
    if (item.status === nextStatus) return;
    const keyId = `${classId}:${item.divergenceKey}`;
    const queryKey = classCouncilQueryKeys.monitoring(councilId);
    const previous = queryClient.getQueryData<ClosingMonitoringResponse>(queryKey);

    setSavingKeys((current) => new Set(current).add(keyId));

    // Atualização otimista para resposta imediata na interface.
    if (previous) {
      const nextStatusCounts = { ...previous.summary.statusCounts };
      if (!item.isObservationOnly) {
        nextStatusCounts[item.status] = Math.max(0, nextStatusCounts[item.status] - 1);
        nextStatusCounts[nextStatus] = (nextStatusCounts[nextStatus] ?? 0) + 1;
      }

      const updateGroupList = (groups: ClosingMonitoringResponse["divergencesByClass"]) =>
        groups.map((group) =>
          group.classId !== classId
            ? group
            : {
                ...group,
                students: group.students.map((student) => ({
                  ...student,
                  items: student.items.map((candidate) =>
                    candidate.divergenceKey === item.divergenceKey
                      ? {
                          ...candidate,
                          status: nextStatus,
                          statusUpdatedAt: new Date().toISOString(),
                          staleCorrected: false,
                        }
                      : candidate,
                  ),
                })),
              },
        );

      queryClient.setQueryData<ClosingMonitoringResponse>(queryKey, {
        ...previous,
        summary: { ...previous.summary, statusCounts: nextStatusCounts },
        divergencesByClass: updateGroupList(previous.divergencesByClass),
        observationsByClass: updateGroupList(previous.observationsByClass),
      });
    }

    try {
      await councilFetch(`/api/class-councils/${councilId}/monitoring/divergences`, {
        method: "PATCH",
        body: JSON.stringify({
          classId,
          divergenceKey: item.divergenceKey,
          enrollmentId,
          subjectId: item.subjectId,
          status: nextStatus,
        }),
      });
      await queryClient.invalidateQueries({ queryKey });
    } catch (reason) {
      if (previous) queryClient.setQueryData(queryKey, previous);
      toast.error(
        reason instanceof Error ? reason.message : "Não foi possível salvar o estado da divergência.",
      );
    } finally {
      setSavingKeys((current) => {
        const next = new Set(current);
        next.delete(keyId);
        return next;
      });
    }
  }

  function toggleClassHistory(classId: string) {
    setExpandedHistoryClassIds((current) => {
      const next = new Set(current);
      if (next.has(classId)) next.delete(classId);
      else next.add(classId);
      return next;
    });
  }

  if (isPending) return <MonitoringSkeleton />;

  if (error || !data) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        <Button variant="ghost" asChild className="mb-4">
          <Link href={`/hub/conselhos/${councilId}`}>
            <ArrowLeft className="h-4 w-4" />
            Voltar ao Conselho Final
          </Link>
        </Button>
        <div className="flex items-center gap-3 rounded-2xl border border-destructive/30 bg-destructive/10 p-5 text-sm text-destructive">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <span>{error instanceof Error ? error.message : "Não foi possível carregar o monitoramento."}</span>
        </div>
      </main>
    );
  }

  const { summary } = data;
  const checkedShare =
    summary.totalStudents > 0
      ? Math.round((summary.checkedStudents / summary.totalStudents) * 100)
      : 0;

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8 min-[1800px]:max-w-[1600px]">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".xls,.html,.htm,application/vnd.ms-excel,text/html"
        className="sr-only"
        onChange={onFileInputChange}
        aria-label="Selecionar arquivos do Mapa Geral de Notas do SAGEAL"
      />

      <Button variant="ghost" asChild className="mb-4">
        <Link href={`/hub/conselhos/${councilId}`}>
          <ArrowLeft className="h-4 w-4" />
          Conselho final
        </Link>
      </Button>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Monitoramento de resultados · {data.council.schoolYear}
          </h1>
          <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
            Conferência aluno por aluno e componente por componente entre o Conselho Final e os Mapas Gerais de Notas exportados do SAGEAL.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {summary.uploadedClassesCount > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">
                  <Printer className="h-4 w-4" />
                  Relatórios e exportação
                  <ChevronDown className="h-4 w-4 opacity-70" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80">
                <DropdownMenuItem asChild>
                  <Link
                    href={`/hub/conselhos/${councilId}/monitoramento/relatorios?tipo=resumo`}
                    className="items-start"
                  >
                    <FileText className="mt-0.5 h-4 w-4 text-muted-foreground" />
                    <div>
                      <p className="font-medium leading-tight">Resumo para o grupo</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Sem nome de aluno e sem nota · por professor ou turma
                      </p>
                    </div>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link
                    href={`/hub/conselhos/${councilId}/monitoramento/relatorios?tipo=detalhado-professor`}
                    className="items-start"
                  >
                    <GraduationCap className="mt-0.5 h-4 w-4 text-muted-foreground" />
                    <div>
                      <p className="font-medium leading-tight">Detalhado por professor</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        1 professor por página · alunos e ação (Aprovar / Reprovar)
                      </p>
                    </div>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link
                    href={`/hub/conselhos/${councilId}/monitoramento/relatorios?tipo=detalhado-turma`}
                    className="items-start"
                  >
                    <Users className="mt-0.5 h-4 w-4 text-muted-foreground" />
                    <div>
                      <p className="font-medium leading-tight">Detalhado por turma</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Turma por turma com professor, alunos e ação
                      </p>
                    </div>
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => void copyQuickSummary("teacher")}>
                  <Copy className="h-4 w-4 text-muted-foreground" />
                  Copiar resumo por professor (p/ grupo)
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void copyQuickSummary("class")}>
                  <Copy className="h-4 w-4 text-muted-foreground" />
                  Copiar resumo por turma (p/ grupo)
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button
            type="button"
            disabled={uploading || summary.totalClasses === 0}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Processando {uploadingCount} {uploadingCount === 1 ? "arquivo" : "arquivos"}
              </>
            ) : (
              <>
                <Upload className="h-4 w-4" />
                Enviar mapas do SAGEAL
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Contadores principais */}
      <section aria-label="Resumo da conferência" className="mb-6 grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/55 p-4 dark:border-emerald-900/70 dark:bg-emerald-950/20">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-emerald-900 dark:text-emerald-200">
              Conferidos e iguais
            </span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="mt-2 text-3xl font-bold tracking-tight text-emerald-950 tabular-nums dark:text-emerald-100">
            {summary.matchedStudents}
          </p>
          <p className="mt-1 text-xs text-emerald-800/85 tabular-nums dark:text-emerald-300/85">
            {summary.checkedStudents} de {summary.totalStudents} estudantes conferidos ({checkedShare}%)
          </p>
          {summary.observationStudents > 0 && (
            <button
              type="button"
              onClick={() => setActiveTab("observations")}
              className="mt-1 inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-amber-800 underline-offset-2 hover:underline dark:text-amber-300"
            >
              <Eye className="h-3 w-3" />
              {summary.observationStudents} retido(s) em observação
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setActiveTab("divergences")}
          className="rounded-2xl border border-rose-200/80 bg-rose-50/55 p-4 text-left transition hover:border-rose-300 hover:bg-rose-50/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-rose-900/70 dark:bg-rose-950/20 dark:hover:border-rose-800"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-rose-900 dark:text-rose-200">
              Divergentes
            </span>
            <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-rose-400" />
          </div>
          <p className="mt-2 text-3xl font-bold tracking-tight text-rose-950 tabular-nums dark:text-rose-100">
            {summary.divergentStudents}
          </p>
          <p className="mt-1 text-xs text-rose-800/85 tabular-nums dark:text-rose-300/85">
            {summary.divergenceItemsCount}{" "}
            {summary.divergenceItemsCount === 1 ? "diferença registrada" : "diferenças registradas"}
            {summary.criticalStudents > 0
              ? ` · ${summary.criticalStudents} aprovado(s) no conselho`
              : ""}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab("classes");
            setClassTabFilter(summary.pendingClassesCount > 0 ? "pending" : "all");
          }}
          className="rounded-2xl border border-slate-200/90 bg-white p-4 text-left transition hover:border-slate-300 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-white/10 dark:bg-card"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-muted-foreground">
              Turmas ainda sem mapa
            </span>
            <Clock3 className="h-4 w-4 text-muted-foreground" />
          </div>
          <p className="mt-2 text-3xl font-bold tracking-tight text-foreground tabular-nums">
            {summary.pendingClassesCount}
          </p>
          <p className="mt-1 text-xs text-muted-foreground tabular-nums">
            {summary.uploadedClassesCount} de {summary.totalClasses} turmas com mapa enviado
          </p>
        </button>
      </section>

      {/* Zona de arrastar e soltar compacta para múltiplos arquivos */}
      <div
        onDragOver={(event) => {
          event.preventDefault();
          if (!dragActive) setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={onDrop}
        className={cn(
          "mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed px-4 py-3 text-sm transition-colors",
          dragActive
            ? "border-primary bg-primary/5"
            : "border-slate-300/90 bg-white/75 dark:border-slate-700 dark:bg-card/70",
        )}
      >
        <div className="flex min-w-0 items-center gap-3">
          <FileSpreadsheet className="h-5 w-5 shrink-0 text-primary" />
          <div className="min-w-0">
            <p className="font-medium text-foreground">
              Arraste um ou mais arquivos <span className="font-mono text-xs">.xls</span> do Mapa Geral de Notas do SAGEAL aqui
            </p>
            <p className="text-xs text-muted-foreground">
              Envie um arquivo por turma do jeito que sai do sistema. Ao reenviar uma turma, os dados anteriores são substituídos e divergências já resolvidas saem da lista.
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={uploading || summary.totalClasses === 0}
          onClick={() => fileInputRef.current?.click()}
        >
          Selecionar arquivos
        </Button>
      </div>

      {uploadError && (
        <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-3.5 text-sm text-destructive">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{uploadError}</span>
          </div>
          <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => setUploadError("")} aria-label="Fechar aviso">
            <X className="h-4 w-4" />
          </Button>
        </div>
      )}

      {uploadReport && (
        <section className="mb-6 rounded-2xl border bg-white p-4 shadow-sm dark:bg-card">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Resultado do último envio</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {uploadReport.uploadedCount} {uploadReport.uploadedCount === 1 ? "turma atualizada" : "turmas atualizadas"}
                {uploadReport.resolvedDivergencesCount > 0
                  ? ` · ${uploadReport.resolvedDivergencesCount} ${uploadReport.resolvedDivergencesCount === 1 ? "divergência resolvida removida" : "divergências resolvidas removidas"}`
                  : ""}
                {uploadReport.failedCount > 0
                  ? ` · ${uploadReport.failedCount} ${uploadReport.failedCount === 1 ? "arquivo com erro" : "arquivos com erro"}`
                  : ""}
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground"
              onClick={() => setUploadReport(null)}
              aria-label="Fechar resumo do envio"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          <ul className="mt-3 divide-y rounded-xl border text-sm">
            {uploadReport.results.map((result, idx) => (
              <li key={`${result.fileName}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  {result.ok ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0 text-destructive" />
                  )}
                  <span className="truncate font-medium">
                    {result.ok ? `${result.classDisplayName} (${result.classCode})` : result.fileName}
                  </span>
                  {result.ok && (
                    <span className="truncate text-xs text-muted-foreground">· {result.fileName}</span>
                  )}
                </div>
                {result.ok ? (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
                    <span>{result.studentCount} alunos no mapa</span>
                    <span>·</span>
                    <span className="text-emerald-700 dark:text-emerald-400">{result.matchedStudents} iguais</span>
                    <span>·</span>
                    <span className={result.divergentStudents ? "font-semibold text-rose-700 dark:text-rose-300" : ""}>
                      {result.divergentStudents} divergentes
                    </span>
                    {Boolean(result.resolvedDivergences) && (
                      <>
                        <span>·</span>
                        <span className="font-medium text-emerald-700 dark:text-emerald-400">
                          {result.resolvedDivergences} resolvida(s)
                        </span>
                      </>
                    )}
                  </div>
                ) : (
                  <span className="text-xs text-destructive">{result.error}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as "divergences" | "observations" | "classes")}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="divergences">
              Divergências
              <Badge variant="secondary" className="ml-1.5 px-1.5 py-0 text-xs tabular-nums">
                {summary.divergentStudents}
              </Badge>
            </TabsTrigger>
            <TabsTrigger value="observations">
              <Eye className="mr-1.5 h-3.5 w-3.5" />
              Observação
              <Badge variant="secondary" className="ml-1.5 px-1.5 py-0 text-xs tabular-nums">
                {summary.observationStudents}
              </Badge>
            </TabsTrigger>
            <TabsTrigger value="classes">
              <History className="mr-1.5 h-3.5 w-3.5" />
              Turmas e histórico
              {summary.pendingClassesCount > 0 && (
                <Badge variant="outline" className="ml-1.5 px-1.5 py-0 text-xs tabular-nums">
                  {summary.pendingClassesCount} sem mapa
                </Badge>
              )}
            </TabsTrigger>
          </TabsList>

          {activeTab === "divergences" && summary.divergenceItemsCount > 0 && (
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                {summary.statusCounts.pending_entry} pendente(s)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                {summary.statusCounts.corrected} corrigido(s)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-violet-500" />
                {summary.statusCounts.review_decision} a rever
              </span>
            </div>
          )}
        </div>

        <TabsContent value="divergences" className="mt-0 space-y-5">
          {summary.uploadedClassesCount === 0 ? (
            <div className="rounded-2xl border border-dashed bg-white/80 p-10 text-center dark:bg-card/80">
              <FileSpreadsheet className="mx-auto mb-3 h-9 w-9 text-muted-foreground/70" />
              <h2 className="text-base font-semibold">Nenhum mapa do SAGEAL enviado ainda</h2>
              <p className="mx-auto mt-1.5 max-w-lg text-sm text-muted-foreground">
                Exporte o Mapa Geral de Notas de cada turma no SAGEAL e clique em “Enviar mapas do SAGEAL”. Você pode selecionar todas as turmas de uma vez para conferir os {summary.totalStudents} estudantes.
              </p>
              <Button
                type="button"
                className="mt-5"
                disabled={uploading || summary.totalClasses === 0}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-4 w-4" />
                Enviar primeiros mapas
              </Button>
            </div>
          ) : summary.divergentStudents === 0 ? (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-8 text-center dark:border-emerald-900/70 dark:bg-emerald-950/20">
              <CheckCircle2 className="mx-auto mb-3 h-9 w-9 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-base font-semibold text-emerald-950 dark:text-emerald-100">
                Tudo conferido e igual nas turmas enviadas
              </h2>
              <p className="mx-auto mt-1.5 max-w-lg text-sm text-emerald-900/80 dark:text-emerald-200/80">
                Todos os {summary.matchedStudents} estudantes das {summary.uploadedClassesCount} turmas com mapa enviado estão com resultados idênticos ao Conselho Final.
                {summary.pendingClassesCount > 0
                  ? ` Ainda faltam ${summary.pendingClassesCount} ${summary.pendingClassesCount === 1 ? "turma" : "turmas"} sem mapa enviado.`
                  : ""}
              </p>
            </div>
          ) : (
            <>
              {/* Barra de filtros */}
              <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border bg-white p-3 shadow-sm dark:bg-card">
                <div
                  className="inline-flex rounded-lg border bg-muted/50 p-0.5"
                  role="group"
                  aria-label="Agrupar divergências por"
                >
                  {(
                    [
                      ["class", "Por turma"],
                      ["teacher", "Por professor"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={groupBy === value}
                      onClick={() => setGroupBy(value)}
                      className={cn(
                        "cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-medium transition",
                        groupBy === value
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="relative min-w-[200px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Buscar por estudante, professor, turma ou componente"
                    className="pl-9"
                  />
                </div>

                <Select
                  value={statusFilter}
                  onValueChange={(value) => setStatusFilter(value as "all" | MonitoringDivergenceStatus)}
                >
                  <SelectTrigger className="w-[215px]">
                    <SelectValue placeholder="Filtrar por estado" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos os estados</SelectItem>
                    <SelectItem value="pending_entry">
                      Pendente de lançamento ({summary.statusCounts.pending_entry})
                    </SelectItem>
                    <SelectItem value="corrected">
                      Corrigido ({summary.statusCounts.corrected})
                    </SelectItem>
                    <SelectItem value="review_decision">
                      Decisão a rever ({summary.statusCounts.review_decision})
                    </SelectItem>
                  </SelectContent>
                </Select>

                {groupBy === "teacher" ? (
                  <Select value={teacherFilter} onValueChange={setTeacherFilter}>
                    <SelectTrigger className="w-[210px]">
                      <SelectValue placeholder="Filtrar por professor" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todos os professores ({teacherOptions.length})</SelectItem>
                      {teacherOptions.map((teacher) => (
                        <SelectItem key={teacher.key} value={teacher.key}>
                          {teacher.name} ({teacher.count})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : null}

                <Select value={classFilter} onValueChange={setClassFilter}>
                  <SelectTrigger className="w-[165px]">
                    <SelectValue placeholder="Filtrar por turma" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todas as turmas</SelectItem>
                    {data.divergencesByClass.map((group) => (
                      <SelectItem key={group.classId} value={group.classId}>
                        {group.displayName} ({group.students.length})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {summary.criticalStudents > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant={onlyCritical ? "default" : "outline"}
                    onClick={() => setOnlyCritical((current) => !current)}
                    className={cn(
                      onlyCritical
                        ? "bg-sky-600 text-white hover:bg-sky-700"
                        : "border-sky-200 text-sky-800 hover:bg-sky-50 dark:border-sky-900 dark:text-sky-200 dark:hover:bg-sky-950/30",
                    )}
                  >
                    Aprovado no conselho ({summary.criticalStudents})
                  </Button>
                )}

                {hasActiveFilters && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSearch("");
                      setStatusFilter("all");
                      setClassFilter("all");
                      setTeacherFilter("all");
                      setOnlyCritical(false);
                    }}
                  >
                    Limpar filtros
                  </Button>
                )}
              </div>

              {hasActiveFilters && (
                <p className="text-xs text-muted-foreground tabular-nums">
                  {groupBy === "class"
                    ? `Mostrando ${visibleStudentCount} ${visibleStudentCount === 1 ? "estudante" : "estudantes"} (${visibleItemCount} ${visibleItemCount === 1 ? "divergência" : "divergências"})`
                    : `Mostrando ${filteredTeacherGroups.length} ${filteredTeacherGroups.length === 1 ? "professor" : "professores"} (${visibleItemCount} ${visibleItemCount === 1 ? "ajuste" : "ajustes"})`}
                </p>
              )}

              {groupBy === "teacher" ? (
                filteredTeacherGroups.length === 0 ? (
                  <div className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">
                    Nenhuma pendência por disciplina corresponde aos filtros selecionados.
                  </div>
                ) : (
                  <div className="space-y-5">
                    {filteredTeacherGroups.map((teacher) => (
                      <section
                        key={teacher.teacherKey}
                        className="overflow-hidden rounded-2xl border bg-white shadow-sm dark:bg-card"
                      >
                        <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-slate-50/90 px-4 py-3.5 dark:bg-slate-900/60">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <h2 className="inline-flex items-center rounded-lg bg-slate-900 px-2.5 py-1 text-base font-bold tracking-tight text-white dark:bg-slate-100 dark:text-slate-950">
                              {teacher.teacherName}
                            </h2>
                            <Badge variant="outline" className="tabular-nums">
                              {teacher.classCount} {teacher.classCount === 1 ? "turma" : "turmas"}
                            </Badge>
                            <Badge
                              variant="outline"
                              className="border-rose-200 bg-rose-50 text-rose-800 tabular-nums dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
                            >
                              {teacher.totalAdjustments}{" "}
                              {teacher.totalAdjustments === 1 ? "aluno a ajustar" : "alunos a ajustar"}
                            </Badge>
                            <span className="text-xs text-muted-foreground">
                              {teacher.classes.map((cls) => cls.displayName).join(", ")}
                            </span>
                          </div>

                          <Button variant="outline" size="sm" asChild className="h-8 text-xs">
                            <Link
                              href={`/hub/conselhos/${councilId}/monitoramento/relatorios?tipo=detalhado-professor&professor=${encodeURIComponent(teacher.teacherKey)}`}
                            >
                              <Printer className="h-3.5 w-3.5" />
                              Imprimir folha do professor
                            </Link>
                          </Button>
                        </header>

                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[880px] border-collapse text-sm">
                            <thead>
                              <tr className="border-b bg-muted/20 text-left text-xs font-medium text-muted-foreground">
                                <th className="w-[9%] py-2.5 pl-4 pr-3">Turma</th>
                                <th className="w-[17%] px-3 py-2.5">Disciplina</th>
                                <th className="w-[22%] px-3 py-2.5">Estudante</th>
                                <th className="w-[16%] px-3 py-2.5">Resultado geral</th>
                                <th className="w-[18%] px-3 py-2.5">Na disciplina</th>
                                <th className="w-[18%] py-2.5 pl-3 pr-4">Estado</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y">
                              {teacher.classes.flatMap((cls) =>
                                cls.subjects.flatMap((subject) =>
                                  subject.rows.map((row, rowIndex) => {
                                    const isSaving = savingKeys.has(
                                      `${row.classId}:${row.item.divergenceKey}`,
                                    );
                                    const meta = DIVERGENCE_STATUS_META[row.item.status];
                                    return (
                                      <tr
                                        key={`${row.classId}-${row.item.divergenceKey}`}
                                        className={cn(
                                          "align-top transition-colors hover:bg-muted/20",
                                          row.isCriticalApprovalMismatch && "bg-sky-50/40 dark:bg-sky-950/15",
                                        )}
                                      >
                                        <td className="py-3 pl-4 pr-3">
                                          {rowIndex === 0 ? (
                                            <span className="inline-flex items-center rounded-md bg-slate-900 px-2 py-0.5 text-xs font-bold text-white dark:bg-slate-100 dark:text-slate-950">
                                              {cls.displayName}
                                            </span>
                                          ) : null}
                                        </td>
                                        <td className="px-3 py-3">
                                          {rowIndex === 0 ? (
                                            <div>
                                              <p className="font-medium text-foreground" title={subject.subjectName}>
                                                {subject.shortName}
                                              </p>
                                              <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                                                {subject.studentCount}{" "}
                                                {subject.studentCount === 1 ? "aluno" : "alunos"}
                                              </p>
                                            </div>
                                          ) : null}
                                        </td>
                                        <td className="px-3 py-3">
                                          <p className="font-medium text-foreground">{row.studentName}</p>
                                          {row.isCriticalApprovalMismatch && (
                                            <span className="mt-1 inline-flex items-center rounded-md bg-sky-100 px-1.5 py-0.5 text-[11px] font-semibold text-sky-800 dark:bg-sky-950/70 dark:text-sky-200">
                                              Aprovado direto no conselho
                                            </span>
                                          )}
                                        </td>
                                        <td className="px-3 py-3">
                                          <Badge
                                            variant="secondary"
                                            className={cn(
                                              "font-medium",
                                              row.councilStatus
                                                ? closingStatusClass(row.councilStatus)
                                                : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
                                            )}
                                          >
                                            {row.councilStatus === "partial_progression"
                                              ? "Progressão parcial"
                                              : row.councilStatusLabel}
                                          </Badge>
                                          {(row.councilStatus === "partial_progression"
                                            || row.councilStatus === "failed_grade"
                                            || row.councilStatus === "failed_attendance")
                                            && row.councilFailedSubjects.length > 0 && (
                                              <p className="mt-1 text-xs leading-snug text-muted-foreground">
                                                <span className="font-medium text-foreground/80">Repr.:</span>{" "}
                                                {row.councilFailedSubjects.map((name) => shortSubjectName(name)).join(", ")}
                                              </p>
                                            )}
                                        </td>
                                        <td className="px-3 py-3">
                                          <Badge
                                            variant="outline"
                                            className={cn(
                                              "font-semibold",
                                              actionPillClass(row.item.recommendedAction),
                                            )}
                                          >
                                            {monitoringActionLabel(row.item.recommendedAction)}
                                          </Badge>
                                          {(row.item.ma !== null ||
                                            row.item.ef !== null ||
                                            row.item.mf !== null ||
                                            row.item.rawMf) && (
                                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                                              <span
                                                title="MA — Média Anual (média dos 4 bimestres)"
                                                className="cursor-help rounded bg-muted px-1.5 py-0.5"
                                              >
                                                MA {formatGradeValue(row.item.ma)}
                                              </span>
                                              <span
                                                title="EF — Exame Final (nota da recuperação final)"
                                                className="cursor-help rounded bg-muted px-1.5 py-0.5"
                                              >
                                                EF {formatGradeValue(row.item.ef, row.item.rawEf)}
                                              </span>
                                              <span
                                                title="MF — Média Final (média consolidada no SAGEAL)"
                                                className="cursor-help rounded bg-muted px-1.5 py-0.5 font-semibold text-foreground"
                                              >
                                                MF {formatGradeValue(row.item.mf, row.item.rawMf)}
                                              </span>
                                            </div>
                                          )}
                                        </td>
                                        <td className="py-3 pl-3 pr-4">
                                          <Select
                                            disabled={isSaving}
                                            value={row.item.status}
                                            onValueChange={(value) =>
                                              void updateStatus(
                                                row.classId,
                                                row.enrollmentId,
                                                row.item,
                                                value as MonitoringDivergenceStatus,
                                              )
                                            }
                                          >
                                            <SelectTrigger
                                              aria-label={`Estado da divergência de ${row.studentName} em ${row.item.subjectName}`}
                                              className={cn("h-8 w-full text-xs font-medium", meta.triggerClass)}
                                            >
                                              <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                              {(
                                                ["pending_entry", "corrected", "review_decision"] as const
                                              ).map((statusOption) => (
                                                <SelectItem key={statusOption} value={statusOption}>
                                                  <span className="flex items-center gap-2">
                                                    <span
                                                      className={cn(
                                                        "h-2 w-2 rounded-full",
                                                        DIVERGENCE_STATUS_META[statusOption].dotClass,
                                                      )}
                                                    />
                                                    {DIVERGENCE_STATUS_META[statusOption].label}
                                                  </span>
                                                </SelectItem>
                                              ))}
                                            </SelectContent>
                                          </Select>
                                        </td>
                                      </tr>
                                    );
                                  }),
                                ),
                              )}
                            </tbody>
                          </table>
                        </div>
                      </section>
                    ))}
                  </div>
                )
              ) : filteredGroups.length === 0 ? (
                <div className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">
                  Nenhuma divergência corresponde aos filtros selecionados.
                </div>
              ) : (
                <div className="space-y-5">
                  {filteredGroups.map((group) => (
                    <section
                      key={group.classId}
                      className="overflow-hidden rounded-2xl border bg-white shadow-sm dark:bg-card"
                    >
                      <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-slate-50/90 px-4 py-3.5 dark:bg-slate-900/60">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h2 className="inline-flex items-center rounded-lg bg-slate-900 px-2.5 py-1 text-base font-bold tracking-tight text-white dark:bg-slate-100 dark:text-slate-950">
                            {group.displayName}
                          </h2>
                          <span className="font-mono text-xs font-medium text-muted-foreground">{group.officialCode}</span>
                          <Badge
                            variant="outline"
                            className="border-rose-200 bg-rose-50 text-rose-800 tabular-nums dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
                          >
                            {group.students.length}{" "}
                            {group.students.length === 1 ? "estudante divergente" : "estudantes divergentes"}
                          </Badge>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {group.matchedStudents} de {group.totalStudents} iguais
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1.5 tabular-nums" title={group.originalFileName}>
                            <Clock3 className="h-3.5 w-3.5" />
                            Último mapa: <strong className="font-medium text-foreground">{formatDateTime(group.lastUploadedAt)}</strong>
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            asChild
                            className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                          >
                            <Link href={`/hub/conselhos/${councilId}/turmas/${group.classId}`}>
                              Abrir turma
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </Link>
                          </Button>
                        </div>
                      </header>

                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[880px] border-collapse text-sm">
                          <thead>
                            <tr className="border-b bg-muted/20 text-left text-xs font-medium text-muted-foreground">
                              <th className="w-[22%] py-2.5 pl-4 pr-3">Estudante</th>
                              <th className="w-[17%] px-3 py-2.5">Decisão do conselho</th>
                              <th className="w-[16%] px-3 py-2.5">Situação no sistema</th>
                              <th className="w-[27%] px-3 py-2.5">Componente da diferença</th>
                              <th className="w-[18%] py-2.5 pl-3 pr-4">Estado</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y">
                            {group.students.map((student) => (
                              <Fragment key={student.studentKey}>
                                {student.items.map((item, itemIndex) => {
                                  const isFirst = itemIndex === 0;
                                  const isSaving = savingKeys.has(`${group.classId}:${item.divergenceKey}`);
                                  const meta = DIVERGENCE_STATUS_META[item.status];

                                  return (
                                    <tr
                                      key={item.divergenceKey}
                                      className={cn(
                                        "align-top transition-colors hover:bg-muted/20",
                                        student.isCriticalApprovalMismatch && "bg-sky-50/40 dark:bg-sky-950/15",
                                        !isFirst && "border-t border-dashed border-border/60",
                                      )}
                                    >
                                      <td className="py-3 pl-4 pr-3">
                                        {isFirst ? (
                                          <div>
                                            <p className="font-medium text-foreground">{student.studentName}</p>
                                            {student.enrollmentNumber && (
                                              <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                                                Mat. {student.enrollmentNumber}
                                              </p>
                                            )}
                                            {student.isCriticalApprovalMismatch && (
                                              <span className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-sky-100 px-1.5 py-0.5 text-[11px] font-semibold text-sky-800 dark:bg-sky-950/70 dark:text-sky-200">
                                                Aprovado direto no conselho
                                              </span>
                                            )}
                                          </div>
                                        ) : (
                                          <span className="text-xs text-muted-foreground/70">↳ mesmo estudante</span>
                                        )}
                                      </td>

                                      <td className="px-3 py-3">
                                        {isFirst ? (
                                          <div>
                                            <Badge
                                              variant="secondary"
                                              className={cn(
                                                "font-medium",
                                                student.councilStatus
                                                  ? closingStatusClass(student.councilStatus)
                                                  : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
                                              )}
                                            >
                                              {student.councilStatusLabel}
                                            </Badge>
                                            {student.councilReasonLabel && (
                                              <p className="mt-1 text-xs text-muted-foreground">
                                                {student.councilReasonLabel}
                                              </p>
                                            )}
                                            {(student.councilStatus === "partial_progression"
                                              || student.councilStatus === "failed_grade"
                                              || student.councilStatus === "failed_attendance")
                                              && student.councilFailedSubjects.length > 0 && (
                                                <p className="mt-1 text-xs leading-snug text-muted-foreground">
                                                  <span className="font-medium text-foreground/80">Repr.:</span>{" "}
                                                  {student.councilFailedSubjects.map((name) => shortSubjectName(name)).join(", ")}
                                                </p>
                                              )}
                                          </div>
                                        ) : null}
                                      </td>

                                      <td className="px-3 py-3">
                                        {isFirst ? (
                                          <Badge
                                            variant="outline"
                                            className={cn("font-medium", systemStatusBadgeClass(student.systemStatus))}
                                          >
                                            {student.systemStatusLabel}
                                          </Badge>
                                        ) : null}
                                      </td>

                                      <td className="px-3 py-3">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <p className="font-medium text-foreground" title={item.subjectName}>
                                            {shortSubjectName(item.subjectName)}
                                          </p>
                                          {item.kind === "subject" && (
                                            <Badge
                                              variant="outline"
                                              className={cn(
                                                "px-1.5 py-0 text-[10px] font-semibold",
                                                actionPillClass(item.recommendedAction),
                                              )}
                                            >
                                              {monitoringActionLabel(item.recommendedAction)}
                                            </Badge>
                                          )}
                                        </div>
                                        {item.teacherName && (
                                          <p className="mt-0.5 text-xs text-muted-foreground">
                                            Prof. {item.teacherName}
                                          </p>
                                        )}
                                        <p className="mt-0.5 text-xs text-muted-foreground">
                                          <span className="font-medium text-foreground/80">Conselho:</span>{" "}
                                          {item.councilSubjectLabel}
                                        </p>
                                        <p className="mt-0.5 text-xs text-muted-foreground">
                                          <span className="font-medium text-foreground/80">SAGEAL:</span>{" "}
                                          {item.systemSubjectLabel}
                                        </p>
                                        {item.kind === "subject" && (item.ma !== null || item.ef !== null || item.mf !== null || item.rawMf) && (
                                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                                            <span
                                              title="MA — Média Anual (média dos 4 bimestres)"
                                              className="cursor-help rounded bg-muted px-1.5 py-0.5"
                                            >
                                              MA {formatGradeValue(item.ma)}
                                            </span>
                                            <span
                                              title="EF — Exame Final (nota da recuperação final)"
                                              className="cursor-help rounded bg-muted px-1.5 py-0.5"
                                            >
                                              EF {formatGradeValue(item.ef, item.rawEf)}
                                            </span>
                                            <span
                                              title="MF — Média Final (média consolidada no SAGEAL)"
                                              className="cursor-help rounded bg-muted px-1.5 py-0.5 font-semibold text-foreground"
                                            >
                                              MF {formatGradeValue(item.mf, item.rawMf)}
                                            </span>
                                          </div>
                                        )}
                                      </td>

                                      <td className="py-3 pl-3 pr-4">
                                        <Select
                                          disabled={isSaving}
                                          value={item.status}
                                          onValueChange={(value) =>
                                            void updateStatus(
                                              group.classId,
                                              student.enrollmentId,
                                              item,
                                              value as MonitoringDivergenceStatus,
                                            )
                                          }
                                        >
                                          <SelectTrigger
                                            aria-label={`Estado da divergência de ${student.studentName} em ${item.subjectName}`}
                                            className={cn("h-8 w-full text-xs font-medium", meta.triggerClass)}
                                          >
                                            <SelectValue />
                                          </SelectTrigger>
                                          <SelectContent>
                                            {(
                                              ["pending_entry", "corrected", "review_decision"] as const
                                            ).map((statusOption) => (
                                              <SelectItem key={statusOption} value={statusOption}>
                                                <span className="flex items-center gap-2">
                                                  <span
                                                    className={cn(
                                                      "h-2 w-2 rounded-full",
                                                      DIVERGENCE_STATUS_META[statusOption].dotClass,
                                                    )}
                                                  />
                                                  {DIVERGENCE_STATUS_META[statusOption].label}
                                                </span>
                                              </SelectItem>
                                            ))}
                                          </SelectContent>
                                        </Select>

                                        {item.staleCorrected && (
                                          <p className="mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                                            Ainda diverge após mapa mais recente
                                          </p>
                                        )}
                                        {item.statusUpdatedAt && !item.staleCorrected && (
                                          <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                                            {formatDateTime(item.statusUpdatedAt)}
                                          </p>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </Fragment>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </>
          )}
        </TabsContent>

        <TabsContent value="observations" className="mt-0 space-y-5">
          <div className="flex items-start gap-3 rounded-2xl border border-amber-200/80 bg-amber-50/60 px-4 py-3 text-sm text-amber-950 dark:border-amber-900/70 dark:bg-amber-950/25 dark:text-amber-100">
            <Eye className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
            <div className="space-y-0.5">
              <p className="font-medium">
                Casos de observação para a coordenação (não entram nos relatórios de professores)
              </p>
              <p className="text-xs text-amber-900/85 dark:text-amber-200/80">
                Estudantes que já estão retidos (Reprovados) no Conselho Final e no SAGEAL, mas com disciplina marcada como Aprovado no conselho e reprovada no sistema. Aprovar essa disciplina não altera o resultado anual, por isso ela não gera cobrança automática ao professor.
              </p>
            </div>
          </div>

          {summary.uploadedClassesCount === 0 ? (
            <div className="rounded-2xl border border-dashed bg-white/80 p-10 text-center text-sm text-muted-foreground dark:bg-card/80">
              Envie os mapas do SAGEAL para visualizar eventuais casos de observação.
            </div>
          ) : data.observationsByClass.length === 0 ? (
            <div className="rounded-2xl border border-dashed bg-white/80 p-10 text-center dark:bg-card/80">
              <CheckCircle2 className="mx-auto mb-3 h-8 w-8 text-emerald-600/80 dark:text-emerald-400" />
              <h2 className="text-base font-semibold">Nenhum caso em observação</h2>
              <p className="mx-auto mt-1 max-w-lg text-sm text-muted-foreground">
                Não há estudantes retidos com disciplinas aprovadas no conselho e divergentes no SAGEAL nas turmas enviadas.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border bg-white p-3 shadow-sm dark:bg-card">
                <div className="relative min-w-[220px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={observationSearch}
                    onChange={(event) => setObservationSearch(event.target.value)}
                    placeholder="Buscar estudante, turma, professor ou disciplina..."
                    className="h-9 pl-9"
                  />
                </div>

                <Select value={observationClassFilter} onValueChange={setObservationClassFilter}>
                  <SelectTrigger className="h-9 w-[190px]" aria-label="Filtrar observações por turma">
                    <SelectValue placeholder="Todas as turmas" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todas as turmas</SelectItem>
                    {data.observationsByClass.map((group) => (
                      <SelectItem key={group.classId} value={group.classId}>
                        {group.displayName} ({group.students.length})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {(observationSearch || observationClassFilter !== "all") && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setObservationSearch("");
                      setObservationClassFilter("all");
                    }}
                  >
                    Limpar
                  </Button>
                )}
              </div>

              {filteredObservationGroups.length === 0 ? (
                <div className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">
                  Nenhum caso de observação corresponde aos filtros selecionados.
                </div>
              ) : (
                <div className="space-y-5">
                  {filteredObservationGroups.map((group) => (
                    <section
                      key={group.classId}
                      className="overflow-hidden rounded-2xl border bg-white shadow-sm dark:bg-card"
                    >
                      <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-slate-50/90 px-4 py-3.5 dark:bg-slate-900/60">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h2 className="inline-flex items-center rounded-lg bg-slate-900 px-2.5 py-1 text-base font-bold tracking-tight text-white dark:bg-slate-100 dark:text-slate-950">
                            {group.displayName}
                          </h2>
                          <span className="font-mono text-xs font-medium text-muted-foreground">{group.officialCode}</span>
                          <Badge
                            variant="outline"
                            className="border-amber-200 bg-amber-50 text-amber-900 tabular-nums dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
                          >
                            {group.students.length}{" "}
                            {group.students.length === 1 ? "estudante em observação" : "estudantes em observação"}
                          </Badge>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1.5 tabular-nums" title={group.originalFileName}>
                            <Clock3 className="h-3.5 w-3.5" />
                            Último mapa: <strong className="font-medium text-foreground">{formatDateTime(group.lastUploadedAt)}</strong>
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            asChild
                            className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                          >
                            <Link href={`/hub/conselhos/${councilId}/turmas/${group.classId}`}>
                              Abrir turma
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </Link>
                          </Button>
                        </div>
                      </header>

                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[880px] border-collapse text-sm">
                          <thead>
                            <tr className="border-b bg-muted/20 text-left text-xs font-medium text-muted-foreground">
                              <th className="w-[23%] py-2.5 pl-4 pr-3">Estudante</th>
                              <th className="w-[25%] px-3 py-2.5">Resultado geral</th>
                              <th className="w-[32%] px-3 py-2.5">Disciplina em observação</th>
                              <th className="w-[20%] py-2.5 pl-3 pr-4">Estado</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y">
                            {group.students.map((student) => (
                              <Fragment key={student.studentKey}>
                                {student.items.map((item, itemIndex) => {
                                  const isFirst = itemIndex === 0;
                                  const isSaving = savingKeys.has(`${group.classId}:${item.divergenceKey}`);
                                  const meta = DIVERGENCE_STATUS_META[item.status];

                                  return (
                                    <tr
                                      key={item.divergenceKey}
                                      className={cn(
                                        "align-top transition-colors hover:bg-muted/20",
                                        !isFirst && "border-t border-dashed border-border/60",
                                      )}
                                    >
                                      <td className="py-3 pl-4 pr-3">
                                        {isFirst ? (
                                          <div>
                                            <p className="font-medium text-foreground">{student.studentName}</p>
                                            {student.enrollmentNumber && (
                                              <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                                                Mat. {student.enrollmentNumber}
                                              </p>
                                            )}
                                          </div>
                                        ) : (
                                          <span className="text-xs text-muted-foreground/70">↳ mesmo estudante</span>
                                        )}
                                      </td>

                                      <td className="px-3 py-3">
                                        {isFirst ? (
                                          <div className="space-y-1">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                              <Badge
                                                variant="secondary"
                                                className={cn(
                                                  "font-medium",
                                                  student.councilStatus
                                                    ? closingStatusClass(student.councilStatus)
                                                    : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
                                                )}
                                              >
                                                {student.councilStatusLabel}
                                              </Badge>
                                              <Badge
                                                variant="outline"
                                                className={cn("font-medium", systemStatusBadgeClass(student.systemStatus))}
                                              >
                                                SAGEAL: {student.systemStatusLabel}
                                              </Badge>
                                            </div>
                                            {student.councilFailedSubjects.length > 0 && (
                                              <p className="text-xs leading-snug text-muted-foreground">
                                                <span className="font-medium text-foreground/80">Repr.:</span>{" "}
                                                {student.councilFailedSubjects.map((name) => shortSubjectName(name)).join(", ")}
                                              </p>
                                            )}
                                          </div>
                                        ) : null}
                                      </td>

                                      <td className="px-3 py-3">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <p className="font-medium text-foreground" title={item.subjectName}>
                                            {shortSubjectName(item.subjectName)}
                                          </p>
                                          <Badge
                                            variant="outline"
                                            className="border-amber-200 bg-amber-50 px-1.5 py-0 text-[10px] font-semibold text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
                                          >
                                            Observação
                                          </Badge>
                                        </div>
                                        {item.teacherName && (
                                          <p className="mt-0.5 text-xs text-muted-foreground">
                                            Prof. {item.teacherName}
                                          </p>
                                        )}
                                        <p className="mt-0.5 text-xs text-muted-foreground">
                                          <span className="font-medium text-foreground/80">Conselho:</span>{" "}
                                          {item.councilSubjectLabel}
                                        </p>
                                        <p className="mt-0.5 text-xs text-muted-foreground">
                                          <span className="font-medium text-foreground/80">SAGEAL:</span>{" "}
                                          {item.systemSubjectLabel}
                                        </p>
                                        {(item.ma !== null || item.ef !== null || item.mf !== null || item.rawMf) && (
                                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                                            <span
                                              title="MA — Média Anual (média dos 4 bimestres)"
                                              className="cursor-help rounded bg-muted px-1.5 py-0.5"
                                            >
                                              MA {formatGradeValue(item.ma)}
                                            </span>
                                            <span
                                              title="EF — Exame Final (nota da recuperação final)"
                                              className="cursor-help rounded bg-muted px-1.5 py-0.5"
                                            >
                                              EF {formatGradeValue(item.ef, item.rawEf)}
                                            </span>
                                            <span
                                              title="MF — Média Final (média consolidada no SAGEAL)"
                                              className="cursor-help rounded bg-muted px-1.5 py-0.5 font-semibold text-foreground"
                                            >
                                              MF {formatGradeValue(item.mf, item.rawMf)}
                                            </span>
                                          </div>
                                        )}
                                      </td>

                                      <td className="py-3 pl-3 pr-4">
                                        <Select
                                          disabled={isSaving}
                                          value={item.status}
                                          onValueChange={(value) =>
                                            void updateStatus(
                                              group.classId,
                                              student.enrollmentId,
                                              item,
                                              value as MonitoringDivergenceStatus,
                                            )
                                          }
                                        >
                                          <SelectTrigger
                                            aria-label={`Estado da observação de ${student.studentName} em ${item.subjectName}`}
                                            className={cn("h-8 w-full text-xs font-medium", meta.triggerClass)}
                                          >
                                            <SelectValue />
                                          </SelectTrigger>
                                          <SelectContent>
                                            {(
                                              ["pending_entry", "corrected", "review_decision"] as const
                                            ).map((statusOption) => (
                                              <SelectItem key={statusOption} value={statusOption}>
                                                <span className="flex items-center gap-2">
                                                  <span
                                                    className={cn(
                                                      "h-2 w-2 rounded-full",
                                                      DIVERGENCE_STATUS_META[statusOption].dotClass,
                                                    )}
                                                  />
                                                  {DIVERGENCE_STATUS_META[statusOption].label}
                                                </span>
                                              </SelectItem>
                                            ))}
                                          </SelectContent>
                                        </Select>

                                        {item.statusUpdatedAt && (
                                          <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                                            {formatDateTime(item.statusUpdatedAt)}
                                          </p>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </Fragment>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </>
          )}
        </TabsContent>

        <TabsContent value="classes" className="mt-0 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ["all", `Todas (${summary.totalClasses})`],
                ["pending", `Sem mapa (${summary.pendingClassesCount})`],
                [
                  "divergent",
                  `Com divergência (${data.classes.filter((item) => item.hasMap && item.divergentStudents > 0).length})`,
                ],
                [
                  "matched",
                  `Iguais (${data.classes.filter((item) => item.hasMap && item.divergentStudents === 0).length})`,
                ],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                type="button"
                size="sm"
                variant={classTabFilter === key ? "default" : "outline"}
                onClick={() => setClassTabFilter(key)}
              >
                {label}
              </Button>
            ))}
          </div>

          <section className="overflow-hidden rounded-2xl border bg-white shadow-sm dark:bg-card">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-sm">
                <thead>
                  <tr className="border-b bg-muted/30 text-left text-xs font-medium text-muted-foreground">
                    <th className="py-2.5 pl-4 pr-3">Turma</th>
                    <th className="px-3 py-2.5">Situação da conferência</th>
                    <th className="px-3 py-2.5">Último mapa enviado</th>
                    <th className="py-2.5 pl-3 pr-4 text-right">Histórico</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filteredClasses.map((item) => {
                    const expanded = expandedHistoryClassIds.has(item.classId);
                    return (
                      <Fragment key={item.classId}>
                        <tr className="transition-colors hover:bg-muted/20">
                          <td className="py-3 pl-4 pr-3">
                            <div className="flex items-center gap-2">
                              <span className="inline-flex items-center rounded-md bg-slate-900 px-2 py-0.5 text-sm font-bold tracking-tight text-white dark:bg-slate-100 dark:text-slate-950">
                                {item.displayName}
                              </span>
                              <span className="font-mono text-xs text-muted-foreground">{item.officialCode}</span>
                            </div>
                            <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                              {item.councilStudentCount} estudantes no Conselho Final
                            </p>
                          </td>

                          <td className="px-3 py-3">
                            {!item.hasMap ? (
                              <Badge variant="outline" className="text-muted-foreground">
                                Mapa ainda não enviado
                              </Badge>
                            ) : item.divergentStudents === 0 ? (
                              <div className="flex items-center gap-2">
                                <Badge
                                  variant="outline"
                                  className="border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
                                >
                                  Conferido e igual
                                </Badge>
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  {item.matchedStudents}/{item.councilStudentCount}
                                  {item.observationStudents > 0
                                    ? ` · ${item.observationStudents} em observação`
                                    : ""}
                                </span>
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge
                                  variant="outline"
                                  className="border-rose-200 bg-rose-50 text-rose-800 tabular-nums dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
                                >
                                  {item.divergentStudents}{" "}
                                  {item.divergentStudents === 1 ? "divergente" : "divergentes"}
                                </Badge>
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  {item.matchedStudents} iguais · {item.divergenceItemsCount} diferença(s)
                                  {item.observationStudents > 0
                                    ? ` · ${item.observationStudents} em observação`
                                    : ""}
                                </span>
                              </div>
                            )}
                          </td>

                          <td className="px-3 py-3">
                            {item.lastUpload ? (
                              <div className="text-xs">
                                <p className="font-medium text-foreground tabular-nums">
                                  {formatDateTime(item.lastUpload.uploadedAt)}
                                  {item.lastUpload.uploadedByName ? ` · ${item.lastUpload.uploadedByName}` : ""}
                                </p>
                                <p className="mt-0.5 max-w-xs truncate text-muted-foreground" title={item.lastUpload.originalFileName}>
                                  v{item.lastUpload.uploadCount} · {item.lastUpload.originalFileName} ({item.lastUpload.mapStudentCount} alunos)
                                </p>
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </td>

                          <td className="py-3 pl-3 pr-4 text-right">
                            {item.history.length > 0 ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => toggleClassHistory(item.classId)}
                                className="h-8 text-xs"
                              >
                                {expanded ? (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5" />
                                )}
                                {item.history.length} {item.history.length === 1 ? "envio" : "envios"}
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={uploading}
                                onClick={() => fileInputRef.current?.click()}
                                className="h-8 text-xs text-primary"
                              >
                                Enviar mapa
                              </Button>
                            )}
                          </td>
                        </tr>

                        {expanded && item.history.length > 0 && (
                          <tr className="bg-muted/25">
                            <td colSpan={4} className="px-4 py-3">
                              <p className="mb-2 text-xs font-semibold text-muted-foreground">
                                Histórico de envios — {item.displayName}
                              </p>
                              <ol className="space-y-1.5 text-xs">
                                {item.history.map((entry, index) => (
                                  <li
                                    key={entry.id}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2"
                                  >
                                    <div className="flex flex-wrap items-center gap-2">
                                      <Badge variant={index === 0 ? "default" : "secondary"} className="px-1.5 py-0 text-[11px] tabular-nums">
                                        v{entry.version}
                                      </Badge>
                                      <span className="font-medium tabular-nums">
                                        {formatDateTime(entry.uploadedAt)}
                                      </span>
                                      {entry.uploadedByName && (
                                        <span className="text-muted-foreground">· {entry.uploadedByName}</span>
                                      )}
                                      <span className="text-muted-foreground">· {entry.originalFileName}</span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2 text-muted-foreground tabular-nums">
                                      <span>{entry.studentCount} alunos</span>
                                      <span>·</span>
                                      <span className="text-emerald-700 dark:text-emerald-400">
                                        {entry.matchedStudentCount} iguais
                                      </span>
                                      <span>·</span>
                                      <span className={entry.divergentStudentCount > 0 ? "font-medium text-rose-700 dark:text-rose-300" : ""}>
                                        {entry.divergentStudentCount} divergentes
                                      </span>
                                      {entry.resolvedDivergenceCount > 0 && (
                                        <>
                                          <span>·</span>
                                          <span className="font-medium text-emerald-700 dark:text-emerald-400">
                                            {entry.resolvedDivergenceCount} resolvida(s)
                                          </span>
                                        </>
                                      )}
                                    </div>
                                  </li>
                                ))}
                              </ol>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                  {filteredClasses.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                        Nenhuma turma neste filtro.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </TabsContent>
      </Tabs>
    </main>
  );
}
