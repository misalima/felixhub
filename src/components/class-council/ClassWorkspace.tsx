"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, AlertTriangle, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BarChart3, BookOpen, BookOpenCheck, CalendarDays, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, ClipboardList, GraduationCap, HelpCircle, Info, Loader2, Megaphone, Pencil, Plus, Printer, RotateCcw, Save, SlidersHorizontal, Trash2, TrendingDown, UserRound, Users, Wand2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { councilFetch } from "@/lib/class-council/client";
import { ClassOccurrencesPanel } from "@/components/class-council/ClassOccurrencesPanel";
import { FinalSummaryStrip } from "@/components/class-council/FinalCouncilWidgets";
import { FinalClassAnalysisEditor, FinalClassVisualizations, FinalStudentPanel } from "@/components/class-council/FinalStudentPanel";
import { compareStudentPriority, compareStudentReportOrder } from "@/lib/class-council/calculateAlerts";
import { BEHAVIOR_LABELS } from "@/lib/class-council/constants";
import {
  compareFinalStudentPriority,
  DEFAULT_AUTO_APPROVE_MAX_MISSING_POINTS,
  evaluateFinalStudent,
  finalStatusLabel,
  findAutoApproveCloseGradeCandidates,
  summarizeFinalCouncil,
} from "@/lib/class-council/finalCouncil";
import { classStatusBadgeClass, classStatusLabel, shortSubjectName } from "@/lib/class-council/presentation";
import { hasStudentCouncilRecord, shouldAutoMarkAsDiscussed } from "@/lib/class-council/studentRecord";
import { STUDENT_SITUATION_LABELS } from "@/lib/students/situations";
import type { ActivitiesStatus, AttendanceSituation, BehaviorCategory, FinalResultOverride, FinalStudentEvaluation, FinalStudentStatus, InterventionStatus, ClassWorkspaceData, Result, SubjectResultSummary, Behavior, Intervention, InterventionPatch, Student } from "@/types/class-council";


type StudentDraft = {
  discussed: boolean;
  activitiesStatus: ActivitiesStatus;
  attendanceSituation: AttendanceSituation;
  pedagogicalObservation: string;
  positiveNotes: string;
  behaviors: Behavior[];
  finalResultOverride: FinalResultOverride | null;
  nextYearNotes: string;
  gradeAdjustmentSubjectIds: string[];
  allowFinalExamSubjectIds: string[];
};
type SaveState = "idle" | "saving" | "saved" | "error";
type WorkspaceTab = "students" | "class" | "occurrences" | "participants" | "views";

const workspaceTabs = [
  { value: "students", label: "Estudantes", icon: UserRound },
  { value: "class", label: "Análise da turma", icon: BookOpen },
  { value: "occurrences", label: "Ocorrências", icon: CircleAlert },
  { value: "participants", label: "Participantes e professores", icon: Users },
  { value: "views", label: "Visualizações", icon: BarChart3 },
] satisfies Array<{ value: WorkspaceTab; label: string; icon: typeof UserRound }>;

const INDIVIDUAL_INTERVENTION_SUGGESTIONS = ["Conversa individual", "Conversa com o responsável"] as const;

const INTERVENTION_STATUS_LABELS: Record<InterventionStatus, string> = {
  pending: "Pendente",
  in_progress: "Em andamento",
  completed: "Concluída",
  cancelled: "Cancelada",
};

const INTERVENTION_STATUS_CLASSES: Record<InterventionStatus, string> = {
  pending: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-200",
  in_progress: "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-200",
  completed: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200",
  cancelled: "border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300",
};

function formatGrade(result: Result | undefined): string {
  if (!result) return "—";
  if (result.grade !== null) return result.grade.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  return result.grade_marker ?? "—";
}

function LowGradeSubjectBadges({ subjects, limit }: { subjects: SubjectResultSummary[]; limit?: number }) {
  const visibleSubjects = typeof limit === "number" ? subjects.slice(0, limit) : subjects;
  const hiddenSubjects = typeof limit === "number" ? subjects.slice(limit) : [];
  const badgeClassName = "border-rose-300/70 bg-transparent font-normal text-rose-800 hover:bg-transparent dark:border-rose-900 dark:text-rose-400";

  return <TooltipProvider delayDuration={550}>
    <div className="flex flex-wrap gap-2" aria-label="Disciplinas com nota abaixo de 6,0">
      {visibleSubjects.map((item) => {
        const shortName = shortSubjectName(item.subjectName);
        const badge = <Badge variant="outline" className={`${badgeClassName} ${shortName !== item.subjectName ? "cursor-help" : ""}`}>{shortName} {formatGrade(item.result)}</Badge>;
        return shortName !== item.subjectName ? <Tooltip key={item.subjectId}><TooltipTrigger asChild><span tabIndex={0} className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring">{badge}</span></TooltipTrigger><TooltipContent side="top" sideOffset={6}>{item.subjectName}</TooltipContent></Tooltip> : <span key={item.subjectId}>{badge}</span>;
      })}
      {hiddenSubjects.length > 0 && <Tooltip>
        <TooltipTrigger asChild>
          <Badge asChild variant="outline" className={`${badgeClassName} cursor-help`}>
            <button type="button" aria-label={`Ver mais ${hiddenSubjects.length} disciplinas com nota abaixo de 6,0`}>+ {hiddenSubjects.length}</button>
          </Badge>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6} className="max-w-80 p-3">
          <p className="mb-2 font-semibold">Outras disciplinas abaixo de 6,0</p>
          <ul className="space-y-1.5">
            {hiddenSubjects.map((item) => <li key={item.subjectId} className="flex items-center justify-between gap-4"><span>{item.subjectName}</span><strong>{formatGrade(item.result)}</strong></li>)}
          </ul>
        </TooltipContent>
      </Tooltip>}
    </div>
  </TooltipProvider>;
}

function initialDrafts(students: Student[]) {
  return Object.fromEntries(students.map((student) => [student.enrollmentId, {
    discussed: student.discussed,
    activitiesStatus: student.activitiesStatus,
    attendanceSituation: student.attendanceSituation,
    pedagogicalObservation: student.pedagogicalObservation ?? "",
    positiveNotes: student.positiveNotes ?? "",
    behaviors: student.behaviors.map((item) => ({ ...item })),
    finalResultOverride: student.finalResultOverride ?? null,
    nextYearNotes: student.nextYearNotes ?? "",
    gradeAdjustmentSubjectIds: [...(student.gradeAdjustmentSubjectIds ?? [])],
    allowFinalExamSubjectIds: [...(student.allowFinalExamSubjectIds ?? [])],
  } satisfies StudentDraft]));
}

function initialStudentInterventions(students: Student[]): Record<string, Intervention[]> {
  return Object.fromEntries(students.map((student) => [student.enrollmentId, student.interventions]));
}

function applyInterventionPatch(intervention: Intervention, patch: InterventionPatch): Intervention {
  return {
    ...intervention,
    ...(patch.status ? { status: patch.status } : {}),
    ...(patch.outcome !== undefined ? { outcome: patch.outcome.trim() || null } : {}),
    ...(patch.cancellationReason !== undefined ? { cancellation_reason: patch.cancellationReason.trim() || null } : {}),
    ...(patch.responsibleName !== undefined ? { responsible_name: patch.responsibleName.trim() || null } : {}),
    ...(patch.dueDate !== undefined ? { due_date: patch.dueDate.trim() || null } : {}),
  };
}

