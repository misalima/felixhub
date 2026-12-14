"use client";

import { useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { AlertCircle, ArrowLeft, ArrowUpRight, BarChart3, BookOpenCheck, CalendarDays, CheckCircle2, ChevronDown, ChevronRight, CircleAlert, ClipboardCheck, ClipboardList, Clock3, Download, GraduationCap, HelpCircle, Loader2, Megaphone, Printer, RefreshCw, RotateCcw, Search, ShieldAlert, Trash2, TrendingDown, Upload, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { FinalStatusBadge, FlowTargetBar, ItineraryToggleControl } from "@/components/class-council/FinalCouncilWidgets";
import { CouncilOverviewSkeleton } from "@/components/class-council/LoadingSkeletons";
import { classCouncilQueryKeys, useClassCouncil } from "@/hooks/useClassCouncils";
import { councilFetch } from "@/lib/class-council/client";
import { classStatusBadgeClass, classStatusLabel, subjectAbbreviation } from "@/lib/class-council/presentation";
import { STUDENT_OCCURRENCE_LABELS } from "@/lib/students/occurrences";
import { STUDENT_SITUATION_LABELS } from "@/lib/students/situations";
import type { AttendanceSituation, FinalCouncilSummary, FinalStudentEvaluation, StudentAlerts } from "@/types/class-council";
import type { StudentOccurrenceSummary } from "@/types/student-occurrence";

type StudentDetail = {
  studentId: string;
  enrollmentId: string;
  name: string;
  enrollmentNumber: string;
  classId: string;
  className: string;
  gradeLevel?: 1 | 2 | 3 | null;
  attendanceRate: number | null;
  attendanceSituation: AttendanceSituation;
  nextYearNotes?: string | null;
  finalEvaluation?: FinalStudentEvaluation | null;
  alerts: StudentAlerts;
  occurrences: StudentOccurrenceSummary;
};

type InterventionDetail = {
  id: string;
  status: string;
  description: string;
  responsible_name: string | null;
  due_date: string | null;
  target_type: string;
  className: string;
  studentName: string | null;
  studentProblems: string[];
};

type Overview = {
  council: {
    id: string;
    school_year: number;
    term: number;
    meeting_date: string;
    status: string;
    current_import_id: string | null;
    consider_formative_itineraries?: boolean;
    flow_target_rate?: number | null;
  };
  classes: Array<{
    id: string;
    official_code: string;
    display_name: string;
    grade_level?: 1 | 2 | 3 | null;
    status: string;
    studentCount?: number;
    atRiskCount?: number;
    finalSummary?: FinalCouncilSummary | null;
    class_strengths: string | null;
    general_difficulties: string | null;
    behavior_and_coexistence: string | null;
    learning_aspects: string | null;
    collective_strategies: string | null;
    final_summary?: string | null;
    next_year_observations?: string | null;
    participants: Array<{ name: string; role_or_subject: string | null }>;
  }>;
  imports: Array<{ id: string; version: number; status: string; original_file_name: string; file_size_bytes: number; created_at: string; confirmed_at: string | null }>;
  metrics: { students: number; monitoring: number; atRisk: number; retentionRisk: number; completionRisk: number; lowAttendance: number; worsened: number; pendingInterventions: number };
  finalSummary?: FinalCouncilSummary | null;
  studentDetails: StudentDetail[];
  interventionDetails: InterventionDetail[];
  subjectRanking: Array<{ name: string; low: number; numeric: number; percentage: number }>;
};

type MetricKey =
  | "students"
  | "monitoring"
  | "atRisk"
  | "lowAttendance"
  | "worsened"
  | "pendingInterventions"
  | "finalApproved"
  | "finalPartial"
  | "finalFailed"
  | "finalNoResult"
  | "finalExam"
  | "finalDeliberation";

const statusLabels: Record<string, string> = { draft: "Rascunho", preparation: "Preparação", in_progress: "Em andamento", completed: "Concluído", reopened: "Reaberto" };
const interventionStatusLabels: Record<string, string> = { pending: "Pendente", in_progress: "Em andamento" };
const importStatusLabels: Record<string, string> = { uploaded: "Enviada", validating: "Validando", validated: "Prévia pronta", importing: "Confirmando", confirmed: "Confirmada", failed: "Falhou" };

function formatAttendance(rate: number | null): string {
  return rate === null ? "não informada" : `${rate.toLocaleString("pt-BR")}%`;
}

function normalizeSearch(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").trim();
}

function StudentSituationNote({ situation }: { situation: AttendanceSituation }) {
  if (situation === "regular") return null;
  const tone = situation === "dropout" ? "text-rose-700 dark:text-rose-300" : situation === "transferred" ? "text-sky-700 dark:text-sky-300" : "text-amber-700 dark:text-amber-300";
  return <p className={`mt-1 text-sm font-semibold ${tone}`}>{STUDENT_SITUATION_LABELS[situation]}{situation === "transferred" ? " · fora do fluxo" : ""}</p>;
}

const metricStyles: Record<MetricKey, { card: string; icon: string }> = {
  students: { card: "border-blue-200/70 bg-blue-50/60 hover:bg-blue-50 dark:border-blue-900 dark:bg-blue-950/20", icon: "text-blue-600 dark:text-blue-400" },
  monitoring: { card: "border-amber-200/80 bg-amber-50/70 hover:bg-amber-100/70 dark:border-amber-900 dark:bg-amber-950/25", icon: "text-amber-600 dark:text-amber-400" },
  atRisk: { card: "border-rose-200/80 bg-rose-50/70 hover:bg-rose-100/70 dark:border-rose-900 dark:bg-rose-950/25", icon: "text-rose-600 dark:text-rose-400" },
  lowAttendance: { card: "border-blue-200/70 bg-blue-50/60 hover:bg-blue-50 dark:border-blue-900 dark:bg-blue-950/20", icon: "text-blue-600 dark:text-blue-400" },
  worsened: { card: "border-blue-200/70 bg-blue-50/60 hover:bg-blue-50 dark:border-blue-900 dark:bg-blue-950/20", icon: "text-blue-600 dark:text-blue-400" },
  pendingInterventions: { card: "border-blue-200/70 bg-blue-50/60 hover:bg-blue-50 dark:border-blue-900 dark:bg-blue-950/20", icon: "text-blue-600 dark:text-blue-400" },
  finalApproved: { card: "border-emerald-200/80 bg-emerald-50/70 hover:bg-emerald-100/60 dark:border-emerald-900 dark:bg-emerald-950/25", icon: "text-emerald-600 dark:text-emerald-400" },
  finalPartial: { card: "border-amber-200/80 bg-amber-50/70 hover:bg-amber-100/60 dark:border-amber-900 dark:bg-amber-950/25", icon: "text-amber-600 dark:text-amber-400" },
  finalFailed: { card: "border-rose-200/80 bg-rose-50/70 hover:bg-rose-100/60 dark:border-rose-900 dark:bg-rose-950/25", icon: "text-rose-600 dark:text-rose-400" },
  finalNoResult: { card: "border-slate-200/90 bg-slate-50/80 hover:bg-slate-100/80 dark:border-slate-800 dark:bg-slate-900/40", icon: "text-slate-600 dark:text-slate-400" },
  finalExam: { card: "border-orange-200/80 bg-orange-50/70 hover:bg-orange-100/60 dark:border-orange-900 dark:bg-orange-950/25", icon: "text-orange-600 dark:text-orange-400" },
  finalDeliberation: { card: "border-violet-200/80 bg-violet-50/70 hover:bg-violet-100/60 dark:border-violet-900 dark:bg-violet-950/25", icon: "text-violet-600 dark:text-violet-400" },
};

export default function CouncilDashboardPage() {
  const { councilId } = useParams<{ councilId: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data, error: queryError, isPending } = useClassCouncil<Overview>(councilId);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [reopeningClasses, setReopeningClasses] = useState(false);
  const [completingClasses, setCompletingClasses] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deletingImportId, setDeletingImportId] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [activeMetric, setActiveMetric] = useState<MetricKey | null>(null);
  const [failedCertaintyFilter, setFailedCertaintyFilter] = useState<"all" | "defined" | "undefined">("all");
  const [pendingSubjectFilter, setPendingSubjectFilter] = useState<string | null>(null);
  const [detailSearch, setDetailSearch] = useState("");
  const [studentSearch, setStudentSearch] = useState("");

  async function updateSettings(payload: { considerFormativeItineraries?: boolean; flowTargetRate?: number | null }) {
    setSavingSettings(true);
    setError("");
    try {
      await councilFetch(`/api/class-councils/${councilId}`, { method: "PATCH", body: JSON.stringify(payload) });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: classCouncilQueryKeys.council(councilId) }),
        queryClient.invalidateQueries({ queryKey: ["pedagogical-dashboard"] }),
      ]);
      toast.success("Configuração do conselho final atualizada.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Falha ao atualizar a configuração.";
      setError(message);
      toast.error(message);
    } finally {
      setSavingSettings(false);
    }
  }

  async function complete() {
    setBusy(true);
    setError("");
    try {
      await councilFetch(`/api/class-councils/${councilId}/complete`, { method: "POST", body: "{}" });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: classCouncilQueryKeys.council(councilId) }),
        queryClient.invalidateQueries({ queryKey: classCouncilQueryKeys.list() }),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao concluir.");
    } finally {
      setBusy(false);
    }
  }

  async function archive() {
    setDeleting(true);
    setError("");
    try {
      await councilFetch(`/api/class-councils/${councilId}`, { method: "DELETE" });
      queryClient.removeQueries({ queryKey: classCouncilQueryKeys.council(councilId) });
      queryClient.setQueryData<Array<{ id: string }>>(classCouncilQueryKeys.list(), (items) => items?.filter((item) => item.id !== councilId));
      await queryClient.invalidateQueries({ queryKey: classCouncilQueryKeys.list(), refetchType: "none" });
      router.replace("/hub/conselhos");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao excluir o conselho.");
      setDeleting(false);
    }
  }

  async function reopen() {
    setReopening(true);
    setError("");
    try {
      await councilFetch(`/api/class-councils/${councilId}/reopen`, { method: "POST", body: "{}" });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: classCouncilQueryKeys.council(councilId) }),
        queryClient.invalidateQueries({ queryKey: classCouncilQueryKeys.list() }),
      ]);
      toast.success("Conselho reaberto para ajustes e novas importações.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao reabrir o conselho.");
    } finally {
      setReopening(false);
    }
  }

  async function reopenAllClasses() {
    if (reopeningClasses) return;
    setReopeningClasses(true);
    setError("");
    try {
      const result = await councilFetch<{ reopenedCount: number; classIds: string[] }>(
        `/api/class-councils/${councilId}/classes/reopen-all`,
        { method: "POST", body: "{}" },
      );
      const reopenedSet = new Set(result.classIds);
      queryClient.setQueryData<Overview>(classCouncilQueryKeys.overview(councilId), (current) => current ? {
        ...current,
        classes: current.classes.map((item) => reopenedSet.has(item.id) || item.status === "completed"
          ? { ...item, status: "in_progress" }
          : item),
      } : current);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: classCouncilQueryKeys.council(councilId) }),
        queryClient.invalidateQueries({ queryKey: classCouncilQueryKeys.list() }),
      ]);
      if (result.reopenedCount > 0) {
        toast.success(
          result.reopenedCount === 1
            ? "1 turma reaberta para edição."
            : `${result.reopenedCount} turmas reabertas para edição.`,
        );
      } else {
        toast.info("Nenhuma turma concluída para reabrir.");
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Falha ao reabrir as turmas.";
      setError(message);
      toast.error(message);
    } finally {
      setReopeningClasses(false);
    }
  }

  async function completeInProgressClasses() {
    if (completingClasses) return;
    setCompletingClasses(true);
    setError("");
    try {
      const result = await councilFetch<{
        completedCount: number;
        classIds: string[];
        skippedWithoutParticipants: Array<{ id: string; displayName: string }>;
      }>(`/api/class-councils/${councilId}/classes/complete-in-progress`, { method: "POST", body: "{}" });
      const completedSet = new Set(result.classIds);
      queryClient.setQueryData<Overview>(classCouncilQueryKeys.overview(councilId), (current) => current ? {
        ...current,
        classes: current.classes.map((item) => completedSet.has(item.id)
          ? { ...item, status: "completed" }
          : item),
      } : current);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: classCouncilQueryKeys.council(councilId) }),
        queryClient.invalidateQueries({ queryKey: classCouncilQueryKeys.list() }),
      ]);
      if (result.skippedWithoutParticipants.length > 0) {
        const skippedNames = result.skippedWithoutParticipants.map((item) => item.displayName).join(", ");
        toast.warning(
          `${result.completedCount} ${result.completedCount === 1 ? "turma concluída" : "turmas concluídas"}. Sem participantes registrados (mantidas em andamento): ${skippedNames}.`,
        );
      } else if (result.completedCount > 0) {
        toast.success(
          result.completedCount === 1
            ? "1 turma concluída com sucesso."
            : `${result.completedCount} turmas concluídas com sucesso.`,
        );
      } else {
        toast.info("Nenhuma turma em andamento para concluir.");
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Falha ao concluir as turmas em andamento.";
      setError(message);
      toast.error(message);
    } finally {
      setCompletingClasses(false);
    }
  }

  async function deleteImport(importId: string) {
    setDeletingImportId(importId);
    setError("");
    try {
      await councilFetch(`/api/class-councils/${councilId}/imports/${importId}`, { method: "DELETE" });
      queryClient.setQueryData<Overview>(classCouncilQueryKeys.council(councilId), (current) => current ? {
        ...current,
        imports: current.imports.filter((item) => item.id !== importId),
      } : current);
      await queryClient.invalidateQueries({ queryKey: classCouncilQueryKeys.council(councilId) });
      toast.success("Versão do relatório excluída.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Falha ao excluir a versão do relatório.";
      setError(message);
      toast.error(message);
    } finally {
      setDeletingImportId(null);
    }
  }

  const pendingNoResultSubjects = useMemo(() => {
    if (!data || activeMetric !== "finalNoResult") return [];
    const counts = new Map<string, number>();
    for (const student of data.studentDetails) {
      if (student.finalEvaluation?.status !== "no_result") continue;
      for (const subject of student.finalEvaluation.noResultSubjects) {
        counts.set(subject.subjectName, (counts.get(subject.subjectName) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "pt-BR"));
  }, [activeMetric, data]);

  const normalizedSearch = detailSearch.trim().toLocaleLowerCase("pt-BR");
  const detailedStudents = useMemo(() => {
    if (!data || activeMetric === "pendingInterventions") return [];
    const selected = data.studentDetails.filter((student) => {
      if (activeMetric === "atRisk") return student.alerts.atRisk;
      if (activeMetric === "monitoring") return student.alerts.academicStatus === "monitoring";
      if (activeMetric === "lowAttendance") return student.alerts.lowAttendance;
      if (activeMetric === "worsened") return student.alerts.evolution === "worsened";
      if (activeMetric === "finalApproved") return student.finalEvaluation?.status === "approved";
      if (activeMetric === "finalPartial") return student.finalEvaluation?.status === "partial_progression";
      if (activeMetric === "finalFailed") {
        if (!student.finalEvaluation?.countsAsFailed) return false;
        if (failedCertaintyFilter === "defined") return student.finalEvaluation.certainty === "defined";
        if (failedCertaintyFilter === "undefined") return student.finalEvaluation.certainty === "undefined";
        return true;
      }
      if (activeMetric === "finalNoResult") {
        if (student.finalEvaluation?.status !== "no_result") return false;
        if (pendingSubjectFilter) {
          return student.finalEvaluation.noResultSubjects.some((subject) => subject.subjectName === pendingSubjectFilter);
        }
        return true;
      }
      if (activeMetric === "finalExam") return Boolean(student.finalEvaluation && student.finalEvaluation.status !== "transferred" && student.finalEvaluation.status !== "dropout" && student.finalEvaluation.status !== "failed_attendance" && student.finalEvaluation.finalExamSubjects.length > 0);
      if (activeMetric === "finalDeliberation") return Boolean(student.finalEvaluation?.needsDeliberation);
      return true;
    });
    const filtered = normalizedSearch ? selected.filter((student) => `${student.name} ${student.enrollmentNumber} ${student.className}`.toLocaleLowerCase("pt-BR").includes(normalizedSearch)) : selected;
    return [...filtered].sort((a, b) => {
      if (activeMetric === "finalFailed") {
        const defDiff = Number(b.finalEvaluation?.certainty === "defined") - Number(a.finalEvaluation?.certainty === "defined");
        if (defDiff !== 0) return defDiff;
      }
      if (activeMetric === "atRisk") {
        const riskTypesA = Number(a.alerts.academicAlert) + Number(a.alerts.lowAttendance);
        const riskTypesB = Number(b.alerts.academicAlert) + Number(b.alerts.lowAttendance);
        if (riskTypesA !== riskTypesB) return riskTypesB - riskTypesA;
        if (a.alerts.currentLowGradeCount !== b.alerts.currentLowGradeCount) return b.alerts.currentLowGradeCount - a.alerts.currentLowGradeCount;
      }
      if (activeMetric === "lowAttendance" && a.attendanceRate !== b.attendanceRate) return (a.attendanceRate ?? 101) - (b.attendanceRate ?? 101);
      if (activeMetric === "worsened") {
        const increaseA = a.alerts.currentLowGradeCount - (a.alerts.previousLowGradeCount ?? 0);
        const increaseB = b.alerts.currentLowGradeCount - (b.alerts.previousLowGradeCount ?? 0);
        if (increaseA !== increaseB) return increaseB - increaseA;
      }
      return a.name.localeCompare(b.name, "pt-BR");
    });
  }, [activeMetric, data, failedCertaintyFilter, normalizedSearch, pendingSubjectFilter]);

  const detailedInterventions = useMemo(() => {
    if (!data || activeMetric !== "pendingInterventions") return [];
    if (!normalizedSearch) return data.interventionDetails;
    return data.interventionDetails.filter((item) => `${item.description} ${item.studentName ?? ""} ${item.className} ${item.responsible_name ?? ""}`.toLocaleLowerCase("pt-BR").includes(normalizedSearch));
  }, [activeMetric, data, normalizedSearch]);

  const searchedStudents = useMemo(() => {
    const normalized = normalizeSearch(studentSearch);
    if (!data || !normalized) return [];
    return data.studentDetails
      .filter((student) => normalizeSearch(`${student.name} ${student.enrollmentNumber} ${student.className}`).includes(normalized))
      .slice(0, 8);
  }, [data, studentSearch]);

  if (isPending) return <CouncilOverviewSkeleton />;
  if (!data) return <main className="mx-auto max-w-5xl p-8"><p className="text-destructive">{queryError instanceof Error ? queryError.message : "Falha ao carregar o conselho."}</p></main>;

  const { council } = data;
  const isFinalTerm = council.term === 4;
  const finalSummary = data.finalSummary ?? null;
  const latestImportId = data.imports.length > 0
    ? data.imports.reduce((latest, item) => item.version > latest.version ? item : latest).id
    : null;
  const completed = data.classes.filter((item) => item.status === "completed").length;
  const inProgress = data.classes.filter((item) => item.status === "in_progress").length;
  const openMetricModal = (key: MetricKey) => {
    setActiveMetric(key);
    setFailedCertaintyFilter("all");
    setPendingSubjectFilter(null);
    setDetailSearch("");
  };

  const finalOutcomeCards: Array<{ key: MetricKey; label: string; value: number; icon: typeof Users; description: string }> = isFinalTerm && finalSummary
    ? [
        { key: "finalApproved", label: "Aprovados", value: finalSummary.approved, icon: CheckCircle2, description: `${finalSummary.approvedDirect} diretos · ${finalSummary.approvedWithAdjustment} com ajuste de nota` },
        { key: "finalPartial", label: "Progressão Parcial", value: finalSummary.partialProgression, icon: CircleAlert, description: "1ª e 2ª séries com 1 a 4 disciplinas pendentes" },
        { key: "finalFailed", label: "Reprovados", value: finalSummary.totalFailed, icon: ShieldAlert, description: `${finalSummary.failedDefined} definidos · ${finalSummary.failedUndefined} indefinidos (na final) · ${finalSummary.failedAttendance} frequência · ${finalSummary.dropout} desistentes` },
        ...(finalSummary.noResult > 0
          ? [{ key: "finalNoResult" as MetricKey, label: "Sem resultado", value: finalSummary.noResult, icon: Clock3, description: "Estudantes aguardando lançamento de notas do 4º bimestre" }]
          : []),
      ]
    : [];

  const finalOperationalCards: Array<{ key: MetricKey; label: string; value: number; icon: typeof Users; description: string; sublabel: string }> = isFinalTerm && finalSummary
    ? [
        {
          key: "finalExam",
          label: "Na final",
          value: finalSummary.inFinalExam,
          icon: HelpCircle,
          description: "Estudantes com ao menos uma disciplina em recuperação final",
          sublabel: "com ao menos 1 disciplina em rec. final",
        },
        {
          key: "finalDeliberation",
          label: "Para deliberação",
          value: finalSummary.forDeliberationCount,
          icon: Users,
          description: finalSummary.noResult > 0
            ? `${Math.max(0, finalSummary.forDeliberationCount - finalSummary.noResult)} com pendência confirmada e ${finalSummary.noResult} aguardando notas`
            : "Estudantes que não estão aprovados direto",
          sublabel: finalSummary.noResult > 0
            ? `${Math.max(0, finalSummary.forDeliberationCount - finalSummary.noResult)} c/ pendência · ${finalSummary.noResult} sem result.`
            : "fora da aprovação direta",
        },
      ]
    : [];

  const metricCards: Array<{ key: MetricKey; label: string; value: number; icon: typeof Users; description: string }> = isFinalTerm && finalSummary
    ? [...finalOutcomeCards, ...finalOperationalCards]
    : [
        { key: "students", label: "Estudantes", value: data.metrics.students, icon: Users, description: "Todos os estudantes ativos nesta importação" },
        { key: "monitoring", label: "Monitoramento", value: data.metrics.monitoring, icon: CircleAlert, description: "Estudantes fora do ritmo, ainda sem risco projetado" },
        { key: "atRisk", label: "Em risco", value: data.metrics.atRisk, icon: ShieldAlert, description: "Risco acadêmico projetado ou frequência abaixo do limite formal" },
        { key: "lowAttendance", label: "Baixa frequência", value: data.metrics.lowAttendance, icon: Clock3, description: "Atenção preventiva abaixo de 80%, separada do risco acadêmico" },
        { key: "worsened", label: "Pioraram", value: data.metrics.worsened, icon: TrendingDown, description: "Mais disciplinas fora do ritmo que no bimestre anterior" },
        { key: "pendingInterventions", label: "Intervenções pendentes", value: data.metrics.pendingInterventions, icon: AlertCircle, description: "Intervenções pendentes ou em andamento" },
      ];
  const selectedMetric = metricCards.find((item) => item.key === activeMetric);

  const compositionSegments = isFinalTerm && finalSummary && finalSummary.total > 0
    ? [
        { key: "approved", label: "Aprovados", count: finalSummary.approved, color: "bg-emerald-500" },
        { key: "pp", label: "Progressão Parcial", count: finalSummary.partialProgression, color: "bg-amber-400" },
        { key: "failed_def", label: "Reprovados definidos", count: finalSummary.failedDefined, color: "bg-rose-600" },
        { key: "failed_undef", label: "Reprovados indefinidos (na final)", count: finalSummary.failedUndefined, color: "bg-rose-300 dark:bg-rose-400/60" },
        { key: "no_result", label: "Sem resultado", count: finalSummary.noResult, color: "bg-slate-300 dark:bg-slate-600" },
        { key: "transferred", label: "Transferidos", count: finalSummary.transferred, color: "bg-sky-400" },
      ].filter((segment) => segment.count > 0)
    : [];

  return <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8 min-[1800px]:max-w-[1600px] min-[2400px]:max-w-[1800px]">
    <Button variant="ghost" asChild className="mb-4"><Link href="/hub/conselhos"><ArrowLeft className="h-4 w-4" />Todos os conselhos</Link></Button>
    <div className="mb-7 flex flex-wrap items-start justify-between gap-4">
      <div><div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-bold">{council.school_year} · {council.term}º bimestre</h1><Badge>{statusLabels[council.status] ?? council.status}</Badge>{isFinalTerm && <Badge variant="outline" className="border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200">Conselho Final</Badge>}</div><p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground"><CalendarDays className="h-4 w-4" />{new Date(`${council.meeting_date}T12:00:00`).toLocaleDateString("pt-BR")} · Ensino Regular</p></div>
      <div className="flex flex-wrap gap-2">
        {council.current_import_id && (isFinalTerm ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">
                <Printer className="h-4 w-4" />
                Relatórios
                <ChevronDown className="h-4 w-4 opacity-70" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-72">
              <DropdownMenuItem asChild>
                <Link href={`/hub/conselhos/${councilId}/imprimir`} className="items-start">
                  <Printer className="mt-0.5 h-4 w-4 text-muted-foreground" />
                  <div className="min-w-0">
                    <p className="font-medium leading-tight">Relatório de decisões</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">Resumo completo do conselho e fluxo</p>
                  </div>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`/hub/conselhos/${councilId}/fluxo/imprimir`} className="items-start">
                  <BarChart3 className="mt-0.5 h-4 w-4 text-muted-foreground" />
                  <div className="min-w-0">
                    <p className="font-medium leading-tight">Relatório de fluxo</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">Fluxo por série, risco de retenção e reprovados</p>
                  </div>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`/hub/conselhos/${councilId}/divulgacao/imprimir`} className="items-start">
                  <Megaphone className="mt-0.5 h-4 w-4 text-muted-foreground" />
                  <div className="min-w-0">
                    <p className="font-medium leading-tight">Divulgação alunos</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">Lista ou matriz de finais e reprovados</p>
                  </div>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`/hub/conselhos/${councilId}/divulgacao-professores/imprimir`} className="items-start">
                  <GraduationCap className="mt-0.5 h-4 w-4 text-muted-foreground" />
                  <div className="min-w-0">
                    <p className="font-medium leading-tight">Divulgação professores</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">Finais e reprovados por turma e disciplina</p>
                  </div>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link href={`/hub/conselhos/${councilId}/ajustes/imprimir`} className="items-start justify-between">
                  <div className="flex items-start gap-2.5">
                    <ClipboardList className="mt-0.5 h-4 w-4 text-muted-foreground" />
                    <div className="min-w-0">
                      <p className="font-medium leading-tight">Relatório de ajustes</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">Ajustes de nota e finais liberadas</p>
                    </div>
                  </div>
                  {finalSummary && finalSummary.totalAdjustments > 0 ? (
                    <Badge variant="secondary" className="ml-2 shrink-0 px-1.5 py-0 text-xs tabular-nums">{finalSummary.totalAdjustments}</Badge>
                  ) : null}
                </Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <Button variant="outline" asChild><Link href={`/hub/conselhos/${councilId}/imprimir`}><Printer className="h-4 w-4" />Imprimir</Link></Button>
        ))}
        {!isFinalTerm && <Button variant="outline" asChild><Link href="/hub/intervencoes"><ClipboardCheck className="h-4 w-4" />Acompanhar intervenções</Link></Button>}
        {!council.current_import_id ? <Button asChild><Link href={`/hub/conselhos/${councilId}/importar`}><Upload className="h-4 w-4" />Importar relatório</Link></Button> : council.status !== "completed" && <Button variant="outline" asChild><Link href={`/hub/conselhos/${councilId}/importar`}><RefreshCw className="h-4 w-4" />Nova versão</Link></Button>}
        {council.status === "completed" && <AlertDialog>
          <AlertDialogTrigger asChild><Button variant="outline"><RotateCcw className="h-4 w-4" />Reabrir conselho</Button></AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader><AlertDialogTitle>Reabrir este conselho?</AlertDialogTitle><AlertDialogDescription>O conselho voltará ao estado reaberto. Será possível reabrir turmas, corrigir registros e importar uma nova versão do relatório. O histórico da conclusão será preservado.</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel disabled={reopening}>Cancelar</AlertDialogCancel><AlertDialogAction disabled={reopening} onClick={() => void reopen()}>{reopening ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}{reopening ? "Reabrindo" : "Confirmar reabertura"}</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>}
        {council.status !== "completed" && council.current_import_id && <Button onClick={complete} disabled={busy}><CheckCircle2 className="h-4 w-4" />Concluir conselho</Button>}
        <AlertDialog>
          <AlertDialogTrigger asChild><Button variant="outline" className="border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"><Trash2 className="h-4 w-4" />Excluir conselho</Button></AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader><AlertDialogTitle>Excluir este conselho?</AlertDialogTitle><AlertDialogDescription>O conselho de {council.term}º bimestre de {council.school_year} sairá da listagem. Seus dados serão arquivados com segurança e não serão apagados definitivamente.</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel><AlertDialogAction disabled={deleting} onClick={() => void archive()} className="bg-destructive text-white hover:bg-destructive/90">{deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}{deleting ? "Excluindo" : "Excluir conselho"}</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
    {(error || queryError) && <div className="mb-5 flex items-center gap-2 rounded-xl bg-destructive/10 p-3 text-sm text-destructive"><AlertCircle className="h-4 w-4" />{error || (queryError instanceof Error ? queryError.message : "Não foi possível atualizar o conselho.")}</div>}

    {data.studentDetails.length > 0 && <section className="mb-6 rounded-2xl border bg-white p-3 shadow-sm dark:bg-card"><div className="relative"><Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input value={studentSearch} onChange={(event) => setStudentSearch(event.target.value)} placeholder={`Pesquisar entre os ${data.studentDetails.length} estudantes deste conselho`} className="h-11 rounded-xl border-0 bg-slate-50 pl-10 pr-4 shadow-none focus-visible:ring-sky-500 dark:bg-slate-800/70" /></div>{studentSearch.trim() && <div className="mt-3 grid gap-2 lg:grid-cols-2">{searchedStudents.map((student) => { const offPace = student.alerts.subjectDetails.filter((subject) => subject.offPace); const pending = student.alerts.subjectDetails.filter((subject) => subject.missingGradeCount > 0); return <Link key={student.enrollmentId} href={`/hub/alunos/${student.studentId}`} className="group rounded-xl border p-3 transition hover:border-sky-300 hover:bg-sky-50/50 dark:hover:border-sky-800 dark:hover:bg-sky-950/20"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><strong className="block truncate text-sm">{student.name}</strong><p className="mt-0.5 text-sm text-muted-foreground">{student.enrollmentNumber} · Turma {student.className}</p><StudentSituationNote situation={student.attendanceSituation} /></div><ArrowUpRight className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-sky-600" /></div>{isFinalTerm && student.finalEvaluation ? <div className="mt-2 flex flex-wrap items-center gap-2"><FinalStatusBadge evaluation={student.finalEvaluation} compact />{student.finalEvaluation.adjustmentSubjects.length > 0 && <span className="text-xs text-sky-700 dark:text-sky-300">{student.finalEvaluation.adjustmentSubjects.length} ajuste(s)</span>}</div> : student.alerts.reasons.length ? <p className="mt-2 line-clamp-2 text-sm leading-5 text-muted-foreground">{student.alerts.reasons.join(" · ")}</p> : <p className="mt-2 text-sm text-muted-foreground">Dentro dos critérios normais de acompanhamento.</p>}{!isFinalTerm && (offPace.length || pending.length) ? <div className="mt-2 border-t pt-2 text-sm leading-5 text-muted-foreground">{offPace.length ? <p><span className="font-medium text-foreground">Fora do ritmo:</span> {offPace.map((subject) => subjectAbbreviation(subject.subjectName)).join(", ")}</p> : null}{pending.length ? <p><span className="font-medium text-foreground">Notas pendentes:</span> {pending.map((subject) => subjectAbbreviation(subject.subjectName)).join(", ")}</p> : null}</div> : null}<OccurrenceSummary summary={student.occurrences} /></Link>; })}{searchedStudents.length === 0 ? <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground lg:col-span-2">Nenhum estudante encontrado neste conselho.</div> : null}</div>}</section>}

    {isFinalTerm && finalSummary ? (
      <>
        <div className="mb-4 grid gap-4 lg:grid-cols-2">
          <section className="flex flex-col justify-between gap-3 rounded-2xl border bg-white p-4 shadow-sm dark:bg-card">
            <div>
              <h2 className="text-sm font-semibold">Fluxo projetado</h2>
              <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                Acompanhamento em tempo real das deliberações do conselho.
                {finalSummary.noResult > 0
                  ? ` ${finalSummary.noResult} ${finalSummary.noResult === 1 ? "estudante aguarda" : "estudantes aguardam"} notas do 4º bimestre.`
                  : ""}
              </p>
            </div>
            <FlowTargetBar
              summary={finalSummary}
              editable={council.status !== "completed"}
              saving={savingSettings}
              onSaveTarget={(next) => updateSettings({ flowTargetRate: next })}
            />
          </section>

          <section className="rounded-2xl border bg-blue-50/60 p-4 dark:bg-blue-950/20">
            <div className="flex gap-3">
              <BookOpenCheck className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />
              <div>
                <h2 className="text-sm font-semibold">Critérios do conselho final (4º bimestre)</h2>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  Aprovação direta com 24,0 pontos (média ≥ 6,0) e frequência ≥ 75%. Recuperação final exige mínimo de 12,0 pontos pela fórmula (Soma + 3 × Final) / 7 ≥ 6,0. Na 1ª e 2ª séries, até 4 pendências resultam em Progressão Parcial; na 3ª série, o resultado é Aprovado ou Reprovado. Desistentes contam no fluxo; transferidos ficam fora.
                </p>
              </div>
            </div>
          </section>
        </div>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 px-4 py-2.5">
          <p className="text-xs text-muted-foreground">
            {council.consider_formative_itineraries
              ? "Itinerários formativos estão contando normalmente na projeção, nos indicadores e nos relatórios."
              : "Itinerários formativos abaixo de 24 pontos não reprovam e entram automaticamente como ajuste de nota."}
          </p>
          <ItineraryToggleControl
            checked={Boolean(council.consider_formative_itineraries)}
            disabled={council.status === "completed"}
            saving={savingSettings}
            onChange={(next) => void updateSettings({ considerFormativeItineraries: next })}
          />
        </div>
      </>
    ) : (
      <section className="mb-6 rounded-2xl border bg-blue-50/60 p-5 dark:bg-blue-950/20"><div className="flex gap-3"><BookOpenCheck className="mt-0.5 h-5 w-5 text-blue-700" /><div><h2 className="font-semibold">Critérios deste conselho</h2><p className="mt-1 text-sm text-muted-foreground">O cálculo usa a pontuação acumulada: 1ª e 2ª séries entram em monitoramento a partir de 3 disciplinas fora do ritmo e em risco quando mais de 4 exigem média superior a 7. Na 3ª série, o monitoramento começa em 2; o risco considera 4 sob pressão ou 3 críticas. Frequência e notas faltantes são indicadores separados, e marcadores nunca contam como zero.</p></div></div></section>
    )}

    {isFinalTerm && finalSummary ? (
      <div className="space-y-4">
        <section className="rounded-2xl border bg-white p-4 shadow-sm dark:bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Situação projetada</h2>
            <p className="text-xs text-muted-foreground tabular-nums">
              <strong className="font-semibold text-foreground">{finalSummary.total}</strong> estudantes
              {finalSummary.transferred > 0 ? ` · ${finalSummary.transferred} transferido(s)` : ""}
            </p>
          </div>

          {compositionSegments.length > 0 && (
            <div className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-muted" role="img" aria-label="Distribuição proporcional da situação projetada dos estudantes">
              {compositionSegments.map((segment) => {
                const widthPct = (segment.count / finalSummary.total) * 100;
                return (
                  <div
                    key={segment.key}
                    className={`${segment.color} h-full transition-all duration-300 first:rounded-l-full last:rounded-r-full`}
                    style={{ width: `${widthPct}%` }}
                    title={`${segment.label}: ${segment.count} (${(Math.round(widthPct * 10) / 10).toLocaleString("pt-BR")}%)`}
                  />
                );
              })}
            </div>
          )}

          <div className={`mt-3 grid grid-cols-2 gap-3 ${finalOutcomeCards.length === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
            {finalOutcomeCards.map(({ key, label, value, icon: Icon }) => {
              const share = finalSummary.total > 0 ? Math.round((value / finalSummary.total) * 1000) / 10 : 0;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => openMetricModal(key)}
                  className={`group flex flex-col justify-between rounded-xl border p-4 text-left transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${metricStyles[key].card}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <Icon className={`h-5 w-5 ${metricStyles[key].icon}`} />
                    <span className="inline-flex items-center gap-0.5 text-xs font-medium text-muted-foreground tabular-nums">
                      {share.toLocaleString("pt-BR")}%
                      <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </div>
                  <div className="mt-3">
                    <p className="text-3xl font-bold tracking-tight tabular-nums">{value}</p>
                    <p className="text-sm font-medium text-foreground/90">{label}</p>
                  </div>
                  <div className="mt-2 text-xs text-muted-foreground">
                    {key === "finalApproved" && (
                      <span>{finalSummary.approvedDirect} diretos · {finalSummary.approvedWithAdjustment} c/ ajuste</span>
                    )}
                    {key === "finalPartial" && (
                      <span>1ª e 2ª séries · 1 a 4 pendências</span>
                    )}
                    {key === "finalFailed" && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center rounded-md bg-rose-600/15 px-1.5 py-0.5 font-semibold text-rose-800 dark:bg-rose-500/20 dark:text-rose-200">
                          {finalSummary.failedDefined} {finalSummary.failedDefined === 1 ? "definido" : "definidos"}
                        </span>
                        {finalSummary.failedUndefined > 0 && (
                          <span className="inline-flex items-center rounded-md border border-dashed border-rose-400/80 px-1.5 py-0.5 font-medium text-rose-700 dark:border-rose-500/60 dark:text-rose-300">
                            {finalSummary.failedUndefined} na final
                          </span>
                        )}
                      </div>
                    )}
                    {key === "finalNoResult" && (
                      <span>aguardando notas do 4º bim.</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Acompanhamento do conselho</h2>
            <span className="text-xs text-muted-foreground">Recortes operacionais para deliberação</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {finalOperationalCards.map(({ key, label, value, icon: Icon, sublabel }) => (
              <button
                key={key}
                type="button"
                onClick={() => openMetricModal(key)}
                className={`group flex items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${metricStyles[key].card}`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="rounded-xl bg-white/80 p-2.5 shadow-xs dark:bg-background/60">
                    <Icon className={`h-5 w-5 ${metricStyles[key].icon}`} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2">
                      <p className="text-2xl font-bold tracking-tight tabular-nums">{value}</p>
                      <p className="truncate text-sm font-medium text-foreground/90">{label}</p>
                    </div>
                    <p className="truncate text-xs text-muted-foreground">{sublabel}</p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5" />
              </button>
            ))}
          </div>
        </section>
      </div>
    ) : (
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        {metricCards.map(({ key, label, value, icon: Icon }) => <button key={key} type="button" onClick={() => openMetricModal(key)} className={`group rounded-2xl border p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${metricStyles[key].card}`}>
          <div className="flex items-start justify-between gap-2"><Icon className={`h-5 w-5 ${metricStyles[key].icon}`} /><ChevronRight className="h-4 w-4 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5" /></div>
          <p className="mt-3 text-2xl font-bold">{value}</p><p className="text-sm text-muted-foreground">{label}</p><span className="mt-2 block text-sm font-medium text-muted-foreground/80">Ver detalhes</span>
        </button>)}
      </section>
    )}

    <div className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_1fr]"><section className="rounded-2xl border bg-white p-5 dark:bg-card"><div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Turmas</h2><div className="flex flex-wrap items-center gap-2"><span className="mr-1 text-sm text-muted-foreground">{completed}/{data.classes.length} concluídas</span>{council.status !== "completed" && inProgress > 0 && <AlertDialog><AlertDialogTrigger asChild><Button variant="outline" size="sm" disabled={completingClasses || reopeningClasses}><CheckCircle2 className="h-3.5 w-3.5" />{completingClasses ? "Concluindo..." : "Concluir em andamento"}</Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Concluir todas as turmas em andamento?</AlertDialogTitle><AlertDialogDescription>{inProgress === 1 ? "1 turma em andamento será marcada" : `As ${inProgress} turmas em andamento serão marcadas`} como concluídas. Turmas sem participantes registrados permanecerão em andamento.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={completingClasses}>Cancelar</AlertDialogCancel><AlertDialogAction disabled={completingClasses} onClick={() => void completeInProgressClasses()}>{completingClasses ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}{completingClasses ? "Concluindo" : "Confirmar conclusão"}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>}{council.status !== "completed" && completed > 0 && <AlertDialog><AlertDialogTrigger asChild><Button variant="outline" size="sm" disabled={reopeningClasses || completingClasses}><RotateCcw className={`h-3.5 w-3.5 ${reopeningClasses ? "animate-spin" : ""}`} />{reopeningClasses ? "Reabrindo..." : "Reabrir todas"}</Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Reabrir todas as turmas concluídas?</AlertDialogTitle><AlertDialogDescription>{completed === 1 ? "1 turma concluída voltará" : `As ${completed} turmas concluídas voltarão`} para &ldquo;Em andamento&rdquo;, permitindo editar deliberações e ajustes novamente. Todos os registros salvos serão preservados.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={reopeningClasses}>Cancelar</AlertDialogCancel><AlertDialogAction disabled={reopeningClasses} onClick={() => void reopenAllClasses()}>{reopeningClasses ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}{reopeningClasses ? "Reabrindo" : "Confirmar reabertura"}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>}</div></div>{data.classes.length === 0 ? <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">Importe o relatório para criar as turmas.</div> : <div className="space-y-2">{data.classes.map((item) => <div key={item.id} className="group flex items-center gap-2 rounded-xl border p-2 transition hover:border-primary/50 hover:bg-muted/20"><Link href={`/hub/conselhos/${councilId}/turmas/${item.id}`} className="flex min-w-0 flex-1 items-center justify-between gap-4 rounded-lg p-2"><div className="min-w-0"><strong>{item.display_name}</strong><span className="ml-2 text-sm text-muted-foreground">{item.official_code}</span>{isFinalTerm && item.finalSummary ? <p className="mt-1 text-sm text-muted-foreground">{item.finalSummary.approved} aprov. · {item.grade_level !== 3 ? `${item.finalSummary.partialProgression} PP · ` : ""}{item.finalSummary.totalFailed} reprov.{item.finalSummary.failedUndefined > 0 ? ` (${item.finalSummary.failedDefined} def.)` : ""}{item.finalSummary.noResult > 0 ? ` · ${item.finalSummary.noResult} sem result.` : ""} · Fluxo <strong className="text-foreground">{item.finalSummary.flowRate === null ? "—" : `${item.finalSummary.flowRate.toLocaleString("pt-BR")}%`}</strong></p> : <p className="mt-1 text-sm text-muted-foreground">{item.studentCount ?? 0} estudantes · {item.atRiskCount ?? 0} em risco</p>}</div><Badge variant="secondary" className={classStatusBadgeClass(item.status)}>{classStatusLabel(item.status)}</Badge></Link>{council.status === "completed" && <Button variant="ghost" size="icon" asChild className="shrink-0 text-muted-foreground hover:text-foreground"><a href={`/api/class-councils/${councilId}/classes/${item.id}/pdf`} aria-label={`Baixar PDF da turma ${item.display_name}`} title={`Baixar PDF da turma ${item.display_name}`}><Download className="h-4 w-4" /></a></Button>}</div>)}</div>}</section><section className="rounded-2xl border bg-white p-5 dark:bg-card"><h2 className="font-semibold">{isFinalTerm ? "Disciplinas com mais pendências anuais" : "Disciplinas com mais notas baixas"}</h2><div className="mt-4 space-y-4">{data.subjectRanking.length === 0 ? <p className="text-sm text-muted-foreground">Sem dados acadêmicos confirmados.</p> : data.subjectRanking.map((item) => <div key={item.name}><div className="mb-1 flex justify-between gap-3 text-sm"><span className="truncate">{item.name}</span><strong>{item.low} · {item.percentage}%</strong></div><div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-amber-500" style={{ width: `${item.percentage}%` }} /></div></div>)}</div></section></div>

    {data.imports.length > 0 && <section className="mt-6 rounded-2xl border bg-white p-5 dark:bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">Versões do relatório</h2><p className="mt-1 text-sm text-muted-foreground">Cada arquivo permanece armazenado de forma privada para conferência e auditoria.</p></div>{council.status !== "completed" && council.current_import_id && <Button variant="outline" size="sm" asChild><Link href={`/hub/conselhos/${councilId}/importar`}><RefreshCw className="h-4 w-4" />Importar nova versão</Link></Button>}</div>
      <div className="mt-4 divide-y rounded-xl border">
        {data.imports.map((item) => {
          const isCurrent = item.id === council.current_import_id;
          const isLatest = item.id === latestImportId;
          const canDelete = data.imports.length > 1 && !isCurrent && !isLatest;

          return <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-sm">Versão {item.version}</strong>
                {isCurrent && <Badge variant="success">Atual</Badge>}
                {isLatest && !isCurrent && <Badge variant="secondary">Mais recente</Badge>}
                <Badge variant="outline">{importStatusLabels[item.status] ?? item.status}</Badge>
              </div>
              <p className="mt-1 truncate text-sm text-muted-foreground">{item.original_file_name} · {(item.file_size_bytes / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MiB · enviada em {new Date(item.created_at).toLocaleString("pt-BR")}</p>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="sm" asChild><a href={`/api/class-councils/${councilId}/imports/${item.id}/file`}><Download className="h-4 w-4" />Baixar</a></Button>
              {canDelete && <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="ghost" size="sm" disabled={deletingImportId !== null} className="text-destructive hover:bg-destructive/10 hover:text-destructive"><Trash2 className="h-4 w-4" />Excluir</Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Excluir a versão {item.version}?</AlertDialogTitle>
                    <AlertDialogDescription>O arquivo e os dados importados desta versão histórica serão excluídos definitivamente. A versão atual do conselho permanecerá intacta.</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={deletingImportId === item.id}>Cancelar</AlertDialogCancel>
                    <AlertDialogAction disabled={deletingImportId !== null} onClick={() => void deleteImport(item.id)} className="bg-destructive text-white hover:bg-destructive/90">
                      {deletingImportId === item.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                      {deletingImportId === item.id ? "Excluindo" : "Excluir versão"}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>}
            </div>
          </div>;
        })}
      </div>
    </section>}

    <Dialog open={activeMetric !== null} onOpenChange={(open) => { if (!open) { setActiveMetric(null); setFailedCertaintyFilter("all"); setPendingSubjectFilter(null); setDetailSearch(""); } }}>
      <DialogContent className="max-h-[85vh] grid-rows-[auto_auto_minmax(0,1fr)] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{selectedMetric?.label}</DialogTitle>
          <DialogDescription>{selectedMetric?.description}. {activeMetric === "pendingInterventions" ? detailedInterventions.length : detailedStudents.length} registro(s).</DialogDescription>
        </DialogHeader>
        <div className="space-y-2.5">
          {activeMetric === "finalFailed" && finalSummary && (
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: "all" as const, label: `Todos (${finalSummary.totalFailed})` },
                { id: "defined" as const, label: `Definidos (${finalSummary.failedDefined})` },
                { id: "undefined" as const, label: `Indefinidos / na final (${finalSummary.failedUndefined})` },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFailedCertaintyFilter(tab.id)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                    failedCertaintyFilter === tab.id
                      ? "border-rose-300 bg-rose-100 text-rose-900 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-100"
                      : "border-border bg-muted/40 text-muted-foreground hover:bg-muted"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
          {activeMetric === "finalNoResult" && pendingNoResultSubjects.length > 0 && (
            <div className="rounded-xl border bg-slate-50/80 p-2.5 dark:bg-slate-900/40">
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Disciplinas aguardando lançamento do 4º bimestre (clique para filtrar)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {pendingNoResultSubjects.map((subject) => {
                  const active = pendingSubjectFilter === subject.name;
                  return (
                    <button
                      key={subject.name}
                      type="button"
                      onClick={() => setPendingSubjectFilter(active ? null : subject.name)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs transition ${
                        active
                          ? "border-sky-400 bg-sky-100 font-semibold text-sky-900 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-100"
                          : "border-border bg-background text-muted-foreground hover:border-foreground/30 hover:text-foreground"
                      }`}
                    >
                      <span>{subjectAbbreviation(subject.name)}</span>
                      <span className="font-semibold tabular-nums">{subject.count}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input value={detailSearch} onChange={(event) => setDetailSearch(event.target.value)} placeholder="Buscar por nome, matrícula, turma ou disciplina" className="pl-9" /></div>
        </div>
        <div className="min-h-0 space-y-2 overflow-y-auto pr-1">
          {activeMetric === "pendingInterventions"
            ? detailedInterventions.map((item) => <div key={item.id} className="rounded-xl border bg-muted/20 p-3"><div className="flex items-start justify-between gap-3"><div><p className="text-sm font-medium">{item.description}</p><p className="mt-1 text-sm text-muted-foreground">{item.studentName ? `${item.studentName} · ` : ""}{item.className}</p></div><Badge variant="outline">{interventionStatusLabels[item.status] ?? item.status}</Badge></div>{(item.responsible_name || item.due_date) && <p className="mt-2 text-sm text-muted-foreground">{item.responsible_name ? `Responsável: ${item.responsible_name}` : "Sem responsável"}{item.due_date ? ` · Prazo: ${new Date(`${item.due_date}T12:00:00`).toLocaleDateString("pt-BR")}` : ""}</p>}</div>)
            : detailedStudents.map((student) => <div key={student.enrollmentId} className="rounded-xl border bg-muted/20 p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-sm font-medium">{student.name}</p><p className="mt-0.5 text-sm text-muted-foreground">Matrícula {student.enrollmentNumber}</p></div><div className="flex items-center gap-1.5"><Badge variant="outline">Turma {student.className}</Badge><Button variant="ghost" size="sm" asChild className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"><Link href={`/hub/conselhos/${councilId}/turmas/${student.classId}`}>Abrir turma<ArrowUpRight className="h-3.5 w-3.5" /></Link></Button></div></div>{isFinalTerm && student.finalEvaluation ? <div className="mt-2 space-y-1 text-sm text-muted-foreground"><div className="flex flex-wrap items-center gap-2"><FinalStatusBadge evaluation={student.finalEvaluation} compact />{student.finalEvaluation.pendingSubjects.length > 0 && <span>{student.finalEvaluation.pendingSubjects.map((s) => subjectAbbreviation(s.subjectName)).join(", ")}</span>}</div></div> : <p className="mt-2 text-sm text-muted-foreground">{activeMetric === "lowAttendance" ? `Frequência anual: ${formatAttendance(student.attendanceRate)}` : activeMetric === "worsened" ? `${student.alerts.previousLowGradeCount ?? 0} → ${student.alerts.currentLowGradeCount} disciplinas com nota abaixo de 6,0` : activeMetric === "atRisk" ? student.alerts.reasons.join(" · ") : `Frequência anual: ${formatAttendance(student.attendanceRate)}`}</p>}</div>)}
          {((activeMetric === "pendingInterventions" ? detailedInterventions.length : detailedStudents.length) === 0) && <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">Nenhum registro encontrado.</div>}
        </div>
      </DialogContent>
    </Dialog>
  </main>;
}

function OccurrenceSummary({ summary }: { summary: StudentOccurrenceSummary }) {
  if (!summary.latest) return null;
  return <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/25 dark:text-amber-200"><strong>{summary.count} {summary.count === 1 ? "ocorrência" : "ocorrências"}</strong><span className="mx-1.5">·</span>Última: {STUDENT_OCCURRENCE_LABELS[summary.latest.category]}</div>;
}