export function ClassWorkspace({ initialData, councilId, classId, reload, patchWorkspace }: { initialData: ClassWorkspaceData; councilId: string; classId: string; reload: () => Promise<void>; patchWorkspace?: (updater: (current: ClassWorkspaceData) => ClassWorkspaceData) => void }) {
  const router = useRouter();
  const isFinalTerm = initialData.council.term === 4;
  const isThirdGrade = initialData.class.grade_level === 3;
  const [filter, setFilter] = useState("all");
  const [finalDeliberationOnly, setFinalDeliberationOnly] = useState(false);
  const [finalStatusFilters, setFinalStatusFilters] = useState<FinalStudentStatus[]>([]);
  const [finalCertaintyFilter, setFinalCertaintyFilter] = useState<"all" | "defined" | "undefined">("all");
  const [finalAdjustmentOnly, setFinalAdjustmentOnly] = useState(false);
  const [finalMissingGradeOnly, setFinalMissingGradeOnly] = useState(false);
  const [finalDiscussedOnly, setFinalDiscussedOnly] = useState(false);
  const [finalExamSubjectFilter, setFinalExamSubjectFilter] = useState<string>("all");
  const [showMoreFinalFilters, setShowMoreFinalFilters] = useState(false);
  const [considerItineraries, setConsiderItineraries] = useState(Boolean(initialData.council.consider_formative_itineraries));
  const [flowTargetRate, setFlowTargetRate] = useState<number | null>(initialData.council.flow_target_rate ?? null);
  const [savingCouncilSettings, setSavingCouncilSettings] = useState(false);
  const [studentOrder, setStudentOrder] = useState<"priority" | "report">("priority");
  const [selectedId, setSelectedId] = useState(initialData.students[0]?.enrollmentId ?? "");
  const [drafts, setDrafts] = useState<Record<string, StudentDraft>>(() => initialDrafts(initialData.students));
  const [studentInterventions, setStudentInterventions] = useState<Record<string, Intervention[]>>(() => initialStudentInterventions(initialData.students));
  const draftsRef = useRef(drafts);
  const savedRef = useRef<Record<string, string>>(Object.fromEntries(Object.entries(drafts).map(([id, draft]) => [id, JSON.stringify(draft)])));
  const sequenceRef = useRef(0);
  const [saveState, setSaveState] = useState<Record<string, SaveState>>({});
  const [pendingOperations, setPendingOperations] = useState<Set<string>>(() => new Set());
  const pendingOperationsRef = useRef(pendingOperations);
  const [actionError, setActionError] = useState("");
  const [completing, setCompleting] = useState(false);
  const [completionDialogOpen, setCompletionDialogOpen] = useState(false);
  const [autoApproveDialogOpen, setAutoApproveDialogOpen] = useState(false);
  const [autoApproving, setAutoApproving] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [classInterventionCount, setClassInterventionCount] = useState(initialData.classInterventions.length);
  const [startDialogOpen, setStartDialogOpen] = useState(initialData.class.status === "not_started");
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("students");
  useEffect(() => { draftsRef.current = drafts; }, [drafts]);
  useEffect(() => { setConsiderItineraries(Boolean(initialData.council.consider_formative_itineraries)); }, [initialData.council.consider_formative_itineraries]);
  useEffect(() => { setFlowTargetRate(initialData.council.flow_target_rate ?? null); }, [initialData.council.flow_target_rate]);
  useEffect(() => {
    const serverDrafts = initialDrafts(initialData.students);
    setDrafts((current) => {
      const next: Record<string, StudentDraft> = {};
      for (const [enrollmentId, serverDraft] of Object.entries(serverDrafts)) {
        const currentDraft = current[enrollmentId];
        const currentSerialized = currentDraft ? JSON.stringify(currentDraft) : null;
        const hasUnsavedChanges = Boolean(currentDraft && savedRef.current[enrollmentId] !== currentSerialized);
        next[enrollmentId] = hasUnsavedChanges ? currentDraft : serverDraft;
        if (!hasUnsavedChanges) savedRef.current[enrollmentId] = JSON.stringify(serverDraft);
      }
      return next;
    });
    if (![...pendingOperationsRef.current].some((operation) => operation.startsWith("student-intervention-"))) {
      setStudentInterventions(initialStudentInterventions(initialData.students));
    }
  }, [initialData.students]);
  useEffect(() => { setStartDialogOpen(initialData.class.status === "not_started"); }, [initialData.class.id, initialData.class.status]);
  useEffect(() => { setClassInterventionCount(initialData.classInterventions.length); }, [initialData.class.id, initialData.classInterventions.length]);
  useEffect(() => { setFinalExamSubjectFilter("all"); }, [initialData.class.id]);

  const setOperationPending = useCallback((operation: string, pending: boolean) => {
    setPendingOperations((current) => {
      const next = new Set(current);
      if (pending) next.add(operation); else next.delete(operation);
      pendingOperationsRef.current = next;
      return next;
    });
  }, []);

  const finalEvaluationsByEnrollment = useMemo(() => {
    const map = new Map<string, FinalStudentEvaluation>();
    if (!isFinalTerm) return map;
    const gradeLevel = initialData.class.grade_level ?? null;
    for (const student of initialData.students) {
      const draft = drafts[student.enrollmentId];
      map.set(
        student.enrollmentId,
        evaluateFinalStudent({
          gradeLevel,
          attendanceRate: student.attendanceRate,
          enrollmentStatus: student.enrollmentStatus,
          attendanceSituation: draft?.attendanceSituation ?? student.attendanceSituation,
          finalResultOverride: draft?.finalResultOverride ?? student.finalResultOverride ?? null,
          manualAdjustmentSubjectIds: draft?.gradeAdjustmentSubjectIds ?? student.gradeAdjustmentSubjectIds ?? [],
          manualAllowFinalExamSubjectIds: draft?.allowFinalExamSubjectIds ?? student.allowFinalExamSubjectIds ?? [],
          results: student.results.map((item) => ({
            subjectId: item.subject_id,
            subjectName: item.subjectName,
            term: item.term,
            grade: item.grade,
            gradeMarker: item.grade_marker,
          })),
        }, { considerFormativeItineraries: considerItineraries }),
      );
    }
    return map;
  }, [considerItineraries, drafts, initialData.class.grade_level, initialData.students, isFinalTerm]);

  const finalSummary = useMemo(() => {
    if (!isFinalTerm) return null;
    return summarizeFinalCouncil([...finalEvaluationsByEnrollment.values()], flowTargetRate);
  }, [finalEvaluationsByEnrollment, flowTargetRate, isFinalTerm]);

  const autoApproveCandidates = useMemo(() => {
    if (!isFinalTerm) return [];
    const evaluated = initialData.students
      .map((student) => {
        const evaluation = finalEvaluationsByEnrollment.get(student.enrollmentId);
        return evaluation ? { enrollmentId: student.enrollmentId, name: student.name, evaluation } : null;
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
    return findAutoApproveCloseGradeCandidates(evaluated, DEFAULT_AUTO_APPROVE_MAX_MISSING_POINTS);
  }, [finalEvaluationsByEnrollment, initialData.students, isFinalTerm]);

  const autoApproveSubjectCount = useMemo(
    () => autoApproveCandidates.reduce((total, item) => total + item.subjects.length, 0),
    [autoApproveCandidates],
  );

  const schoolFlowSummary = useMemo(() => {
    if (!finalSummary) return null;
    const base = initialData.schoolFlowBaseline;
    if (!base) return finalSummary;
    const eligible = base.otherEligible + finalSummary.eligible;
    const flowApproved = base.otherFlowApproved + finalSummary.flowApproved;
    const noResult = base.otherNoResult + finalSummary.noResult;
    const flowRate = eligible > 0 ? Math.round((flowApproved / eligible) * 1000) / 10 : null;
    const targetGapPoints = flowRate !== null && flowTargetRate !== null ? Math.round((flowRate - flowTargetRate) * 10) / 10 : null;
    const requiredApproved = flowTargetRate !== null && eligible > 0 ? Math.ceil((flowTargetRate / 100) * eligible - 1e-9) : 0;
    const studentsNeededForTarget = flowTargetRate !== null && eligible > 0 ? Math.max(0, requiredApproved - flowApproved) : 0;
    return {
      ...finalSummary,
      eligible,
      flowApproved,
      noResult,
      flowRate,
      targetRate: flowTargetRate,
      targetGapPoints,
      studentsNeededForTarget,
    };
  }, [finalSummary, flowTargetRate, initialData.schoolFlowBaseline]);

  const finalExamSubjectOptions = useMemo(() => {
    if (!isFinalTerm) return [];
    const counts = new Map<string, { subjectId: string; subjectName: string; count: number }>();
    for (const student of initialData.students) {
      const evalItem = finalEvaluationsByEnrollment.get(student.enrollmentId);
      if (!evalItem || evalItem.status === "transferred") continue;
      for (const subject of evalItem.finalExamSubjects) {
        const entry = counts.get(subject.subjectId) ?? { subjectId: subject.subjectId, subjectName: subject.subjectName, count: 0 };
        entry.count += 1;
        counts.set(subject.subjectId, entry);
      }
    }
    if (finalExamSubjectFilter !== "all" && !counts.has(finalExamSubjectFilter)) {
      const fallback = initialData.students
        .flatMap((student) => student.results)
        .find((item) => item.subject_id === finalExamSubjectFilter);
      if (fallback) {
        counts.set(finalExamSubjectFilter, { subjectId: finalExamSubjectFilter, subjectName: fallback.subjectName, count: 0 });
      }
    }
    return [...counts.values()].sort((a, b) => a.subjectName.localeCompare(b.subjectName, "pt-BR"));
  }, [finalEvaluationsByEnrollment, finalExamSubjectFilter, initialData.students, isFinalTerm]);

  const extraActiveFinalFilterCount = finalStatusFilters.length
    + Number(finalCertaintyFilter === "defined")
    + Number(finalAdjustmentOnly)
    + Number(finalMissingGradeOnly)
    + Number(finalDiscussedOnly);

  const hasActiveFinalFilters = finalDeliberationOnly
    || finalCertaintyFilter === "undefined"
    || finalExamSubjectFilter !== "all"
    || extraActiveFinalFilterCount > 0;

  function toggleFinalStatusFilter(status: FinalStudentStatus) {
    setFinalStatusFilters((current) => (current.includes(status) ? current.filter((item) => item !== status) : [...current, status]));
  }

  function clearFinalFilters() {
    setFinalDeliberationOnly(false);
    setFinalStatusFilters([]);
    setFinalCertaintyFilter("all");
    setFinalAdjustmentOnly(false);
    setFinalMissingGradeOnly(false);
    setFinalDiscussedOnly(false);
    setFinalExamSubjectFilter("all");
  }

  async function updateCouncilSetting(payload: { considerFormativeItineraries?: boolean; flowTargetRate?: number | null }) {
    const prevItineraries = considerItineraries;
    const prevTarget = flowTargetRate;
    if (payload.considerFormativeItineraries !== undefined) setConsiderItineraries(payload.considerFormativeItineraries);
    if (payload.flowTargetRate !== undefined) setFlowTargetRate(payload.flowTargetRate);
    setSavingCouncilSettings(true);
    try {
      const updated = await councilFetch<{ consider_formative_itineraries: boolean; flow_target_rate: number | null }>(`/api/class-councils/${councilId}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      setConsiderItineraries(updated.consider_formative_itineraries);
      setFlowTargetRate(updated.flow_target_rate);
    } catch (err) {
      setConsiderItineraries(prevItineraries);
      setFlowTargetRate(prevTarget);
      toast.error(err instanceof Error ? err.message : "Não foi possível salvar a configuração do conselho.");
    } finally {
      setSavingCouncilSettings(false);
    }
  }

  const students = useMemo(() => {
    if (isFinalTerm) {
      return initialData.students
        .filter((student) => {
          const evalItem = finalEvaluationsByEnrollment.get(student.enrollmentId);
          if (!evalItem) return true;
          if (finalDeliberationOnly && !evalItem.needsDeliberation) return false;
          if (finalStatusFilters.length > 0) {
            const matchesStatus = finalStatusFilters.some((selectedStatus) => {
              if (isThirdGrade && selectedStatus === "failed_grade") {
                return evalItem.status === "failed_grade" || evalItem.status === "failed_attendance";
              }
              return evalItem.status === selectedStatus;
            });
            if (!matchesStatus) return false;
          }
          if (finalCertaintyFilter !== "all" && evalItem.certainty !== finalCertaintyFilter) return false;
          if (finalAdjustmentOnly && evalItem.adjustmentSubjects.length === 0 && evalItem.allowedFinalExamSubjects.length === 0) return false;
          if (finalMissingGradeOnly && !evalItem.subjects.some((item) => item.rawStatus === "no_result" && (considerItineraries || !item.isItinerary))) return false;
          if (finalDiscussedOnly && !drafts[student.enrollmentId]?.discussed) return false;
          if (finalExamSubjectFilter !== "all") {
            if (evalItem.status === "transferred") return false;
            if (!evalItem.finalExamSubjects.some((subject) => subject.subjectId === finalExamSubjectFilter)) return false;
          }
          return true;
        })
        .sort(
          studentOrder === "report"
            ? compareStudentReportOrder
            : (a, b) => compareFinalStudentPriority(
                { name: a.name, finalEvaluation: finalEvaluationsByEnrollment.get(a.enrollmentId)! },
                { name: b.name, finalEvaluation: finalEvaluationsByEnrollment.get(b.enrollmentId)! },
              ),
        );
    }
    return initialData.students.filter((student) => {
      if (filter === "risk") return student.alerts.atRisk;
      if (filter === "monitoring") return student.alerts.academicStatus === "monitoring";
      if (filter === "attendance") return student.alerts.lowAttendance;
      if (filter === "infrequent") return drafts[student.enrollmentId]?.attendanceSituation === "infrequent";
      if (filter === "dropout") return drafts[student.enrollmentId]?.attendanceSituation === "dropout";
      if (filter === "transferred") return drafts[student.enrollmentId]?.attendanceSituation === "transferred";
      if (filter === "worsened") return student.alerts.evolution === "worsened";
      if (filter === "discussed") return drafts[student.enrollmentId]?.discussed;
      if (filter === "intervention") return (studentInterventions[student.enrollmentId] ?? student.interventions).length > 0;
      return true;
    }).sort(studentOrder === "report" ? compareStudentReportOrder : compareStudentPriority);
  }, [
    considerItineraries,
    drafts,
    filter,
    finalAdjustmentOnly,
    finalCertaintyFilter,
    finalDeliberationOnly,
    finalDiscussedOnly,
    finalEvaluationsByEnrollment,
    finalExamSubjectFilter,
    finalMissingGradeOnly,
    finalStatusFilters,
    initialData.students,
    isFinalTerm,
    isThirdGrade,
    studentInterventions,
    studentOrder,
  ]);
  const selected = initialData.students.find((item) => item.enrollmentId === selectedId) ?? students[0];
  const selectedIndex = students.findIndex((item) => item.enrollmentId === selected?.enrollmentId);
  const hasPendingSaves = pendingOperations.size > 0
    || Object.values(saveState).some((value) => value === "saving")
    || Object.entries(drafts).some(([id, draft]) => savedRef.current[id] !== JSON.stringify(draft));
  const discussedStudentCount = Object.values(drafts).filter((draft) => draft.discussed).length;
  const atRiskStudentCount = initialData.students.filter((student) => student.alerts.atRisk).length;
  const individualInterventionCount = Object.values(studentInterventions).reduce((total, items) => total + items.length, 0);
  const totalInterventionCount = individualInterventionCount + classInterventionCount;
  const atRiskWithoutRecordCount = initialData.students.filter((student) => {
    if (!student.alerts.atRisk) return false;
    const draft = drafts[student.enrollmentId];
    const interventionCount = (studentInterventions[student.enrollmentId] ?? student.interventions).length;
    return !hasStudentCouncilRecord(draft, interventionCount);
  }).length;

  const updateStudentInterventions = useCallback((enrollmentId: string, update: (current: Intervention[]) => Intervention[]) => {
    setStudentInterventions((current) => ({ ...current, [enrollmentId]: update(current[enrollmentId] ?? []) }));
  }, []);

  const saveStudent = useCallback(async (enrollmentId: string) => {
    const draft = draftsRef.current[enrollmentId];
    if (!draft || savedRef.current[enrollmentId] === JSON.stringify(draft) || initialData.readOnly) return true;
    const sequence = ++sequenceRef.current;
    setSaveState((current) => ({ ...current, [enrollmentId]: "saving" }));
    try {
      const payload = isFinalTerm
        ? {
            discussed: draft.discussed,
            attendanceSituation: draft.attendanceSituation,
            finalResultOverride: draft.finalResultOverride,
            nextYearNotes: draft.nextYearNotes,
            gradeAdjustmentSubjectIds: draft.gradeAdjustmentSubjectIds,
            allowFinalExamSubjectIds: draft.allowFinalExamSubjectIds,
          }
        : {
            discussed: draft.discussed,
            activitiesStatus: draft.activitiesStatus,
            attendanceSituation: draft.attendanceSituation,
            pedagogicalObservation: draft.pedagogicalObservation,
            positiveNotes: draft.positiveNotes,
            behaviors: draft.behaviors,
          };
      await councilFetch(`/api/class-councils/${councilId}/classes/${classId}/students/${enrollmentId}`, { method: "PATCH", body: JSON.stringify(payload) });
      savedRef.current[enrollmentId] = JSON.stringify(draft);
      if (sequence === sequenceRef.current || enrollmentId !== selectedId) setSaveState((current) => ({ ...current, [enrollmentId]: "saved" }));
      return true;
    } catch {
      setSaveState((current) => ({ ...current, [enrollmentId]: "error" }));
      return false;
    }
  }, [classId, councilId, initialData.readOnly, isFinalTerm, selectedId]);

  useEffect(() => {
    if (!selectedId || initialData.readOnly) return;
    const draft = drafts[selectedId];
    if (!draft || savedRef.current[selectedId] === JSON.stringify(draft)) return;
    setSaveState((current) => ({ ...current, [selectedId]: "saving" }));
    const timer = window.setTimeout(() => void saveStudent(selectedId), 650);
    return () => window.clearTimeout(timer);
  }, [drafts, initialData.readOnly, saveStudent, selectedId]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (Object.entries(draftsRef.current).some(([id, draft]) => savedRef.current[id] !== JSON.stringify(draft))) { event.preventDefault(); event.returnValue = ""; }
    };
    window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn);
  }, []);

  useEffect(() => {
    if (initialData.nextClass) router.prefetch(`/hub/conselhos/${councilId}/turmas/${initialData.nextClass.id}`);
  }, [councilId, initialData.nextClass, router]);

  function updateDraft(patch: Partial<StudentDraft>) {
    if (!selected) return;
    setDrafts((current) => ({
      ...current,
      [selected.enrollmentId]: {
        ...current[selected.enrollmentId],
        ...patch,
        ...(shouldAutoMarkAsDiscussed(patch) ? { discussed: true } : {}),
      },
    }));
  }
  async function chooseStudent(id: string) { if (selectedId) await saveStudent(selectedId); setSelectedId(id); }
  async function completeClass() {
    if (completing) return;
    setCompleting(true);
    setActionError("");
    try {
      const saveResults = await Promise.all(Object.keys(draftsRef.current).map(saveStudent));
      if (saveResults.some((saved) => !saved)) throw new Error("Não foi possível salvar todas as alterações. Revise os estudantes com erro e tente concluir novamente.");
      await councilFetch(`/api/class-councils/${councilId}/classes/${classId}/complete`, { method: "POST", body: "{}" });
      setCompletionDialogOpen(false);
      if (patchWorkspace) {
        patchWorkspace((current) => ({
          ...current,
          class: { ...current.class, status: "completed" },
          readOnly: true,
        }));
      } else {
        await reload();
      }
      toast.success("Turma concluída com sucesso.");
      if (!initialData.nextClass) toast.info("Todas as turmas foram concluídas. Já é possível concluir este Conselho de Classe.");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Falha ao concluir.");
    } finally {
      setCompleting(false);
    }
  }
  async function applyAutoApproveCloseGrades() {
    if (initialData.readOnly || autoApproving) return;
    setAutoApproving(true);
    setActionError("");
    try {
      const saveResults = await Promise.all(Object.keys(draftsRef.current).map(saveStudent));
      if (saveResults.some((saved) => !saved)) {
        throw new Error("Não foi possível salvar as alterações pendentes antes de aplicar a aprovação automática.");
      }
      const result = await councilFetch<{ studentCount: number; subjectCount: number; maxMissingPoints: number }>(
        `/api/class-councils/${councilId}/classes/${classId}/auto-approve`,
        {
          method: "POST",
          body: JSON.stringify({ maxMissingPoints: DEFAULT_AUTO_APPROVE_MAX_MISSING_POINTS }),
        },
      );
      setAutoApproveDialogOpen(false);
      await reload();
      router.refresh();
      if (result.subjectCount > 0) {
        toast.success(
          `${result.subjectCount} ${result.subjectCount === 1 ? "disciplina marcada" : "disciplinas marcadas"} como aprovada (${result.studentCount} ${result.studentCount === 1 ? "estudante" : "estudantes"}).`,
        );
      } else {
        toast.info("Nenhuma disciplina na recuperação final precisava de até 2 pontos nesta turma.");
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Falha ao aplicar a aprovação automática.");
    } finally {
      setAutoApproving(false);
    }
  }
  async function reopenClass() {
    if (reopening) return;
    setReopening(true);
    setActionError("");
    try {
      await councilFetch(`/api/class-councils/${councilId}/classes/${classId}/reopen`, { method: "POST", body: "{}" });
      if (patchWorkspace) {
        patchWorkspace((current) => ({
          ...current,
          class: { ...current.class, status: "in_progress" },
          readOnly: current.council.status === "completed",
        }));
      } else {
        await reload();
      }
      toast.success("Turma reaberta para edição.");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Falha ao reabrir a turma.");
    } finally {
      setReopening(false);
    }
  }
  function goToNextClass() {
    if (initialData.nextClass) {
      router.push(`/hub/conselhos/${councilId}/turmas/${initialData.nextClass.id}`);
      return;
    }
  }

  return <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 min-[1800px]:max-w-[1600px] min-[2400px]:max-w-[1800px]">
    <StartClassDialog open={startDialogOpen} onOpenChange={setStartDialogOpen} data={initialData} councilId={councilId} classId={classId} reload={reload} />
    <AlertDialog open={completionDialogOpen} onOpenChange={(open) => { if (!completing) setCompletionDialogOpen(open); }}>
      <AlertDialogContent className="sm:max-w-xl">
        <AlertDialogHeader>
          <AlertDialogTitle>Concluir a turma {initialData.class.display_name}?</AlertDialogTitle>
          <AlertDialogDescription>Confira o resumo da reunião. Os registros pedagógicos são opcionais e estudantes sem registro não impedem a conclusão.</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(isFinalTerm && finalSummary
            ? [
                ["Aprovados", finalSummary.approved],
                [isThirdGrade ? "Na final" : "Prog. parcial", isThirdGrade ? finalSummary.inFinalExam : finalSummary.partialProgression],
                ["Reprovados", finalSummary.totalFailed],
                ["Ajustes de nota", finalSummary.totalAdjustments],
              ]
            : [
                ["Estudantes", initialData.students.length],
                ["Em risco", atRiskStudentCount],
                ["Discutidos", discussedStudentCount],
                ["Intervenções", totalInterventionCount],
              ]).map(([label, value]) => <div key={label} className="rounded-xl border bg-muted/30 p-3"><p className="text-xl font-bold">{value}</p><p className="text-sm text-muted-foreground">{label}</p></div>)}
        </div>
        {!isFinalTerm && atRiskWithoutRecordCount > 0 && <div className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><div><p className="font-semibold">{atRiskWithoutRecordCount} {atRiskWithoutRecordCount === 1 ? "estudante em risco ainda não possui" : "estudantes em risco ainda não possuem"} registro pedagógico.</p><p className="mt-1 text-sm opacity-80">Isso é apenas um aviso e não bloqueia a conclusão.</p></div></div>}
        {initialData.participants.length < 1 ? <div className="flex gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><p>Adicione pelo menos um participante antes de concluir a turma.</p></div> : <p className="text-sm text-muted-foreground">{initialData.participants.length} {initialData.participants.length === 1 ? "participante registrado" : "participantes registrados"} nesta turma.</p>}
        {actionError && <div className="flex items-center gap-2 rounded-xl bg-destructive/10 p-3 text-sm text-destructive"><AlertCircle className="h-4 w-4 shrink-0" />{actionError}</div>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={completing}>Cancelar</AlertDialogCancel>
          {initialData.participants.length < 1 ? <Button type="button" onClick={() => { setCompletionDialogOpen(false); setActiveTab("participants"); }}>Ir para participantes</Button> : <Button type="button" disabled={completing || hasPendingSaves} onClick={() => void completeClass()}>{completing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}{completing ? "Concluindo" : "Confirmar conclusão"}</Button>}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <AlertDialog open={autoApproveDialogOpen} onOpenChange={(open) => { if (!autoApproving) setAutoApproveDialogOpen(open); }}>
      <AlertDialogContent className="sm:max-w-xl">
        <AlertDialogHeader>
          <AlertDialogTitle>Aprovar automaticamente quem precisa de até 2,0 pontos?</AlertDialogTitle>
          <AlertDialogDescription>
            Todas as disciplinas em recuperação final com soma anual a partir de 22,0 pontos (faltando até 2,0 pontos para 24,0) serão marcadas como <strong>Aprovado (Conselho)</strong> e incluídas no Relatório de Ajustes de Nota. Reprovados por frequência, desistentes e transferidos não são alterados.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {autoApproveCandidates.length > 0 ? (
          <div className="space-y-2">
            <p className="text-sm font-medium text-foreground">
              {autoApproveSubjectCount} {autoApproveSubjectCount === 1 ? "disciplina" : "disciplinas"} de {autoApproveCandidates.length} {autoApproveCandidates.length === 1 ? "estudante" : "estudantes"} na turma {initialData.class.display_name}:
            </p>
            <div className="max-h-64 space-y-2 overflow-y-auto rounded-xl border bg-muted/20 p-3">
              {autoApproveCandidates.map((student) => (
                <div key={student.enrollmentId} className="rounded-lg border bg-background px-3 py-2 text-sm">
                  <p className="font-semibold text-foreground">{student.studentName}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {student.subjects.map((subject) => (
                      <Badge key={subject.subjectId} variant="outline" className="border-emerald-300 bg-emerald-50 text-xs font-normal text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">
                        {shortSubjectName(subject.subjectName)} · {subject.accumulatedPoints.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 })} pts (falta {subject.missingPoints.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 })})
                      </Badge>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">Você pode desmarcar qualquer disciplina individualmente depois, se necessário.</p>
          </div>
        ) : (
          <p className="rounded-xl border bg-muted/30 p-3 text-sm text-muted-foreground">
            Não há disciplinas em recuperação final precisando de até 2,0 pontos nesta turma.
          </p>
        )}
        {actionError && <div className="flex items-center gap-2 rounded-xl bg-destructive/10 p-3 text-sm text-destructive"><AlertCircle className="h-4 w-4 shrink-0" />{actionError}</div>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={autoApproving}>Cancelar</AlertDialogCancel>
          <Button
            type="button"
            disabled={autoApproving || hasPendingSaves || autoApproveSubjectCount === 0}
            onClick={() => void applyAutoApproveCloseGrades()}
            className="bg-emerald-600 text-white hover:bg-emerald-700"
          >
            {autoApproving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
            {autoApproving ? "Aplicando" : `Confirmar aprovação (${autoApproveSubjectCount})`}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <div className="mb-5 flex flex-wrap items-start justify-between gap-4"><div><Button variant="ghost" asChild className="mb-2 -ml-3"><Link href={`/hub/conselhos/${councilId}`}><ArrowLeft className="h-4 w-4" />Voltar ao conselho</Link></Button><div className="flex items-center gap-3"><h1 className="text-2xl font-bold">Turma {initialData.class.display_name}</h1><Badge variant="secondary" className={classStatusBadgeClass(initialData.class.status)}>{classStatusLabel(initialData.class.status)}</Badge>{isFinalTerm && <Badge variant="outline" className="border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200">Conselho Final · 4º bim.</Badge>}</div><p className="mt-1 text-sm text-muted-foreground">{initialData.class.official_code} · {initialData.students.length} estudantes</p></div><div className="flex flex-wrap gap-2"><DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline"><Printer className="h-4 w-4" />Relatórios<ChevronDown className="h-4 w-4 opacity-70" /></Button></DropdownMenuTrigger><DropdownMenuContent className="w-72"><DropdownMenuItem asChild><Link href={`/hub/conselhos/${councilId}/turmas/${classId}/imprimir`} className="items-start"><Printer className="mt-0.5 h-4 w-4 text-muted-foreground" /><div className="min-w-0"><p className="font-medium leading-tight">{isFinalTerm ? "Relatório de decisões" : "Imprimir resumo"}</p><p className="mt-0.5 text-xs text-muted-foreground">{isFinalTerm ? "Resumo e deliberações da turma" : "Resumo pedagógico da turma"}</p></div></Link></DropdownMenuItem>{isFinalTerm && <><DropdownMenuItem asChild><Link href={`/hub/conselhos/${councilId}/turmas/${classId}/fluxo/imprimir`} className="items-start"><BarChart3 className="mt-0.5 h-4 w-4 text-muted-foreground" /><div className="min-w-0"><p className="font-medium leading-tight">Relatório de fluxo</p><p className="mt-0.5 text-xs text-muted-foreground">Risco de retenção e efetivamente reprovados</p></div></Link></DropdownMenuItem><DropdownMenuItem asChild><Link href={`/hub/conselhos/${councilId}/turmas/${classId}/divulgacao/imprimir`} className="items-start"><Megaphone className="mt-0.5 h-4 w-4 text-muted-foreground" /><div className="min-w-0"><p className="font-medium leading-tight">Divulgação alunos</p><p className="mt-0.5 text-xs text-muted-foreground">Lista ou matriz de finais e reprovados</p></div></Link></DropdownMenuItem><DropdownMenuItem asChild><Link href={`/hub/conselhos/${councilId}/turmas/${classId}/divulgacao-professores/imprimir`} className="items-start"><GraduationCap className="mt-0.5 h-4 w-4 text-muted-foreground" /><div className="min-w-0"><p className="font-medium leading-tight">Divulgação professores</p><p className="mt-0.5 text-xs text-muted-foreground">Finais e reprovados por disciplina</p></div></Link></DropdownMenuItem><DropdownMenuItem asChild><Link href={`/hub/conselhos/${councilId}/turmas/${classId}/ajustes/imprimir`} className="items-start justify-between"><div className="flex items-start gap-2.5"><ClipboardList className="mt-0.5 h-4 w-4 text-muted-foreground" /><div className="min-w-0"><p className="font-medium leading-tight">Ajustes de nota</p><p className="mt-0.5 text-xs text-muted-foreground">Ajustes e finais liberadas no SIGEduc</p></div></div>{finalSummary && finalSummary.totalAdjustments > 0 ? <Badge variant="secondary" className="ml-2 shrink-0 px-1.5 py-0 text-xs tabular-nums">{finalSummary.totalAdjustments}</Badge> : null}</Link></DropdownMenuItem></>}<DropdownMenuSeparator />{hasPendingSaves ? <DropdownMenuItem disabled className="items-start"><Loader2 className="mt-0.5 h-4 w-4 animate-spin text-muted-foreground" /><div className="min-w-0"><p className="font-medium leading-tight">Salvando alterações</p><p className="mt-0.5 text-xs text-muted-foreground">Aguarde antes de imprimir os estudantes</p></div></DropdownMenuItem> : <DropdownMenuItem asChild><Link href={`/hub/conselhos/${councilId}/turmas/${classId}/estudantes/imprimir`} className="items-start"><UserRound className="mt-0.5 h-4 w-4 text-muted-foreground" /><div className="min-w-0"><p className="font-medium leading-tight">Imprimir estudantes</p><p className="mt-0.5 text-xs text-muted-foreground">Fichas individuais de resultados</p></div></Link></DropdownMenuItem>}</DropdownMenuContent></DropdownMenu>{isFinalTerm && !initialData.readOnly && <Button type="button" variant="outline" onClick={() => setAutoApproveDialogOpen(true)} disabled={autoApproving || hasPendingSaves || autoApproveSubjectCount === 0} title={autoApproveSubjectCount === 0 ? "Nenhuma disciplina na final faltando até 2,0 pontos nesta turma." : `Marcar automaticamente ${autoApproveSubjectCount} ${autoApproveSubjectCount === 1 ? "disciplina" : "disciplinas"} em final com 22,0+ pontos como aprovada`} className={autoApproveSubjectCount > 0 ? "border-emerald-300 bg-emerald-50/70 text-emerald-900 hover:bg-emerald-100/80 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200 dark:hover:bg-emerald-950/70" : ""}><Wand2 className="h-4 w-4" />Aprovar ≤ 2 pts{autoApproveSubjectCount > 0 && <Badge variant="secondary" className="ml-0.5 bg-emerald-600 px-1.5 py-0 text-[11px] text-white tabular-nums">{autoApproveSubjectCount}</Badge>}</Button>}{!initialData.readOnly && <Button onClick={() => setCompletionDialogOpen(true)} disabled={completing || hasPendingSaves} title={hasPendingSaves ? "Aguarde o salvamento das alterações antes de concluir." : undefined}>{completing || hasPendingSaves ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}{completing ? "Concluindo" : hasPendingSaves ? "Salvando alterações" : "Concluir turma"}</Button>}{initialData.class.status === "completed" && initialData.council.status !== "completed" && <Button variant="outline" onClick={reopenClass} disabled={reopening}><RotateCcw className={`h-4 w-4 ${reopening ? "animate-spin" : ""}`} />{reopening ? "Reabrindo" : "Reabrir turma"}</Button>}{initialData.class.status === "completed" && initialData.nextClass && <Button onClick={goToNextClass}><ArrowRight className="h-4 w-4" />Próxima turma</Button>}</div></div>
    {isFinalTerm && finalSummary && <FinalSummaryStrip summary={finalSummary} schoolFlowSummary={schoolFlowSummary} isThirdGrade={isThirdGrade} canEditSettings={initialData.council.status !== "completed"} savingSettings={savingCouncilSettings} onSaveTarget={(next) => updateCouncilSetting({ flowTargetRate: next })} />}
    {actionError && <div className="mb-4 flex items-center gap-2 rounded-xl bg-destructive/10 p-3 text-sm text-destructive"><AlertCircle className="h-4 w-4" />{actionError}</div>}{initialData.readOnly && <div className="mb-4 flex items-center gap-2 rounded-xl border bg-muted/60 p-3 text-sm"><CheckCircle2 className="h-4 w-4" /><span><strong>Reunião concluída.</strong> {isFinalTerm ? "As deliberações e ajustes estão protegidos." : "As anotações pedagógicas estão protegidas; o status, responsável, prazo e retorno das intervenções continuam editáveis."}{initialData.council.status !== "completed" ? " Reabra a turma somente para corrigir os registros da reunião." : ""}</span></div>}
    <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as WorkspaceTab)}>
      <TabsList className="mx-auto mb-5 flex h-auto w-full max-w-5xl justify-start gap-1.5 overflow-x-auto overflow-y-hidden rounded-2xl border border-border/60 bg-muted/70 p-2 shadow-inner">
        {workspaceTabs.map(({ value, label, icon: Icon }) => (
          <TabsTrigger
            key={value}
            value={value}
            className="relative z-0 h-12 min-w-max flex-1 rounded-lg px-5 text-[15px] text-muted-foreground transition-colors duration-200 hover:bg-background/50 hover:text-foreground data-[state=active]:bg-transparent data-[state=active]:text-primary data-[state=active]:shadow-none dark:data-[state=active]:bg-transparent"
          >
            {activeTab === value && (
              <motion.span
                layoutId={`class-workspace-tab-${classId}`}
                className="absolute inset-0 -z-10 rounded-lg border border-border/70 bg-white shadow-sm dark:bg-card"
                transition={{ type: "spring", stiffness: 420, damping: 34 }}
              />
            )}
            <Icon className="h-[18px] w-[18px]" />
            <span>{label}</span>
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value="students" className="data-[state=active]:animate-in data-[state=active]:fade-in-0 data-[state=active]:slide-in-from-bottom-1 data-[state=active]:duration-300"><div className="grid min-h-[680px] overflow-visible rounded-2xl border bg-white lg:grid-cols-[360px_minmax(0,1fr)] dark:bg-card"><aside className="flex flex-col border-b lg:border-b-0 lg:border-r">{isFinalTerm ? <div className="shrink-0 space-y-2 border-b p-3"><div className="flex items-center gap-1.5"><button type="button" onClick={() => setFinalDeliberationOnly((v) => !v)} className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-medium transition ${finalDeliberationOnly ? "border-primary bg-primary text-primary-foreground" : "bg-muted/40 text-foreground hover:bg-muted"}`}>Deliberação<span className={`rounded-full px-1 text-[10px] tabular-nums ${finalDeliberationOnly ? "bg-primary-foreground/20" : "bg-background"}`}>{finalSummary?.forDeliberationCount ?? 0}</span></button><button type="button" onClick={() => setFinalCertaintyFilter((current) => (current === "undefined" ? "all" : "undefined"))} className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-medium transition ${finalCertaintyFilter === "undefined" ? "border-amber-500 bg-amber-500 text-white" : "border-dashed bg-background text-muted-foreground hover:bg-muted hover:text-foreground"}`}><HelpCircle className="h-3 w-3" />Indefinido</button><button type="button" onClick={() => setShowMoreFinalFilters((v) => !v)} aria-expanded={showMoreFinalFilters} className={`ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-medium transition ${showMoreFinalFilters || extraActiveFinalFilterCount > 0 ? "border-primary/40 bg-primary/10 text-primary" : "bg-background text-muted-foreground hover:bg-muted hover:text-foreground"}`}><SlidersHorizontal className="h-3 w-3" /><span>Mais</span>{extraActiveFinalFilterCount > 0 && <span className="rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground tabular-nums">{extraActiveFinalFilterCount}</span>}<ChevronDown className={`h-3 w-3 transition-transform ${showMoreFinalFilters ? "rotate-180" : ""}`} /></button></div><AnimatePresence initial={false}>{showMoreFinalFilters && <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.16, ease: "easeOut" }} className="overflow-hidden"><div className="space-y-1.5 border-t pt-2"><div className="flex flex-wrap gap-1.5">{(isThirdGrade ? (["approved", "failed_grade", "no_result", "dropout", "transferred"] as FinalStudentStatus[]) : (["approved", "partial_progression", "failed_grade", "failed_attendance", "no_result", "dropout", "transferred"] as FinalStudentStatus[])).map((status) => { const active = finalStatusFilters.includes(status); const label = status === "partial_progression" ? "Prog. parcial" : status === "failed_grade" ? (isThirdGrade ? "Reprovado" : "Repr. nota") : status === "failed_attendance" ? "Repr. freq." : status === "no_result" ? "Sem result." : finalStatusLabel(status, initialData.class.grade_level); return <button key={status} type="button" onClick={() => toggleFinalStatusFilter(status)} className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition ${active ? "border-primary bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:bg-muted hover:text-foreground"}`}>{label}</button>; })}</div><div className="flex flex-wrap gap-1.5"><button type="button" onClick={() => setFinalCertaintyFilter((current) => (current === "defined" ? "all" : "defined"))} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition ${finalCertaintyFilter === "defined" ? "border-emerald-600 bg-emerald-600 text-white" : "bg-background text-muted-foreground hover:bg-muted"}`}><CheckCircle2 className="h-3 w-3" />Definido</button><button type="button" onClick={() => setFinalAdjustmentOnly((v) => !v)} className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition ${finalAdjustmentOnly ? "border-sky-600 bg-sky-600 text-white" : "bg-background text-muted-foreground hover:bg-muted"}`}>Com ajuste</button><button type="button" onClick={() => setFinalMissingGradeOnly((v) => !v)} className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition ${finalMissingGradeOnly ? "border-slate-700 bg-slate-700 text-white" : "bg-background text-muted-foreground hover:bg-muted"}`}>Nota pendente</button><button type="button" onClick={() => setFinalDiscussedOnly((v) => !v)} className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition ${finalDiscussedOnly ? "border-primary bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:bg-muted"}`}>Discutidos</button></div></div></motion.div>}</AnimatePresence><div className="flex items-center gap-2"><Select value={finalExamSubjectFilter} onValueChange={setFinalExamSubjectFilter}><SelectTrigger aria-label="Filtrar por disciplina em recuperação final" className={`h-8 w-full text-xs ${finalExamSubjectFilter !== "all" ? "border-amber-400 bg-amber-50/70 font-medium text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200" : ""}`}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Rec. final: todas as disciplinas</SelectItem>{finalExamSubjectOptions.map((option) => <SelectItem key={option.subjectId} value={option.subjectId}>{shortSubjectName(option.subjectName)} ({option.count})</SelectItem>)}</SelectContent></Select></div><div className="flex items-center gap-2"><Select value={studentOrder} onValueChange={(value) => setStudentOrder(value as "priority" | "report")}><SelectTrigger aria-label="Ordenar estudantes" className="h-8 w-full text-xs"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="priority">Prioridade de deliberação</SelectItem><SelectItem value="report">Ordem do relatório (SIGEduc)</SelectItem></SelectContent></Select>{hasActiveFinalFilters && <button type="button" onClick={clearFinalFilters} className="shrink-0 text-xs font-medium text-muted-foreground hover:text-foreground">Limpar ({students.length})</button>}</div></div> : <div className="grid shrink-0 gap-2 border-b p-3"><Select value={filter} onValueChange={setFilter}><SelectTrigger aria-label="Filtrar estudantes"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todos os estudantes</SelectItem><SelectItem value="monitoring">Em monitoramento</SelectItem><SelectItem value="risk">Em risco</SelectItem><SelectItem value="attendance">Baixa frequência</SelectItem><SelectItem value="infrequent">Infrequentes</SelectItem><SelectItem value="dropout">Desistentes</SelectItem><SelectItem value="transferred">Transferidos</SelectItem><SelectItem value="worsened">Pioraram</SelectItem><SelectItem value="discussed">Discutidos</SelectItem><SelectItem value="intervention">Com intervenção</SelectItem></SelectContent></Select><Select value={studentOrder} onValueChange={(value) => setStudentOrder(value as "priority" | "report")}><SelectTrigger aria-label="Ordenar estudantes"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="priority">Prioridade pedagógica</SelectItem><SelectItem value="report">Ordem do relatório (SIGEduc)</SelectItem></SelectContent></Select></div>}<TooltipProvider delayDuration={550}><div className="lg:relative lg:min-h-[420px] lg:flex-1"><div className="max-h-[420px] overflow-y-auto p-2 lg:absolute lg:inset-0 lg:max-h-none">{students.map((student) => { const finalEval = isFinalTerm ? finalEvaluationsByEnrollment.get(student.enrollmentId) : null; const isSelected = selected?.enrollmentId === student.enrollmentId; return <div key={student.enrollmentId} className={`mb-1 flex w-full items-center rounded-xl transition ${isSelected ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}><button onClick={() => void chooseStudent(student.enrollmentId)} className="min-w-0 flex-1 p-3 text-left"><div className="flex items-start justify-between gap-2"><span className="min-w-0"><span className="flex min-w-0 items-center gap-1.5 text-sm font-medium leading-tight"><span className="truncate">{student.name}</span>{!isFinalTerm && student.alerts.evolution === "worsened" && <Tooltip><TooltipTrigger asChild><span aria-label={`${student.name} piorou em relação ao bimestre anterior`} className={`shrink-0 ${isSelected ? "text-primary-foreground" : "text-rose-600 dark:text-rose-400"}`}><TrendingDown className="h-4 w-4" /></span></TooltipTrigger><TooltipContent side="top" className="max-w-72">Passou de {student.alerts.previousLowGradeCount ?? 0} para {student.alerts.currentLowGradeCount} disciplinas fora do ritmo esperado.</TooltipContent></Tooltip>}</span>{isFinalTerm && finalEval ? <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs"><span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium ${isSelected ? "bg-primary-foreground/15 text-primary-foreground" : finalEval.status === "approved" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300" : finalEval.status === "partial_progression" ? "bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200" : finalEval.status === "no_result" ? "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200" : finalEval.status === "transferred" ? "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300" : "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"} ${finalEval.certainty === "undefined" ? "border border-dashed border-current/50" : ""}`}>{finalEval.certainty === "undefined" ? <HelpCircle className="h-3 w-3 shrink-0" /> : <CheckCircle2 className="h-3 w-3 shrink-0" />}{finalStatusLabel(finalEval.status, finalEval.gradeLevel)}{finalEval.certainty === "undefined" && finalEval.hasHardFinal && <AlertTriangle className="h-3 w-3 shrink-0" />}</span>{(finalEval.adjustmentSubjects.length + finalEval.allowedFinalExamSubjects.length) > 0 && <span className={`text-[11px] ${isSelected ? "text-primary-foreground/80" : "text-sky-700 dark:text-sky-400"}`}>{finalEval.adjustmentSubjects.length + finalEval.allowedFinalExamSubjects.length} aj.</span>}</span> : drafts[student.enrollmentId]?.attendanceSituation !== "regular" && <span className={`mt-1 block text-sm font-semibold ${isSelected ? "text-primary-foreground/80" : drafts[student.enrollmentId]?.attendanceSituation === "dropout" ? "text-rose-600 dark:text-rose-400" : drafts[student.enrollmentId]?.attendanceSituation === "transferred" ? "text-sky-700 dark:text-sky-400" : "text-amber-700 dark:text-amber-400"}`}>{STUDENT_SITUATION_LABELS[drafts[student.enrollmentId]?.attendanceSituation ?? "regular"]}</span>}</span>{drafts[student.enrollmentId]?.discussed && <Check className="h-4 w-4 shrink-0" />}</div></button>{!isFinalTerm && student.alerts.atRisk && <Tooltip><TooltipTrigger asChild><button type="button" aria-label={`Ver risco de ${student.name}`} className={`mr-2 grid h-8 w-8 shrink-0 place-items-center rounded-full outline-none transition focus-visible:ring-2 focus-visible:ring-ring ${isSelected ? "text-primary-foreground hover:bg-primary-foreground/10" : "text-rose-600 hover:bg-rose-100 dark:text-rose-400 dark:hover:bg-rose-950"}`}><CircleAlert className="h-5 w-5" /></button></TooltipTrigger><TooltipContent side="right" sideOffset={8} className="max-w-80 p-3"><p className="mb-1 font-semibold">Risco identificado</p><ul className="space-y-1">{student.alerts.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul></TooltipContent></Tooltip>}</div>; })}</div></div></TooltipProvider></aside>{selected ? (isFinalTerm && finalEvaluationsByEnrollment.get(selected.enrollmentId) ? <FinalStudentPanel student={selected} evaluation={finalEvaluationsByEnrollment.get(selected.enrollmentId)!} considerItineraries={considerItineraries} className={initialData.class.display_name} draft={drafts[selected.enrollmentId]} readOnly={initialData.readOnly} state={saveState[selected.enrollmentId] ?? "idle"} updateDraft={updateDraft} retry={() => void saveStudent(selected.enrollmentId)} previous={selectedIndex > 0 ? () => void chooseStudent(students[selectedIndex - 1].enrollmentId) : undefined} next={selectedIndex >= 0 && selectedIndex < students.length - 1 ? () => void chooseStudent(students[selectedIndex + 1].enrollmentId) : undefined} councilId={councilId} classId={classId} /> : <StudentPanel student={selected} interventions={studentInterventions[selected.enrollmentId] ?? selected.interventions} setInterventions={(update) => updateStudentInterventions(selected.enrollmentId, update)} setOperationPending={setOperationPending} className={initialData.class.display_name} draft={drafts[selected.enrollmentId]} readOnly={initialData.readOnly} term={initialData.council.term} state={saveState[selected.enrollmentId] ?? "idle"} updateDraft={updateDraft} retry={() => void saveStudent(selected.enrollmentId)} previous={selectedIndex > 0 ? () => void chooseStudent(students[selectedIndex - 1].enrollmentId) : undefined} next={selectedIndex >= 0 && selectedIndex < students.length - 1 ? () => void chooseStudent(students[selectedIndex + 1].enrollmentId) : undefined} councilId={councilId} classId={classId} />) : <div className="grid place-items-center p-10 text-sm text-muted-foreground">Nenhum estudante neste filtro.</div>}</div></TabsContent>
      <TabsContent forceMount value="class" className="data-[state=inactive]:hidden data-[state=active]:animate-in data-[state=active]:fade-in-0 data-[state=active]:slide-in-from-bottom-1 data-[state=active]:duration-300">{isFinalTerm ? <FinalClassAnalysisEditor data={initialData} councilId={councilId} classId={classId} setOperationPending={setOperationPending} /> : <CollectiveEditor data={initialData} councilId={councilId} classId={classId} setOperationPending={setOperationPending} onInterventionCountChange={setClassInterventionCount} />}</TabsContent>
      <TabsContent value="occurrences" className="data-[state=active]:animate-in data-[state=active]:fade-in-0 data-[state=active]:slide-in-from-bottom-1 data-[state=active]:duration-300"><ClassOccurrencesPanel councilId={councilId} classId={classId} active={activeTab === "occurrences"} /></TabsContent>
      <TabsContent value="participants" className="data-[state=active]:animate-in data-[state=active]:fade-in-0 data-[state=active]:slide-in-from-bottom-1 data-[state=active]:duration-300"><ParticipantsEditor data={initialData} councilId={councilId} classId={classId} reload={reload} setOperationPending={setOperationPending} /></TabsContent>
      <TabsContent value="views" className="data-[state=active]:animate-in data-[state=active]:fade-in-0 data-[state=active]:slide-in-from-bottom-1 data-[state=active]:duration-300">{isFinalTerm && finalSummary ? <FinalClassVisualizations summary={finalSummary} evaluations={[...finalEvaluationsByEnrollment.values()]} isThirdGrade={isThirdGrade} /> : <ClassVisualizations data={initialData} />}</TabsContent>
    </Tabs>
  </main>;
}

function SaveIndicator({ state, retry }: { state: SaveState; retry: () => void }) {
  if (state === "saving") return <span className="flex items-center gap-1 text-sm text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" />Salvando</span>;
  if (state === "saved") return <span className="flex items-center gap-1 text-sm text-emerald-700"><Check className="h-3 w-3" />Salvo</span>;
  if (state === "error") return <button onClick={retry} className="flex items-center gap-1 text-sm text-destructive"><AlertCircle className="h-3 w-3" />Erro ao salvar · tentar novamente</button>;
  return null;
}

function BehaviorOption({ label, behavior, disabled, onToggle, onDescriptionChange }: { label: string; behavior: Behavior | undefined; disabled: boolean; onToggle: (checked: boolean) => void; onDescriptionChange: (value: string) => void }) {
  return <motion.div layout transition={{ layout: { duration: 0.22, ease: "easeOut" } }} className="overflow-hidden rounded-lg border p-3">
    <label className="flex items-center gap-2 text-sm"><Checkbox disabled={disabled} checked={Boolean(behavior)} onCheckedChange={(value) => onToggle(value === true)} />{label}</label>
    <AnimatePresence initial={false}>
      {behavior && <motion.div key="context" initial={{ height: 0, marginTop: 0, opacity: 0 }} animate={{ height: "auto", marginTop: 8, opacity: 1 }} exit={{ height: 0, marginTop: 0, opacity: 0 }} transition={{ duration: 0.2, ease: "easeOut" }}><Input disabled={disabled} placeholder="Contexto opcional" value={behavior.description ?? ""} onChange={(event) => onDescriptionChange(event.target.value)} /></motion.div>}
    </AnimatePresence>
  </motion.div>;
}

function StudentPanel({ student, interventions, setInterventions, setOperationPending, className, draft, readOnly, term, state, updateDraft, retry, previous, next, councilId, classId }: { student: Student; interventions: Intervention[]; setInterventions: (update: (current: Intervention[]) => Intervention[]) => void; setOperationPending: (operation: string, pending: boolean) => void; className: string; draft: StudentDraft; readOnly: boolean; term: number; state: SaveState; updateDraft: (patch: Partial<StudentDraft>) => void; retry: () => void; previous?: () => void; next?: () => void; councilId: string; classId: string }) {
  const [description, setDescription] = useState(""); const [responsible, setResponsible] = useState(""); const [dueDate, setDueDate] = useState(""); const [creating, setCreating] = useState(false); const [error, setError] = useState(""); const [showInterventionSuggestions, setShowInterventionSuggestions] = useState(false);
  const [showInterventionForm, setShowInterventionForm] = useState(interventions.length === 0);
  const [expandedInterventionIds, setExpandedInterventionIds] = useState<Set<string>>(() => new Set());
  const pendingInterventionIdsRef = useRef(new Set<string>());
  const [pendingInterventionIds, setPendingInterventionIds] = useState<Set<string>>(() => new Set());
  const identitySentinelRef = useRef<HTMLDivElement>(null);
  const [identityIsFloating, setIdentityIsFloating] = useState(false);
  useEffect(() => {
    const sentinel = identitySentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(([entry]) => setIdentityIsFloating(!entry.isIntersecting), { rootMargin: "-96px 0px 0px 0px" });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [student.enrollmentId]);
  useEffect(() => {
    setDescription(""); setResponsible(""); setDueDate(""); setError(""); setShowInterventionSuggestions(false);
    setShowInterventionForm(interventions.length === 0); setExpandedInterventionIds(new Set());
    // Reinitialize the student-specific editor only when navigating to another student.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [student.enrollmentId]);
  const visibleTerms = Array.from({ length: term }, (_, index) => index + 1);
  const subjectRows = [...new Map(student.results.map((item) => [item.subject_id, { subjectId: item.subject_id, subjectName: item.subjectName }])).values()]
    .sort((a, b) => a.subjectName.localeCompare(b.subjectName, "pt-BR"));
  async function addIntervention() {
    const submitted = { description: description.trim(), responsible, dueDate };
    if (!submitted.description) return;
    const optimisticId = `optimistic-${crypto.randomUUID()}`;
    const operationId = `student-intervention-create-${optimisticId}`;
    const optimisticIntervention: Intervention = { id: optimisticId, description: submitted.description, responsible_name: responsible.trim() || null, due_date: dueDate || null, status: "pending", outcome: null, cancellation_reason: null, optimistic: true };
    setOperationPending(operationId, true); setCreating(true); setError(""); setInterventions((current) => [...current, optimisticIntervention]); setDescription(""); setResponsible(""); setDueDate(""); setShowInterventionSuggestions(false); setShowInterventionForm(false);
    try {
      const created = await councilFetch<Intervention>(`/api/class-councils/${councilId}/classes/${classId}/interventions`, { method: "POST", body: JSON.stringify({ enrollmentId: student.enrollmentId, description: submitted.description, responsibleName: submitted.responsible, dueDate: submitted.dueDate }) });
      setInterventions((current) => current.map((item) => item.id === optimisticId ? created : item));
      updateDraft({ discussed: true });
    } catch (err) {
      setInterventions((current) => current.filter((item) => item.id !== optimisticId));
      setDescription((current) => current || submitted.description); setResponsible((current) => current || submitted.responsible); setDueDate((current) => current || submitted.dueDate); setShowInterventionForm(true);
      setError(err instanceof Error ? err.message : "Falha ao criar.");
    } finally { setCreating(false); setOperationPending(operationId, false); }
  }
  async function patchIntervention(id: string, payload: InterventionPatch) {
    if (pendingInterventionIdsRef.current.has(id)) return;
    const previous = interventions.find((item) => item.id === id);
    if (!previous || previous.optimistic) return;
    const operationId = `student-intervention-update-${id}`;
    setOperationPending(operationId, true); pendingInterventionIdsRef.current.add(id); setPendingInterventionIds(new Set(pendingInterventionIdsRef.current)); setError("");
    setInterventions((current) => current.map((item) => item.id === id ? applyInterventionPatch(item, payload) : item));
    try {
      const updated = await councilFetch<Intervention>(`/api/class-councils/${councilId}/interventions/${id}`, { method: "PATCH", body: JSON.stringify(payload) });
      setInterventions((current) => current.map((item) => item.id === id ? updated : item));
    } catch (err) {
      setInterventions((current) => current.map((item) => item.id === id ? previous : item));
      setError(err instanceof Error ? err.message : "Falha ao atualizar a intervenção.");
    } finally {
      pendingInterventionIdsRef.current.delete(id); setPendingInterventionIds(new Set(pendingInterventionIdsRef.current)); setOperationPending(operationId, false);
    }
  }
  function toggleBehavior(category: BehaviorCategory, checked: boolean) { updateDraft({ behaviors: checked ? [...draft.behaviors, { category, description: null }] : draft.behaviors.filter((item) => item.category !== category) }); }
  function toggleInterventionDetails(id: string) { setExpandedInterventionIds((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; }); }
  function closeInterventionForm() { setDescription(""); setResponsible(""); setDueDate(""); setShowInterventionSuggestions(false); setShowInterventionForm(false); }
  const behaviorEntries = Object.entries(BEHAVIOR_LABELS) as Array<[BehaviorCategory, string]>;
  const behaviorColumnBreak = Math.ceil(behaviorEntries.length / 2);
  const behaviorColumns = [behaviorEntries.slice(0, behaviorColumnBreak), behaviorEntries.slice(behaviorColumnBreak)];
  const currentTermSubjectResults = subjectRows.map((subject) => ({
    ...subject,
    result: student.results.find((item) => item.subject_id === subject.subjectId && item.term === term),
  }));
  const lowGradeSubjects = currentTermSubjectResults.filter((item) => typeof item.result?.grade === "number" && item.result.grade < 6);
  const numericGradeCount = currentTermSubjectResults.filter((item) => typeof item.result?.grade === "number").length;
  const enrollmentStatusNormalized = student.enrollmentStatus?.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("pt-BR");
  const hasExceptionalEnrollmentStatus = Boolean(student.enrollmentStatus?.trim()) && enrollmentStatusNormalized !== "matriculado";
  const printBlocked = state === "saving" || state === "error";
  const isUnderMonitoring = !student.alerts.atRisk && (student.alerts.academicStatus === "monitoring" || student.alerts.attendanceStatus === "attention");
  return <article className="min-w-0 p-4 sm:p-6"><div ref={identitySentinelRef} className="h-px" aria-hidden="true" /><div className="relative sticky top-20 z-20 mb-5">{identityIsFloating && <div aria-hidden="true" className="pointer-events-none absolute -left-px -right-px top-1/2 z-0 h-20 -translate-y-full bg-gradient-to-b from-background/80 via-background/95 to-background dark:hidden" />}<div className={`relative z-10 flex flex-wrap items-start justify-between gap-3 transition-all duration-200 ${identityIsFloating ? "rounded-xl border bg-background p-3 shadow-lg dark:bg-card" : "bg-transparent"}`}><div><div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-bold">{student.name}</h2>{student.isPcd && <Badge variant="secondary" className="border-blue-200 bg-blue-100 text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-300">PCD</Badge>}</div><p className="text-sm text-muted-foreground">Matrícula {student.enrollmentNumber} · Frequência {student.attendanceRate === null ? "não informada" : `${student.attendanceRate}%`} · Raça/cor: {student.raceColor?.trim() || "não informada"}</p></div><div className="flex items-center gap-2"><SaveIndicator state={state} retry={retry} />{printBlocked ? <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" disabled aria-label="Aguarde o salvamento para imprimir este estudante" title={state === "error" ? "Corrija o erro de salvamento antes de imprimir." : "Aguarde o salvamento antes de imprimir."}><Printer className="h-4 w-4" /></Button> : <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-foreground" asChild><Link href={`/hub/conselhos/${councilId}/turmas/${classId}/estudantes/imprimir?student=${encodeURIComponent(student.enrollmentId)}`} aria-label={`Imprimir resultados de ${student.name}`} title={`Imprimir resultados de ${student.name}`}><Printer className="h-4 w-4" /></Link></Button>}<Badge variant="outline" className="max-w-40 truncate px-3 py-1 text-sm font-semibold" title={className}>{className}</Badge><Button variant="outline" size="icon" disabled={!previous} onClick={previous}><ChevronLeft className="h-4 w-4" /></Button><Button variant="outline" size="icon" disabled={!next} onClick={next}><ChevronRight className="h-4 w-4" /></Button></div></div></div>
    {student.alerts.atRisk ? <section className="mb-5 rounded-xl border border-rose-200 bg-rose-50/60 p-4 dark:border-rose-900 dark:bg-rose-950/25"><h3 className="flex items-center gap-2 text-sm font-semibold"><CircleAlert className="h-4 w-4 text-rose-600 dark:text-rose-400" />Risco identificado</h3><ul className="mt-2 space-y-1 text-sm text-rose-800 dark:text-rose-200">{student.alerts.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul></section> : <section className="mb-5 rounded-xl border border-blue-200/70 bg-blue-50/50 p-4 dark:border-blue-900 dark:bg-blue-950/20"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="flex items-center gap-2 text-sm font-semibold"><BookOpenCheck className="h-4 w-4 text-blue-700 dark:text-blue-300" />Resumo acadêmico</h3><p className="mt-1 text-sm text-muted-foreground">{isUnderMonitoring ? "Há pontos para acompanhamento, mas o estudante não atende aos critérios de risco." : "O estudante está dentro dos critérios normais de acompanhamento."}</p></div><Badge variant="outline" className="border-blue-200 bg-background/70 text-blue-800 dark:border-blue-800 dark:text-blue-200">{student.alerts.offPaceSubjectCount} {student.alerts.offPaceSubjectCount === 1 ? "disciplina" : "disciplinas"} fora do ritmo</Badge></div><div className="mt-3 grid gap-2 text-sm sm:grid-cols-2"><p className="flex items-start gap-2">{student.alerts.evolution === "worsened" ? <TrendingDown className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" /> : student.alerts.evolution === "improved" ? <ArrowUp className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" /> : student.alerts.evolution === "stable" ? <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" /> : <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}{student.alerts.evolution === "worsened" ? `Piorou: passou de ${student.alerts.previousLowGradeCount} para ${student.alerts.offPaceSubjectCount} disciplinas fora do ritmo.` : student.alerts.evolution === "improved" ? `Melhorou: passou de ${student.alerts.previousLowGradeCount} para ${student.alerts.offPaceSubjectCount} disciplinas fora do ritmo.` : student.alerts.evolution === "stable" ? `Manteve ${student.alerts.offPaceSubjectCount} ${student.alerts.offPaceSubjectCount === 1 ? "disciplina" : "disciplinas"} fora do ritmo.` : "Sem bimestre anterior disponível para comparação."}</p><p className="flex items-start gap-2"><BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />Notas numéricas disponíveis em {numericGradeCount} de {currentTermSubjectResults.length} disciplinas.</p></div>{hasExceptionalEnrollmentStatus && <p className="mt-3 border-t border-blue-200/70 pt-2 text-sm text-muted-foreground dark:border-blue-900">Situação da matrícula: <strong className="text-foreground">{student.enrollmentStatus}</strong></p>}</section>}
    {student.alerts.reasons.length > 0 && <section className="-mt-3 mb-5 rounded-xl border bg-background/60 p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><BookOpen className="h-4 w-4 text-muted-foreground" />Contexto acadêmico</h3>
      <div className="mt-3">
        {lowGradeSubjects.length > 0 ? <LowGradeSubjectBadges subjects={lowGradeSubjects} limit={5} /> : numericGradeCount > 0 ? <p className="text-sm text-muted-foreground">Nenhuma disciplina com nota abaixo de 6,0 neste bimestre.</p> : <p className="text-sm text-muted-foreground">Ainda não há notas numéricas disponíveis para este bimestre.</p>}
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground"><Info className="h-3.5 w-3.5 shrink-0" />Notas numéricas disponíveis em {numericGradeCount} de {currentTermSubjectResults.length} disciplinas.</p>
      {hasExceptionalEnrollmentStatus && <p className="mt-2 text-sm text-muted-foreground">Situação da matrícula: <strong className="text-foreground">{student.enrollmentStatus}</strong></p>}
    </section>}
    <TooltipProvider delayDuration={600}>
      <div className="mb-2 overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[520px] text-sm">
          <thead className="bg-muted/60">
            <tr>
              <th className="py-2 pl-4 pr-2 text-left">Disciplina</th>
              {visibleTerms.map((visibleTerm) => <th key={visibleTerm} className={`p-2 text-center ${visibleTerm === term ? "bg-primary/10" : ""}`}>{visibleTerm}º bim.</th>)}
              <th className="p-2 text-center">Faltas ({term}º)</th>
            </tr>
          </thead>
          <tbody>
            {subjectRows.map((subject) => {
              const currentResult = student.results.find((item) => item.subject_id === subject.subjectId && item.term === term);
              const previousResult = student.results.find((item) => item.subject_id === subject.subjectId && item.term === term - 1);

              return <tr key={subject.subjectId} className="group border-t transition-colors odd:bg-background even:bg-muted/25 hover:bg-primary/5">
                <td className="py-2 pl-4 pr-2 transition-colors">{subject.subjectName}</td>
                {visibleTerms.map((visibleTerm) => {
                  const result = student.results.find((item) => item.subject_id === subject.subjectId && item.term === visibleTerm);
                  const isCurrentTerm = visibleTerm === term;
                  const hasNumericComparison = isCurrentTerm && result?.grade !== null && result?.grade !== undefined && previousResult?.grade !== null && previousResult?.grade !== undefined;
                  const trend = hasNumericComparison ? Math.sign(result.grade! - previousResult.grade!) : 0;
                  const trendLabel = trend > 0 ? "Melhorou" : trend < 0 ? "Piorou" : null;
                  const cell = <span
                    tabIndex={isCurrentTerm && term > 1 ? 0 : undefined}
                    aria-label={trendLabel ? `${formatGrade(result)}. ${trendLabel} em relação ao bimestre anterior.` : undefined}
                    className="inline-flex min-w-8 items-center justify-center gap-1 rounded px-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {formatGrade(result)}
                    {trend > 0 && <ArrowUp aria-hidden="true" className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />}
                    {trend < 0 && <ArrowDown aria-hidden="true" className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />}
                  </span>;

                  return <td key={visibleTerm} className={`p-2 text-center font-medium transition-colors ${isCurrentTerm ? "bg-primary/5 group-hover:bg-primary/10" : ""} ${result?.grade !== null && result?.grade !== undefined && result.grade < 6 ? "text-destructive" : ""}`}>
                    {isCurrentTerm && term > 1 ? <Tooltip><TooltipTrigger asChild>{cell}</TooltipTrigger><TooltipContent side="top" sideOffset={6}>Bimestre anterior: {formatGrade(previousResult)}{trendLabel ? ` · ${trendLabel}` : ""}</TooltipContent></Tooltip> : cell}
                  </td>;
                })}
                <td className="p-2 text-center transition-colors">{currentResult?.absences ?? "—"}</td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>
      <div className="mb-5 flex flex-wrap items-start justify-center gap-x-4 gap-y-1.5 rounded-lg bg-muted/40 px-3 py-2.5 text-sm text-muted-foreground"><span className="inline-flex items-center gap-1.5 font-medium text-foreground"><Info className="h-3.5 w-3.5" />Marcadores:</span><span><strong className="font-mono text-foreground">*</strong> nota não lançada</span><span><strong className="font-mono text-foreground">**</strong> frequência/faltas não iniciadas</span><span><strong className="font-mono text-foreground">-</strong> não completou os 3 instrumentos</span><span><strong className="font-mono text-foreground">s/n</strong> componente sem nota</span></div>
    </TooltipProvider>
    <div className="grid gap-4 sm:grid-cols-2"><div className="space-y-2"><Label>Realização de atividades</Label><Select disabled={readOnly} value={draft.activitiesStatus} onValueChange={(value) => updateDraft({ activitiesStatus: value as ActivitiesStatus })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="not_informed">Não informado</SelectItem><SelectItem value="regular">Regular</SelectItem><SelectItem value="irregular">Irregular</SelectItem><SelectItem value="does_not_do">Não realiza</SelectItem></SelectContent></Select></div><div className="space-y-2"><Label>Situação de frequência e vínculo</Label><Select disabled={readOnly} value={draft.attendanceSituation} onValueChange={(value) => updateDraft({ attendanceSituation: value as AttendanceSituation })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="regular">Regular</SelectItem><SelectItem value="infrequent">Infrequente</SelectItem><SelectItem value="dropout">Desistente</SelectItem><SelectItem value="transferred">Transferido(a)</SelectItem></SelectContent></Select><p className="text-sm leading-4 text-muted-foreground">Situação permanente do estudante. Desistentes entram como abandono; transferidos ficam fora do fluxo.</p></div><label className="flex items-center gap-2 rounded-lg border p-3 text-sm sm:col-span-2"><Checkbox disabled={readOnly} checked={draft.discussed} onCheckedChange={(value) => updateDraft({ discussed: value === true })} />Estudante discutido</label><div className="space-y-2 sm:col-span-2"><Label>Observação pedagógica</Label><Textarea disabled={readOnly} value={draft.pedagogicalObservation} onChange={(event) => updateDraft({ pedagogicalObservation: event.target.value })} placeholder="Registre fatos observáveis e contexto, evitando diagnósticos e rótulos." /></div><div className="space-y-2 sm:col-span-2"><Label>Pontos positivos</Label><Textarea disabled={readOnly} value={draft.positiveNotes} onChange={(event) => updateDraft({ positiveNotes: event.target.value })} /></div></div>
    <section className="mt-5"><h3 className="text-sm font-semibold">Comportamentos observados</h3><p className="mt-1 text-sm text-muted-foreground">Registre situações observáveis e seu contexto.</p><div className="mt-3 grid gap-2 sm:grid-cols-2">{behaviorColumns.map((column, columnIndex) => <div key={columnIndex} className="space-y-2">{column.map(([category, label]) => <BehaviorOption key={category} label={label} behavior={draft.behaviors.find((item) => item.category === category)} disabled={readOnly} onToggle={(checked) => toggleBehavior(category, checked)} onDescriptionChange={(value) => updateDraft({ behaviors: draft.behaviors.map((item) => item.category === category ? { ...item, description: value } : item) })} />)}</div>)}</div></section>
    <section className="mt-6 border-t pt-5">
      <div className="flex items-center justify-between gap-3">
        <div><h3 className="font-semibold">Intervenções</h3>{interventions.length > 0 && <p className="mt-0.5 text-sm text-muted-foreground">{interventions.length} {interventions.length === 1 ? "intervenção registrada" : "intervenções registradas"}</p>}</div>
        {!readOnly && !showInterventionForm && <Button type="button" variant="outline" size="sm" onClick={() => setShowInterventionForm(true)}><Plus className="h-4 w-4" />Nova intervenção</Button>}
      </div>
      {interventions.length > 0 ? <div className="mt-3 space-y-2">{interventions.map((item) => {
        const saving = item.optimistic || pendingInterventionIds.has(item.id);
        const expanded = expandedInterventionIds.has(item.id);
        return <div key={item.id} className={`overflow-hidden rounded-xl border bg-muted/20 transition-opacity ${saving ? "opacity-70" : ""}`}>
          <div className="flex flex-col gap-3 p-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium leading-relaxed">{item.description}</p>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                <span className="inline-flex items-center gap-1.5"><UserRound className="h-3.5 w-3.5" />{item.responsible_name || "Sem responsável"}</span>
                <span className="inline-flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5" />{item.due_date ? `Até ${new Date(`${item.due_date}T12:00:00`).toLocaleDateString("pt-BR")}` : "Sem prazo"}</span>
                {saving && <span className="inline-flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" />Salvando</span>}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Select disabled={saving} value={item.status} onValueChange={(status) => { const nextStatus = status as InterventionStatus; if (nextStatus === "completed" || nextStatus === "cancelled") setExpandedInterventionIds((current) => new Set(current).add(item.id)); void patchIntervention(item.id, { status: nextStatus }); }}>
                <SelectTrigger aria-label={`Status da intervenção: ${item.description}`} className={`h-8 w-[146px] text-sm font-medium ${INTERVENTION_STATUS_CLASSES[item.status]}`}><SelectValue>{INTERVENTION_STATUS_LABELS[item.status]}</SelectValue></SelectTrigger>
                <SelectContent><SelectItem value="pending">Pendente</SelectItem><SelectItem value="in_progress">Em andamento</SelectItem><SelectItem value="completed">Concluída</SelectItem><SelectItem value="cancelled">Cancelada</SelectItem></SelectContent>
              </Select>
              {!item.optimistic && <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={expanded ? "Recolher detalhes da intervenção" : "Editar acompanhamento da intervenção"} onClick={() => toggleInterventionDetails(item.id)}><Pencil className="h-3.5 w-3.5" /></Button>}
            </div>
          </div>
          <AnimatePresence initial={false}>{expanded && <motion.div key="details" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2, ease: "easeOut" }} className="overflow-hidden">
            <div className="grid gap-2 border-t bg-background/70 p-3 sm:grid-cols-2">
              <div><Label className="mb-1.5 block text-sm">Responsável</Label><Input disabled={saving} defaultValue={item.responsible_name ?? ""} placeholder="Responsável opcional" onBlur={(event) => void patchIntervention(item.id, { responsibleName: event.target.value })} /></div>
              <div><Label className="mb-1.5 block text-sm">Prazo</Label><Input disabled={saving} type="date" defaultValue={item.due_date ?? ""} onBlur={(event) => void patchIntervention(item.id, { dueDate: event.target.value })} /></div>
              {item.status === "completed" && <div className="sm:col-span-2"><Label className="mb-1.5 block text-sm">Resultado ou retorno</Label><Input disabled={saving} defaultValue={item.outcome ?? ""} placeholder="Opcional" onBlur={(event) => void patchIntervention(item.id, { outcome: event.target.value })} /></div>}
              {item.status === "cancelled" && <div className="sm:col-span-2"><Label className="mb-1.5 block text-sm">Motivo do cancelamento</Label><Input disabled={saving} defaultValue={item.cancellation_reason ?? ""} placeholder="Opcional" onBlur={(event) => void patchIntervention(item.id, { cancellationReason: event.target.value })} /></div>}
            </div>
          </motion.div>}</AnimatePresence>
        </div>;
      })}</div> : !showInterventionForm && <p className="mt-3 text-sm text-muted-foreground">Nenhuma intervenção registrada.</p>}
      <AnimatePresence initial={false}>{!readOnly && showInterventionForm && <motion.div key="new-intervention" initial={{ height: 0, opacity: 0, marginTop: 0 }} animate={{ height: "auto", opacity: 1, marginTop: 12 }} exit={{ height: 0, opacity: 0, marginTop: 0 }} transition={{ duration: 0.22, ease: "easeOut" }} className="overflow-hidden">
        <div className="rounded-xl border border-dashed bg-muted/10 p-3">
          <div className="mb-3 flex items-center justify-between gap-3"><p className="text-sm font-medium">Nova intervenção</p>{interventions.length > 0 && <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label="Fechar formulário de intervenção" onClick={closeInterventionForm}><X className="h-4 w-4" /></Button>}</div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="sm:col-span-2" onFocus={() => setShowInterventionSuggestions(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setShowInterventionSuggestions(false); }}><Textarea placeholder="Descrição da nova intervenção" value={description} onChange={(event) => setDescription(event.target.value)} />{showInterventionSuggestions && !description.trim() && <div className="mt-2 flex flex-wrap gap-2" aria-label="Sugestões de intervenção">{INDIVIDUAL_INTERVENTION_SUGGESTIONS.map((suggestion) => <Button key={suggestion} type="button" variant="outline" size="sm" onClick={() => { setDescription(suggestion); setShowInterventionSuggestions(false); }}>{suggestion}</Button>)}</div>}</div>
            <Input placeholder="Responsável (opcional)" value={responsible} onChange={(event) => setResponsible(event.target.value)} />
            <Input type="date" aria-label="Prazo da intervenção" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
            <div className="flex items-center gap-2 sm:col-span-2"><Button onClick={addIntervention} disabled={creating || !description.trim()}>{creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}Adicionar intervenção</Button>{interventions.length > 0 && <Button type="button" variant="ghost" onClick={closeInterventionForm}>Cancelar</Button>}</div>
          </div>
        </div>
      </motion.div>}</AnimatePresence>
      {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
    </section>
  </article>;
}

type PresentTeacherDraft = { key: string; name: string; subjectName: string };

function normalizeSubjectOption(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("pt-BR").replace(/\s+/g, " ");
}

function StartClassDialog({ open, onOpenChange, data, councilId, classId, reload }: { open: boolean; onOpenChange: (open: boolean) => void; data: ClassWorkspaceData; councilId: string; classId: string; reload: () => Promise<void> }) {
  const [teachers, setTeachers] = useState<PresentTeacherDraft[]>([{ key: "first", name: "", subjectName: "" }]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const nameInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const pendingFocusKeyRef = useRef<string | null>(null);
  const subjectListId = `start-class-subjects-${classId}`;
  const subjectsByName = useMemo(() => new Map(data.subjects.map((subject) => [normalizeSubjectOption(subject.display_name), subject])), [data.subjects]);
  const selectedSubjectIds = teachers.map((teacher) => subjectsByName.get(normalizeSubjectOption(teacher.subjectName))?.id ?? null);
  const hasDuplicateSubject = selectedSubjectIds.some((subjectId, index) => subjectId !== null && selectedSubjectIds.indexOf(subjectId) !== index);
  const canStart = teachers.length > 0 && teachers.every((teacher, index) => teacher.name.trim() && selectedSubjectIds[index]) && !hasDuplicateSubject;

  useEffect(() => {
    if (open) {
      setTeachers([{ key: "first", name: "", subjectName: "" }]);
      pendingFocusKeyRef.current = null;
      setError("");
    }
  }, [classId, open]);

  useEffect(() => {
    const key = pendingFocusKeyRef.current;
    if (!key) return;
    const input = nameInputRefs.current[key];
    if (input) {
      pendingFocusKeyRef.current = null;
      input.focus();
    }
  }, [teachers]);

  function updateTeacher(index: number, patch: Partial<PresentTeacherDraft>) {
    setTeachers((current) => current.map((teacher, teacherIndex) => teacherIndex === index ? { ...teacher, ...patch } : teacher));
  }

  function addTeacher() {
    if (teachers.length >= data.subjects.length) return;
    const nextKey = crypto.randomUUID();
    pendingFocusKeyRef.current = nextKey;
    setTeachers((current) => [...current, { key: nextKey, name: "", subjectName: "" }]);
  }

  function resolveSubjectSuggestion(index: number) {
    const query = normalizeSubjectOption(teachers[index].subjectName);
    if (!query) return null;
    const exact = subjectsByName.get(query);
    if (exact) return exact;
    const subjectsUsedElsewhere = new Set(selectedSubjectIds.filter((subjectId, teacherIndex): subjectId is string => teacherIndex !== index && subjectId !== null));
    const availableSubjects = data.subjects.filter((subject) => !subjectsUsedElsewhere.has(subject.id));
    return availableSubjects.find((subject) => normalizeSubjectOption(subject.display_name).startsWith(query))
      ?? availableSubjects.find((subject) => normalizeSubjectOption(subject.display_name).includes(query))
      ?? null;
  }

  function completeSubjectOnTab(index: number) {
    const query = normalizeSubjectOption(teachers[index].subjectName);
    if (!query || subjectsByName.has(query)) return;
    const suggestion = resolveSubjectSuggestion(index);
    if (suggestion) updateTeacher(index, { subjectName: suggestion.display_name });
  }

  async function startClass() {
    if (!canStart) return;
    setSaving(true);
    setError("");
    try {
      await councilFetch(`/api/class-councils/${councilId}/classes/${classId}/start`, {
        method: "POST",
        body: JSON.stringify({ teachers: teachers.map((teacher, index) => ({ name: teacher.name, subjectId: selectedSubjectIds[index] })) }),
      });
      await reload();
      onOpenChange(false);
      toast.success("Turma iniciada com os professores presentes.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível iniciar a turma.");
    } finally {
      setSaving(false);
    }
  }

  return <Dialog open={open} onOpenChange={(nextOpen) => { if (!saving) onOpenChange(nextOpen); }}>
    <DialogContent className="sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Informe os professores da turma presentes no conselho</DialogTitle>
        <DialogDescription>Associe cada professor presente a uma disciplina válida da turma. Ao começar, eles serão adicionados simultaneamente como professores e participantes. Você também pode fechar este modal e informar esses dados depois.</DialogDescription>
      </DialogHeader>
      <datalist id={subjectListId}>{data.subjects.map((subject) => <option key={subject.id} value={subject.display_name} />)}</datalist>
      <div className="max-h-[50vh] overflow-y-auto rounded-xl border">
        <div className="hidden grid-cols-[1fr_1fr_40px] gap-3 border-b bg-muted/60 px-3 py-2 text-sm font-semibold text-muted-foreground sm:grid"><span>Professor</span><span>Disciplina</span><span className="sr-only">Ações</span></div>
        <div className="divide-y">{teachers.map((teacher, index) => {
          const subjectIsInvalid = Boolean(teacher.subjectName.trim()) && !selectedSubjectIds[index];
          const subjectIsDuplicated = selectedSubjectIds[index] !== null && selectedSubjectIds.indexOf(selectedSubjectIds[index]) !== index;
          return <div key={teacher.key} className="grid gap-2 bg-background p-3 sm:grid-cols-[1fr_1fr_40px] sm:gap-3">
            <div><Label htmlFor={`${teacher.key}-name`} className="mb-1 sm:sr-only">Professor</Label><Input ref={(element) => { nameInputRefs.current[teacher.key] = element; }} id={`${teacher.key}-name`} autoComplete="off" placeholder="Nome do professor" value={teacher.name} onChange={(event) => updateTeacher(index, { name: event.target.value })} /></div>
            <div><Label htmlFor={`${teacher.key}-subject`} className="mb-1 sm:sr-only">Disciplina</Label><Input id={`${teacher.key}-subject`} list={subjectListId} autoComplete="off" placeholder="Digite ou selecione" value={teacher.subjectName} aria-invalid={subjectIsInvalid || subjectIsDuplicated} onChange={(event) => updateTeacher(index, { subjectName: event.target.value })} onKeyDown={(event) => { if (event.key === "Tab") completeSubjectOnTab(index); if (event.key === "Enter") { event.preventDefault(); const resolved = resolveSubjectSuggestion(index); if (resolved && normalizeSubjectOption(teacher.subjectName) !== normalizeSubjectOption(resolved.display_name)) { updateTeacher(index, { subjectName: resolved.display_name }); } const resolvedId = resolved?.id ?? selectedSubjectIds[index]; const duplicate = resolvedId !== null && selectedSubjectIds.some((id, idx) => idx !== index && id === resolvedId); if (index === teachers.length - 1) { if (teacher.name.trim() && resolvedId && !duplicate) addTeacher(); } else { const nextTeacher = teachers[index + 1]; if (nextTeacher) nameInputRefs.current[nextTeacher.key]?.focus(); } } }} />{subjectIsInvalid && <p className="mt-1 text-sm text-destructive">Selecione uma disciplina válida da lista.</p>}{subjectIsDuplicated && <p className="mt-1 text-sm text-destructive">Esta disciplina já foi informada.</p>}</div>
            <Button type="button" variant="ghost" size="icon" className="self-end justify-self-end sm:self-start" tabIndex={-1} disabled={teachers.length === 1 || saving} aria-label="Remover professor" onClick={() => setTeachers((current) => current.filter((_, teacherIndex) => teacherIndex !== index))}><Trash2 className="h-4 w-4" /></Button>
          </div>;
        })}</div>
      </div>
      {teachers.length < data.subjects.length && <Button type="button" variant="outline" className="w-fit" disabled={saving} onClick={addTeacher}><Plus className="h-4 w-4" />Adicionar professor</Button>}
      {hasDuplicateSubject && <p className="text-sm text-destructive">Cada disciplina pode ser selecionada apenas uma vez.</p>}
      {error && <p className="flex items-center gap-2 text-sm text-destructive"><AlertCircle className="h-4 w-4" />{error}</p>}
      <DialogFooter><Button type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>Fechar e informar depois</Button><Button type="button" disabled={!canStart || saving} onClick={() => void startClass()}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Users className="h-4 w-4" />}{saving ? "Iniciando" : "Começar"}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}

const COLLECTIVE_NOTE_MAX_LENGTH = 1000;
const collectiveFields = [
  { field: "class_strengths", label: "Pontos positivos da turma", placeholder: "Ex.: participação, colaboração, autonomia e avanços observados na turma.", wide: false },
  { field: "general_difficulties", label: "Dificuldades gerais", placeholder: "Ex.: dificuldades recorrentes em leitura, resolução de problemas ou organização dos estudos.", wide: false },
  { field: "behavior_and_coexistence", label: "Comportamento e convivência", placeholder: "Descreva padrões observáveis de participação, convivência e rotina da turma.", wide: false },
  { field: "learning_aspects", label: "Aspectos de aprendizagem", placeholder: "Registre conteúdos consolidados, ritmos de aprendizagem e necessidades de apoio.", wide: false },
  { field: "collective_strategies", label: "Estratégias e intervenções coletivas", placeholder: "Indique ações combinadas, formas de acompanhamento e resultados esperados.", wide: true },
] as const;

function CollectiveEditor({ data, councilId, classId, setOperationPending, onInterventionCountChange }: { data: ClassWorkspaceData; councilId: string; classId: string; setOperationPending: (operation: string, pending: boolean) => void; onInterventionCountChange: (count: number) => void }) {
  return <div className="rounded-2xl border bg-white p-5 dark:bg-card">
    <h2 className="font-semibold">Análise coletiva</h2>
    <p className="mt-1 text-sm text-muted-foreground">Registre apenas o que for relevante. Todos os campos são opcionais e salvos automaticamente.</p>
    <div className="mt-5 grid items-start gap-x-6 gap-y-5 lg:grid-cols-2">
      {collectiveFields.map(({ field, label, placeholder, ...options }) => <AutosaveText key={field} operationKey={`collective-${field}`} label={label} placeholder={placeholder} className={options.wide ? "lg:col-span-2" : undefined} initial={data.class[field] ?? ""} disabled={data.readOnly} setOperationPending={setOperationPending} save={(value) => councilFetch(`/api/class-councils/${councilId}/classes/${classId}`, { method: "PATCH", body: JSON.stringify({ [field]: value }) })} />)}
    </div>
    <ClassInterventions data={data} councilId={councilId} classId={classId} setOperationPending={setOperationPending} onInterventionCountChange={onInterventionCountChange} />
  </div>;
}

function AutosaveText({ label, placeholder, className, initial, disabled, operationKey, setOperationPending, save }: { label: string; placeholder: string; className?: string; initial: string; disabled: boolean; operationKey: string; setOperationPending: (operation: string, pending: boolean) => void; save: (value: string) => Promise<unknown> }) {
  const [value, setValue] = useState(initial);
  const previousInitialRef = useRef(initial);
  const [state, setState] = useState<SaveState>("idle");
  const [focused, setFocused] = useState(false);
  const mounted = useRef(false);
  const sequenceRef = useRef(0);
  const saveRef = useRef(save);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { saveRef.current = save; }, [save]);
  useEffect(() => {
    setValue((current) => current === previousInitialRef.current ? initial : current);
    previousInitialRef.current = initial;
  }, [initial]);
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [value]);
  useEffect(() => {
    if (state !== "saved") return;
    const timer = window.setTimeout(() => setState("idle"), 1800);
    return () => window.clearTimeout(timer);
  }, [state]);

  const persist = useCallback(async (currentValue: string, operationId: string) => {
    setState("saving"); setOperationPending(operationId, true);
    try { await saveRef.current(currentValue); setState("saved"); }
    catch { setState("error"); }
    finally { setOperationPending(operationId, false); }
  }, [setOperationPending]);

  useEffect(() => {
    if (!mounted.current) { mounted.current = true; return; }
    if (disabled) return;
    const operationId = `${operationKey}-${++sequenceRef.current}`;
    let started = false;
    setState("saving"); setOperationPending(operationId, true);
    const timer = window.setTimeout(() => { started = true; void persist(value, operationId); }, 650);
    return () => { window.clearTimeout(timer); if (!started) setOperationPending(operationId, false); };
  }, [disabled, operationKey, persist, setOperationPending, value]);

  return <div className={className}>
    <div className="flex justify-between gap-2"><Label htmlFor={operationKey}>{label}</Label><SaveIndicator state={state} retry={() => { const operationId = `${operationKey}-retry-${++sequenceRef.current}`; void persist(value, operationId); }} /></div>
    <Textarea ref={textareaRef} id={operationKey} rows={2} maxLength={COLLECTIVE_NOTE_MAX_LENGTH} disabled={disabled} value={value} placeholder={placeholder} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onChange={(event) => setValue(event.target.value)} className="mt-2 min-h-[68px] resize-none overflow-hidden bg-background/50" />
    <p aria-hidden={!focused && !value} className={`mt-1.5 text-right text-sm tabular-nums text-muted-foreground transition-opacity ${focused || value ? "opacity-100" : "opacity-0"}`}>{value.length}/{COLLECTIVE_NOTE_MAX_LENGTH}</p>
  </div>;
}

function ClassInterventions({ data, councilId, classId, setOperationPending, onInterventionCountChange }: { data: ClassWorkspaceData; councilId: string; classId: string; setOperationPending: (operation: string, pending: boolean) => void; onInterventionCountChange: (count: number) => void }) {
  const [interventions, setInterventions] = useState(data.classInterventions);
  const [description, setDescription] = useState("");
  const [responsible, setResponsible] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [creating, setCreating] = useState(false);
  const pendingIdsRef = useRef(new Set<string>());
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    setInterventions((current) => current.some((item) => item.optimistic) || pendingIdsRef.current.size > 0 ? current : data.classInterventions);
  }, [data.classInterventions]);
  useEffect(() => { onInterventionCountChange(interventions.length); }, [interventions.length, onInterventionCountChange]);
  const [error, setError] = useState("");

  async function create() {
    const submitted = { description: description.trim(), responsible, dueDate };
    if (!submitted.description) return;
    const optimisticId = `optimistic-${crypto.randomUUID()}`;
    const operationId = `class-intervention-create-${optimisticId}`;
    const optimistic: Intervention = { id: optimisticId, description: submitted.description, responsible_name: responsible.trim() || null, due_date: dueDate || null, status: "pending", outcome: null, cancellation_reason: null, optimistic: true };
    setOperationPending(operationId, true); setCreating(true); setError(""); setInterventions((current) => [...current, optimistic]); setDescription(""); setResponsible(""); setDueDate("");
    try {
      const created = await councilFetch<Intervention>(`/api/class-councils/${councilId}/classes/${classId}/interventions`, { method: "POST", body: JSON.stringify({ description: submitted.description, responsibleName: submitted.responsible, dueDate: submitted.dueDate }) });
      setInterventions((current) => current.map((item) => item.id === optimisticId ? created : item));
    } catch (err) {
      setInterventions((current) => current.filter((item) => item.id !== optimisticId));
      setDescription((current) => current || submitted.description); setResponsible((current) => current || submitted.responsible); setDueDate((current) => current || submitted.dueDate);
      setError(err instanceof Error ? err.message : "Falha ao criar.");
    } finally { setCreating(false); setOperationPending(operationId, false); }
  }

  async function update(id: string, status: InterventionStatus) {
    if (pendingIdsRef.current.has(id)) return;
    const previous = interventions.find((item) => item.id === id);
    if (!previous || previous.optimistic) return;
    const operationId = `class-intervention-update-${id}`;
    setOperationPending(operationId, true); pendingIdsRef.current.add(id); setPendingIds(new Set(pendingIdsRef.current)); setError("");
    setInterventions((current) => current.map((item) => item.id === id ? { ...item, status } : item));
    try {
      const updated = await councilFetch<Intervention>(`/api/class-councils/${councilId}/interventions/${id}`, { method: "PATCH", body: JSON.stringify({ status }) });
      setInterventions((current) => current.map((item) => item.id === id ? updated : item));
    } catch (err) {
      setInterventions((current) => current.map((item) => item.id === id ? previous : item));
      setError(err instanceof Error ? err.message : "Falha ao atualizar.");
    } finally {
      pendingIdsRef.current.delete(id); setPendingIds(new Set(pendingIdsRef.current)); setOperationPending(operationId, false);
    }
  }

  return <section className="mt-6 border-t pt-6"><h2 className="font-semibold">Intervenções coletivas</h2><div className="mt-4 space-y-2">{interventions.map((item) => { const saving = item.optimistic || pendingIds.has(item.id); return <div key={item.id} className={`grid gap-3 rounded-xl border p-3 transition-opacity sm:grid-cols-[1fr_180px] ${saving ? "opacity-70" : ""}`}><div><div className="flex items-start justify-between gap-3"><p className="text-sm">{item.description}</p>{saving && <span className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" />Salvando</span>}</div><p className="mt-1 text-sm text-muted-foreground">{item.responsible_name || "Sem responsável"}{item.due_date ? ` · prazo ${new Date(`${item.due_date}T12:00:00`).toLocaleDateString("pt-BR")}` : ""}</p></div><Select disabled={saving} value={item.status} onValueChange={(status) => void update(item.id, status as InterventionStatus)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="pending">Pendente</SelectItem><SelectItem value="in_progress">Em andamento</SelectItem><SelectItem value="completed">Concluída</SelectItem><SelectItem value="cancelled">Cancelada</SelectItem></SelectContent></Select></div>; })}</div>{!data.readOnly && <div className="mt-4 grid gap-2 sm:grid-cols-2"><Textarea className="sm:col-span-2" placeholder="Descrição da intervenção coletiva" value={description} onChange={(event) => setDescription(event.target.value)} /><Input placeholder="Responsável opcional" value={responsible} onChange={(event) => setResponsible(event.target.value)} /><Input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /><Button className="sm:col-span-2 sm:w-fit" disabled={creating || !description.trim()} onClick={create}><Plus className="h-4 w-4" />Adicionar intervenção coletiva</Button></div>}{error && <p className="mt-3 text-sm text-destructive">{error}</p>}</section>;
}

function ParticipantsEditor({ data, councilId, classId, reload, setOperationPending }: { data: ClassWorkspaceData; councilId: string; classId: string; reload: () => Promise<void>; setOperationPending: (operation: string, pending: boolean) => void }) {
  const serverParticipants = useMemo(() => data.participants.map((item) => ({ name: item.name, roleOrSubject: item.role_or_subject ?? "" })), [data.participants]);
  const serverTeacherNames = useMemo(() => Object.fromEntries(data.subjects.map((subject) => [subject.id, subject.teacher_name ?? ""])), [data.subjects]);
  const [participants, setParticipants] = useState(serverParticipants);
  const [teacherNames, setTeacherNames] = useState<Record<string, string>>(serverTeacherNames);
  const previousServerParticipantsRef = useRef(serverParticipants);
  const previousServerTeacherNamesRef = useRef(serverTeacherNames);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const teacherSaveSequenceRef = useRef(0);
  const participantNameRefs = useRef<Array<HTMLInputElement | null>>([]);
  const pendingFocusIndexRef = useRef<number | null>(null);
  const teacherInputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const suggestionListId = `class-teachers-${classId}`;
  useEffect(() => {
    setParticipants((current) => JSON.stringify(current) === JSON.stringify(previousServerParticipantsRef.current) ? serverParticipants : current);
    previousServerParticipantsRef.current = serverParticipants;
  }, [serverParticipants]);
  useEffect(() => {
    setTeacherNames((current) => JSON.stringify(current) === JSON.stringify(previousServerTeacherNamesRef.current) ? serverTeacherNames : current);
    previousServerTeacherNamesRef.current = serverTeacherNames;
  }, [serverTeacherNames]);
  useEffect(() => {
    const focusIndex = pendingFocusIndexRef.current;
    if (focusIndex === null) return;
    const input = participantNameRefs.current[focusIndex];
    if (input) {
      pendingFocusIndexRef.current = null;
      input.focus();
    }
  }, [participants.length]);

  function addParticipantRow() {
    setParticipants((current) => {
      pendingFocusIndexRef.current = current.length;
      return [...current, { name: "", roleOrSubject: "" }];
    });
  }
  const teacherSuggestions = useMemo(() => [...new Map(Object.values(teacherNames)
    .map((name) => name.trim())
    .filter(Boolean)
    .map((name) => [name.toLocaleLowerCase("pt-BR"), name])).values()]
    .sort((a, b) => a.localeCompare(b, "pt-BR")), [teacherNames]);

  async function save() {
    const operationId = "participants-save";
    setOperationPending(operationId, true); setSaving(true); setError("");
    try {
      await councilFetch(`/api/class-councils/${councilId}/classes/${classId}/participants`, { method: "PUT", body: JSON.stringify({ participants }) });
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao salvar.");
    } finally {
      setSaving(false); setOperationPending(operationId, false);
    }
  }

  async function saveTeacher(subjectId: string) {
    const operationId = `teacher-save-${subjectId}-${++teacherSaveSequenceRef.current}`;
    setOperationPending(operationId, true);
    try {
      await councilFetch(`/api/class-councils/${councilId}/classes/${classId}/subjects/${subjectId}`, { method: "PATCH", body: JSON.stringify({ teacherName: teacherNames[subjectId] }) });
    } catch {
      setError("Não foi possível salvar o professor.");
    } finally { setOperationPending(operationId, false); }
  }

  return <div className="grid gap-6 lg:grid-cols-2"><section className="rounded-2xl border bg-white p-5 dark:bg-card"><h2 className="font-semibold">Participantes da turma</h2><p className="mt-1 text-sm text-muted-foreground">É necessário ao menos um participante para concluir. Ao digitar, os professores informados ao lado aparecem como sugestão.</p><datalist id={suggestionListId}>{teacherSuggestions.map((name) => <option key={name} value={name} />)}</datalist><div className="mt-4 space-y-3">{participants.map((item, index) => <div key={index} className="grid grid-cols-[1fr_1fr_auto] gap-2"><Input ref={(element) => { participantNameRefs.current[index] = element; }} list={teacherSuggestions.length ? suggestionListId : undefined} autoComplete="off" disabled={data.readOnly} placeholder="Nome obrigatório" value={item.name} onChange={(event) => setParticipants((current) => current.map((value, itemIndex) => itemIndex === index ? { ...value, name: event.target.value } : value))} /><Input disabled={data.readOnly} placeholder="Disciplina/função" value={item.roleOrSubject} onChange={(event) => setParticipants((current) => current.map((value, itemIndex) => itemIndex === index ? { ...value, roleOrSubject: event.target.value } : value))} onKeyDown={(event) => { if (event.key !== "Enter" || data.readOnly) return; event.preventDefault(); if (index === participants.length - 1) { addParticipantRow(); } else { participantNameRefs.current[index + 1]?.focus(); } }} /><Button disabled={data.readOnly} variant="ghost" size="icon" tabIndex={-1} onClick={() => setParticipants((current) => current.filter((_, itemIndex) => itemIndex !== index))}><Trash2 className="h-4 w-4" /></Button></div>)}</div>{!data.readOnly && <div className="mt-4 flex gap-2"><Button variant="outline" onClick={addParticipantRow}><Plus className="h-4 w-4" />Adicionar</Button><Button onClick={save} disabled={saving || participants.some((item) => !item.name.trim())}><Save className="h-4 w-4" />{saving ? "Salvando" : "Salvar participantes"}</Button></div>}{error && <p className="mt-3 text-sm text-destructive">{error}</p>}</section><section className="rounded-2xl border bg-white p-5 dark:bg-card"><h2 className="font-semibold">Professores por disciplina</h2><div className="mt-4 space-y-3">{data.subjects.map((subject, subjectIndex) => <div key={subject.id} className="grid gap-1"><Label htmlFor={subject.id}>{subject.display_name}</Label><Input ref={(element) => { teacherInputRefs.current[subjectIndex] = element; }} id={subject.id} disabled={data.readOnly} value={teacherNames[subject.id] ?? ""} placeholder="Nome opcional" onChange={(event) => setTeacherNames((current) => ({ ...current, [subject.id]: event.target.value }))} onBlur={() => void saveTeacher(subject.id)} onKeyDown={(event) => { if (event.key !== "Enter" || data.readOnly) return; event.preventDefault(); teacherInputRefs.current[subjectIndex + 1]?.focus(); }} /></div>)}</div></section></div>;
}

function ClassVisualizations({ data }: { data: ClassWorkspaceData }) { const max=Math.max(1,...data.visualizations.distribution.map((item)=>item.students)); return <div className="grid gap-6 lg:grid-cols-2"><section className="rounded-2xl border bg-white p-5 dark:bg-card"><h2 className="font-semibold">Disciplinas com nota abaixo de 6,0 por estudante</h2><div className="mt-5 space-y-3">{data.visualizations.distribution.map((item)=><div key={item.count} className="grid grid-cols-[90px_1fr_35px] items-center gap-3 text-sm"><span>{item.count} disciplinas</span><div className="h-3 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{width:`${(item.students/max)*100}%`}}/></div><strong>{item.students}</strong></div>)}</div></section><section className="rounded-2xl border bg-white p-5 dark:bg-card"><h2 className="font-semibold">Evolução em relação ao bimestre anterior</h2><div className="mt-5 grid grid-cols-2 gap-3">{[["Melhoraram",data.visualizations.evolution.improved],["Estáveis",data.visualizations.evolution.stable],["Pioraram",data.visualizations.evolution.worsened],["Sem comparação",data.visualizations.evolution.unavailable]].map(([label,value])=><div key={String(label)} className="rounded-xl bg-muted/60 p-4"><p className="text-2xl font-bold">{value}</p><p className="text-sm text-muted-foreground">{label}</p></div>)}</div></section></div>; }
