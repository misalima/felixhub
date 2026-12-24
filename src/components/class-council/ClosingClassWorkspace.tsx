"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, ArrowRight, BarChart3, BookOpen, Check, CheckCircle2, ChevronDown, ClipboardList, GraduationCap, Loader2, Megaphone, Printer, RotateCcw, UserRound, Users, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ParticipantsEditor, StartClassDialog } from "@/components/class-council/ClassWorkspace";
import { ClassOccurrencesPanel } from "@/components/class-council/ClassOccurrencesPanel";
import { ClosingStudentPanel, closingStatusClass } from "@/components/class-council/ClosingStudentPanel";
import { FinalClassAnalysisEditor } from "@/components/class-council/FinalStudentPanel";
import { FlowTargetBar, ItineraryToggleControl } from "@/components/class-council/FinalCouncilWidgets";
import { compareStudentReportOrder } from "@/lib/class-council/calculateAlerts";
import { councilFetch } from "@/lib/class-council/client";
import {
  approveLonePendingSubject,
  closingEvaluationInput,
  closingFlowTargetSummary,
  closingStatusLabel,
  compareClosingStudentPriority,
  evaluateClosingStudent,
  planLonePendingSubjectApprovals,
  summarizeClosingCouncil,
  type LonePendingSubjectAction,
  type PendingSubjectCount,
} from "@/lib/class-council/closingCouncil";

const PENDING_SUBJECT_COUNTS: PendingSubjectCount[] = [1, 2, 3];
import { classStatusBadgeClass, classStatusLabel, shortSubjectName } from "@/lib/class-council/presentation";
import { createStudentAutosave, type StudentDraft } from "@/lib/class-council/studentAutosave";
import { shouldAutoMarkAsDiscussed } from "@/lib/class-council/studentRecord";
import type { ClassWorkspaceData, ClosingCouncilStatus, ClosingStudentEvaluation, Student } from "@/types/class-council";

type SaveState = "idle" | "saving" | "saved" | "error";
type Tab = "students" | "class" | "occurrences" | "participants" | "views";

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
    failedSubjectIds: [...(student.failedSubjectIds ?? [])],
  } satisfies StudentDraft]));
}

const tabs: Array<{ value: Tab; label: string; icon: typeof UserRound }> = [
  { value: "students", label: "Estudantes", icon: UserRound },
  { value: "class", label: "Análise da turma", icon: BookOpen },
  { value: "occurrences", label: "Ocorrências", icon: AlertCircle },
  { value: "participants", label: "Participantes e professores", icon: Users },
  { value: "views", label: "Visualizações", icon: BarChart3 },
];

export function ClosingClassWorkspace({
  initialData,
  councilId,
  classId,
  reload,
  patchWorkspace,
}: {
  initialData: ClassWorkspaceData;
  councilId: string;
  classId: string;
  reload: () => Promise<void>;
  patchWorkspace?: (updater: (current: ClassWorkspaceData) => ClassWorkspaceData) => void;
}) {
  const router = useRouter();
  const gradeLevel = (initialData.class.grade_level ?? null) as 1 | 2 | 3 | null;
  const isThirdGrade = gradeLevel === 3;
  const [drafts, setDrafts] = useState<Record<string, StudentDraft>>(() => initialDrafts(initialData.students));
  const draftsRef = useRef(drafts);
  const [autosave] = useState(() => createStudentAutosave(drafts, true));
  const [saveState, setSaveState] = useState<Record<string, SaveState>>({});
  const [selectedId, setSelectedId] = useState(initialData.students[0]?.enrollmentId ?? "");
  const [statusFilter, setStatusFilter] = useState<"all" | "deliberation" | ClosingCouncilStatus>("deliberation");
  const [studentOrder, setStudentOrder] = useState<"priority" | "report">("priority");
  const [considerItineraries, setConsiderItineraries] = useState(Boolean(initialData.council.consider_formative_itineraries));
  const [flowTargetRate, setFlowTargetRate] = useState<number | null>(initialData.council.flow_target_rate ?? null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>("students");
  const [pendingOperations, setPendingOperations] = useState<Set<string>>(() => new Set());
  const [completionDialogOpen, setCompletionDialogOpen] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [actionError, setActionError] = useState("");
  const [startDialogOpen, setStartDialogOpen] = useState(initialData.class.status === "not_started");
  const [applyingLonePending, setApplyingLonePending] = useState(false);
  const [lonePendingConfirmOpen, setLonePendingConfirmOpen] = useState(false);
  const [lonePendingSelectedIds, setLonePendingSelectedIds] = useState<Set<string>>(() => new Set());
  const [lonePendingSubjectCount, setLonePendingSubjectCount] = useState<PendingSubjectCount>(1);
  const lonePendingSelectedIdsRef = useRef(lonePendingSelectedIds);

  useEffect(() => { setStartDialogOpen(initialData.class.status === "not_started"); }, [initialData.class.id, initialData.class.status]);
  useEffect(() => { setConsiderItineraries(Boolean(initialData.council.consider_formative_itineraries)); }, [initialData.council.consider_formative_itineraries]);
  useEffect(() => { setFlowTargetRate(initialData.council.flow_target_rate ?? null); }, [initialData.council.flow_target_rate]);
  useEffect(() => {
    const serverDrafts = initialDrafts(initialData.students);
    for (const [id, serverDraft] of Object.entries(serverDrafts)) {
      const current = draftsRef.current[id];
      if (current && autosave.hasPending(id, current)) serverDrafts[id] = current;
      else autosave.acceptServerDraft(id, serverDraft);
    }
    draftsRef.current = serverDrafts;
    setDrafts(serverDrafts);
  }, [autosave, initialData.students]);

  const evaluations = useMemo(() => {
    const map = new Map<string, ClosingStudentEvaluation>();
    for (const student of initialData.students) {
      const draft = drafts[student.enrollmentId];
      map.set(student.enrollmentId, evaluateClosingStudent(closingEvaluationInput({
        ...student,
        attendanceSituation: draft?.attendanceSituation ?? student.attendanceSituation,
        finalResultOverride: draft ? draft.finalResultOverride : student.finalResultOverride,
        gradeAdjustmentSubjectIds: draft?.gradeAdjustmentSubjectIds ?? student.gradeAdjustmentSubjectIds,
        allowFinalExamSubjectIds: draft?.allowFinalExamSubjectIds ?? student.allowFinalExamSubjectIds,
        failedSubjectIds: draft?.failedSubjectIds ?? student.failedSubjectIds,
        discussed: draft?.discussed ?? student.discussed,
      }, gradeLevel), { considerFormativeItineraries: considerItineraries }));
    }
    return map;
  }, [considerItineraries, drafts, gradeLevel, initialData.students]);

  const summary = useMemo(() => summarizeClosingCouncil([...evaluations.values()]), [evaluations]);
  const lonePendingStudents = useMemo(() => initialData.students.map((student) => ({
    enrollmentId: student.enrollmentId,
    name: student.name,
    evaluation: evaluations.get(student.enrollmentId)!,
  })).filter((item) => item.evaluation), [evaluations, initialData.students]);
  const lonePendingPlans = useMemo(() => ({
    1: planLonePendingSubjectApprovals(lonePendingStudents, 1),
    2: planLonePendingSubjectApprovals(lonePendingStudents, 2),
    3: planLonePendingSubjectApprovals(lonePendingStudents, 3),
  }), [lonePendingStudents]);
  const lonePendingPlan = lonePendingPlans[lonePendingSubjectCount];
  const lonePendingActionCount = PENDING_SUBJECT_COUNTS.reduce((total, count) => (
    total + lonePendingPlans[count].approved.length + lonePendingPlans[count].skippedReprove.length
  ), 0);
  const lonePendingApprovedCount = PENDING_SUBJECT_COUNTS.reduce((total, count) => total + lonePendingPlans[count].approved.length, 0);
  const lonePendingPlanRef = useRef(lonePendingPlan);
  lonePendingPlanRef.current = lonePendingPlan;
  lonePendingSelectedIdsRef.current = lonePendingSelectedIds;

  const schoolFlowSummary = useMemo(() => {
    const base = initialData.schoolFlowBaseline;
    return closingFlowTargetSummary({
      eligible: (base?.otherEligible ?? 0) + summary.eligible,
      flowApproved: (base?.otherFlowApproved ?? 0) + summary.flowApproved,
    }, flowTargetRate);
  }, [flowTargetRate, initialData.schoolFlowBaseline, summary.eligible, summary.flowApproved]);

  const listOrderRef = useRef<{ key: string; ids: string[] }>({ key: "", ids: [] });
  const students = useMemo(() => {
    const matched = initialData.students.filter((student) => {
      const evaluation = evaluations.get(student.enrollmentId);
      if (!evaluation || statusFilter === "all") return true;
      if (statusFilter === "deliberation") return evaluation.deliberationCase;
      return evaluation.status === statusFilter;
    });
    const compare = studentOrder === "report"
      ? compareStudentReportOrder
      : (a: Student, b: Student) => compareClosingStudentPriority(
        { name: a.name, evaluation: evaluations.get(a.enrollmentId)! },
        { name: b.name, evaluation: evaluations.get(b.enrollmentId)! },
      );
    const orderKey = `${initialData.class.id}:${statusFilter}:${studentOrder}`;
    if (listOrderRef.current.key !== orderKey) {
      const ordered = [...matched].sort(compare);
      listOrderRef.current = { key: orderKey, ids: ordered.map((student) => student.enrollmentId) };
      return ordered;
    }
    const byId = new Map(matched.map((student) => [student.enrollmentId, student]));
    const kept = listOrderRef.current.ids.flatMap((id) => {
      const student = byId.get(id);
      return student ? [student] : [];
    });
    const keptIds = new Set(kept.map((student) => student.enrollmentId));
    const added = matched.filter((student) => !keptIds.has(student.enrollmentId)).sort(compare);
    const ordered = [...kept, ...added];
    listOrderRef.current = { key: orderKey, ids: ordered.map((student) => student.enrollmentId) };
    return ordered;
  }, [evaluations, initialData.class.id, initialData.students, statusFilter, studentOrder]);

  const selected = students.find((student) => student.enrollmentId === selectedId) ?? students[0];
  const selectedIndex = students.findIndex((student) => student.enrollmentId === selected?.enrollmentId);
  const activeId = selected?.enrollmentId;
  const activeDraft = activeId ? drafts[activeId] : undefined;
  const hasPendingSaves = pendingOperations.size > 0 || Object.entries(drafts).some(([id, draft]) => autosave.hasPending(id, draft));

  const setOperationPending = useCallback((operation: string, pending: boolean) => {
    setPendingOperations((current) => {
      const next = new Set(current);
      if (pending) next.add(operation); else next.delete(operation);
      return next;
    });
  }, []);

  const saveStudent = useCallback((enrollmentId: string) => {
    if (initialData.readOnly) return Promise.resolve(true);
    return autosave.save(
      enrollmentId,
      () => draftsRef.current[enrollmentId],
      (patch) => councilFetch(`/api/class-councils/${councilId}/classes/${classId}/students/${enrollmentId}`, { method: "PATCH", body: JSON.stringify(patch) }),
      (state) => setSaveState((current) => ({ ...current, [enrollmentId]: state })),
    ).then((saved) => {
      const draft = draftsRef.current[enrollmentId];
      if (!saved || !draft) return saved;
      patchWorkspace?.((current) => ({
        ...current,
        students: current.students.map((student) => student.enrollmentId === enrollmentId ? {
          ...student,
          discussed: draft.discussed,
          attendanceSituation: draft.attendanceSituation,
          finalResultOverride: draft.finalResultOverride,
          nextYearNotes: draft.nextYearNotes,
          gradeAdjustmentSubjectIds: [...draft.gradeAdjustmentSubjectIds],
          allowFinalExamSubjectIds: [...draft.allowFinalExamSubjectIds],
          failedSubjectIds: [...draft.failedSubjectIds],
        } : student),
      }));
      return saved;
    });
  }, [autosave, classId, councilId, initialData.readOnly, patchWorkspace]);

  const flushPendingSaves = useCallback(async () => {
    const pendingIds = Object.entries(draftsRef.current)
      .filter(([id, draft]) => autosave.hasPending(id, draft))
      .map(([id]) => id);
    if (pendingIds.length === 0) return true;
    const results = await Promise.all(pendingIds.map((id) => saveStudent(id)));
    return results.every(Boolean);
  }, [autosave, saveStudent]);

  useEffect(() => {
    if (!activeId || !activeDraft || initialData.readOnly || !autosave.hasPending(activeId, activeDraft)) return;
    const timer = window.setTimeout(() => void saveStudent(activeId), 650);
    return () => window.clearTimeout(timer);
  }, [activeDraft, activeId, autosave, initialData.readOnly, saveStudent]);

  const previousActiveIdRef = useRef(activeId);
  useEffect(() => {
    const previousId = previousActiveIdRef.current;
    previousActiveIdRef.current = activeId;
    if (!previousId || previousId === activeId || initialData.readOnly) return;
    const draft = draftsRef.current[previousId];
    if (!draft || !autosave.hasPending(previousId, draft)) return;
    void saveStudent(previousId).then((saved) => {
      if (!saved) toast.error("Não foi possível salvar o estudante anterior. Volte ao registro para tentar novamente.");
    });
  }, [activeId, autosave, initialData.readOnly, saveStudent]);

  useEffect(() => () => {
    if (initialData.readOnly) return;
    for (const [id, draft] of Object.entries(draftsRef.current)) {
      if (autosave.hasPending(id, draft)) void saveStudent(id);
    }
  }, [autosave, initialData.readOnly, saveStudent]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (Object.entries(draftsRef.current).some(([id, draft]) => autosave.hasPending(id, draft))) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [autosave]);

  function updateDraft(patch: Partial<StudentDraft>) {
    if (!activeId) return;
    const current = draftsRef.current[activeId];
    if (!current) return;
    const draft = { ...current, ...patch, ...(shouldAutoMarkAsDiscussed(patch) ? { discussed: true } : {}) };
    const next = { ...draftsRef.current, [activeId]: draft };
    draftsRef.current = next;
    setDrafts(next);
  }

  function chooseStudent(id: string) {
    if (id === activeId) return;
    setSelectedId(id);
    if (activeId) {
      void saveStudent(activeId).then((saved) => {
        if (!saved) toast.error("Não foi possível salvar o estudante anterior. Volte ao registro para tentar novamente.");
      });
    }
  }

  async function updateFlowTarget(next: number | null) {
    const previous = flowTargetRate;
    setFlowTargetRate(next);
    setSavingSettings(true);
    try {
      const updated = await councilFetch<{ flow_target_rate: number | null }>(`/api/class-councils/${councilId}`, {
        method: "PATCH",
        body: JSON.stringify({ flowTargetRate: next }),
      });
      setFlowTargetRate(updated.flow_target_rate);
    } catch (error) {
      setFlowTargetRate(previous);
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar a meta de fluxo.");
    } finally {
      setSavingSettings(false);
    }
  }

  async function updateItineraries(next: boolean) {
    const previous = considerItineraries;
    setConsiderItineraries(next);
    setSavingSettings(true);
    try {
      const updated = await councilFetch<{ consider_formative_itineraries: boolean }>(`/api/class-councils/${councilId}`, {
        method: "PATCH",
        body: JSON.stringify({ considerFormativeItineraries: next }),
      });
      setConsiderItineraries(updated.consider_formative_itineraries);
    } catch (error) {
      setConsiderItineraries(previous);
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar a configuração dos itinerários.");
    } finally {
      setSavingSettings(false);
    }
  }

  function openLonePendingConfirm() {
    if (initialData.readOnly || applyingLonePending || lonePendingActionCount === 0) return;
    const initialCount = PENDING_SUBJECT_COUNTS.find((count) => (
      lonePendingPlans[count].approved.length > 0 || lonePendingPlans[count].skippedReprove.length > 0
    )) ?? 1;
    setActionError("");
    setLonePendingSubjectCount(initialCount);
    setLonePendingSelectedIds(new Set(lonePendingPlans[initialCount].approved.map((item) => item.enrollmentId)));
    setLonePendingConfirmOpen(true);
  }

  function chooseLonePendingSubjectCount(count: PendingSubjectCount) {
    if (applyingLonePending) return;
    setLonePendingSubjectCount(count);
    setLonePendingSelectedIds(new Set(lonePendingPlans[count].approved.map((item) => item.enrollmentId)));
  }

  function toggleLonePendingStudent(enrollmentId: string) {
    setLonePendingSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(enrollmentId)) next.delete(enrollmentId);
      else next.add(enrollmentId);
      return next;
    });
  }

  async function applyLonePendingApprovals() {
    if (initialData.readOnly || applyingLonePending) return;
    const selected = lonePendingPlanRef.current.approved.filter((item) => lonePendingSelectedIdsRef.current.has(item.enrollmentId));
    if (selected.length === 0) return;
    setApplyingLonePending(true);
    setActionError("");
    try {
      const pendingSaves = await Promise.all(Object.keys(draftsRef.current).map(saveStudent));
      if (pendingSaves.some((saved) => !saved)) {
        throw new Error("Não foi possível salvar as alterações pendentes antes de aplicar a aprovação.");
      }
      const next = { ...draftsRef.current };
      const changedIds: string[] = [];
      for (const item of selected) {
        const current = next[item.enrollmentId];
        if (!current) continue;
        const patch = item.subjects.reduce((draft, subject) => {
          const approved = approveLonePendingSubject(draft, subject.subjectId);
          return { ...draft, ...approved };
        }, {
          gradeAdjustmentSubjectIds: current.gradeAdjustmentSubjectIds,
          allowFinalExamSubjectIds: current.allowFinalExamSubjectIds,
          failedSubjectIds: current.failedSubjectIds,
        });
        const draft = { ...current, ...patch, ...(shouldAutoMarkAsDiscussed(patch) ? { discussed: true } : {}) };
        next[item.enrollmentId] = draft;
        changedIds.push(item.enrollmentId);
      }
      if (changedIds.length === 0) {
        throw new Error("Não foi possível localizar os estudantes selecionados nesta turma.");
      }
      draftsRef.current = next;
      setDrafts(next);
      patchWorkspace?.((current) => ({
        ...current,
        students: current.students.map((student) => {
          const draft = next[student.enrollmentId];
          if (!draft || !changedIds.includes(student.enrollmentId)) return student;
          return {
            ...student,
            discussed: draft.discussed,
            gradeAdjustmentSubjectIds: [...draft.gradeAdjustmentSubjectIds],
            allowFinalExamSubjectIds: [...draft.allowFinalExamSubjectIds],
            failedSubjectIds: [...draft.failedSubjectIds],
          };
        }),
      }));
      const results = await Promise.all(changedIds.map((id) => saveStudent(id)));
      if (results.some((saved) => !saved)) {
        throw new Error("Não foi possível salvar todas as aprovações. Revise os estudantes com erro e tente novamente.");
      }
      await reload();
      setLonePendingConfirmOpen(false);
      const subjectWord = lonePendingSubjectCount === 1 ? "a disciplina pendente" : `as ${lonePendingSubjectCount} disciplinas pendentes`;
      const marked = lonePendingSubjectCount === 1 ? "marcada" : "marcadas";
      toast.success(
        changedIds.length === 1
          ? `1 estudante teve ${subjectWord} ${marked} como Aprovar.`
          : `${changedIds.length} estudantes tiveram ${subjectWord} ${marked} como Aprovar.`,
      );
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Falha ao aprovar as disciplinas pendentes.");
    } finally {
      setApplyingLonePending(false);
    }
  }

  async function completeClass() {
    if (completing) return;
    setCompleting(true);
    setActionError("");
    try {
      const results = await Promise.all(Object.keys(draftsRef.current).map(saveStudent));
      if (results.some((saved) => !saved)) throw new Error("Não foi possível salvar todas as alterações. Revise os estudantes com erro e tente concluir novamente.");
      await councilFetch(`/api/class-councils/${councilId}/classes/${classId}/complete`, { method: "POST", body: "{}" });
      setCompletionDialogOpen(false);
      if (patchWorkspace) {
        patchWorkspace((current) => ({ ...current, class: { ...current.class, status: "completed" }, readOnly: true }));
      } else {
        await reload();
      }
      toast.success("Turma concluída com sucesso.");
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Falha ao concluir.");
    } finally {
      setCompleting(false);
    }
  }

  async function reopenClass() {
    if (reopening) return;
    setReopening(true);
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
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Falha ao reabrir a turma.");
    } finally {
      setReopening(false);
    }
  }

  const summaryItems: Array<{ label: string; value: number }> = [
    { label: "Aprovados", value: summary.approved },
    ...(!isThirdGrade ? [{ label: "Progressão parcial", value: summary.partialProgression }] : []),
    { label: "Em recuperação", value: summary.conditionalApproval },
    { label: "Aguardando decisão", value: summary.pendingDecision },
    { label: "Reprovados", value: summary.notApproved },
    { label: "Para deliberação", value: summary.forDeliberation },
  ];

  const filterOptions: Array<{ value: typeof statusFilter; label: string }> = [
    { value: "deliberation", label: `Para deliberação (${summary.forDeliberation})` },
    { value: "all", label: `Todos (${summary.total})` },
    { value: "pending_decision", label: `Aguardando decisão (${summary.pendingDecision})` },
    { value: "conditional_approval", label: `Em recuperação (${summary.conditionalApproval})` },
    { value: "failed_grade", label: `Reprovado por nota (${summary.failedGrade})` },
    { value: "failed_attendance", label: `Reprovado por frequência (${summary.failedAttendance})` },
    ...(!isThirdGrade ? [{ value: "partial_progression" as const, label: `Progressão parcial (${summary.partialProgression})` }] : []),
    { value: "approved", label: `Aprovados (${summary.approved})` },
  ];

  const base = `/hub/conselhos/${councilId}/turmas/${classId}`;
  const reports = [
    { href: `${base}/imprimir`, label: "Relatório de decisões", description: "Decisões do conselho final por estudante", icon: Printer },
    { href: `${base}/recuperacao/imprimir`, label: "Estudantes em recuperação", description: "Quem deve comparecer para prova pendente", icon: ClipboardList },
    { href: `${base}/fluxo/imprimir`, label: "Relatório de fluxo", description: "Aprovação no fluxo do conselho final", icon: BarChart3 },
    { href: `${base}/divulgacao/imprimir`, label: "Divulgação alunos", description: "Situação de cada estudante", icon: Megaphone },
    { href: `${base}/divulgacao-professores/imprimir`, label: "Divulgação professores", description: "Pendências por disciplina", icon: GraduationCap },
    { href: `${base}/ajustes/imprimir`, label: "Ajustes de nota", description: "Decisões por disciplina do conselho", icon: ClipboardList },
  ];

  const distribution = [
    { label: "Aprovados", count: summary.approved, color: "bg-emerald-500" },
    { label: "Aprovado com progressão parcial", count: summary.partialProgression, color: "bg-amber-500" },
    { label: "Em recuperação", count: summary.conditionalApproval, color: "bg-violet-500" },
    { label: "Aguardando decisão", count: summary.pendingDecision, color: "bg-orange-500" },
    { label: "Reprovado por nota", count: summary.failedGrade, color: "bg-rose-500" },
    { label: "Reprovado por frequência", count: summary.failedAttendance, color: "bg-rose-700" },
    { label: "Desistentes", count: summary.dropout, color: "bg-red-800" },
    { label: "Transferidos", count: summary.transferred, color: "bg-sky-400" },
  ].filter((item) => item.count > 0);

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 min-[1800px]:max-w-[1600px] min-[2400px]:max-w-[1800px]">
      <StartClassDialog open={startDialogOpen} onOpenChange={setStartDialogOpen} data={initialData} councilId={councilId} classId={classId} reload={reload} />
      <AlertDialog open={completionDialogOpen} onOpenChange={(open) => { if (!completing) setCompletionDialogOpen(open); }}>
        <AlertDialogContent className="sm:max-w-xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Concluir a turma {initialData.class.display_name}?</AlertDialogTitle>
            <AlertDialogDescription>Confira as decisões do conselho final antes de concluir.</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {summaryItems.map((item) => <div key={item.label} className="rounded-xl border bg-muted/30 p-3"><p className="text-xl font-bold">{item.value}</p><p className="text-sm text-muted-foreground">{item.label}</p></div>)}
          </div>
          {summary.pendingDecision > 0 && <p className="rounded-xl border border-orange-200 bg-orange-50 p-3 text-sm text-orange-900">Há {summary.pendingDecision} {summary.pendingDecision === 1 ? "estudante aguardando" : "estudantes aguardando"} decisão do conselho.</p>}
          {initialData.participants.length < 1 ? <p className="text-sm text-destructive">Adicione pelo menos um participante antes de concluir a turma.</p> : <p className="text-sm text-muted-foreground">{initialData.participants.length} participante(s) registrado(s).</p>}
          {actionError && <p className="text-sm text-destructive">{actionError}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={completing}>Cancelar</AlertDialogCancel>
            {initialData.participants.length < 1
              ? <Button type="button" onClick={() => { setCompletionDialogOpen(false); setActiveTab("participants"); }}>Ir para participantes</Button>
              : <Button type="button" disabled={completing || hasPendingSaves} onClick={() => void completeClass()}>{completing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}Confirmar conclusão</Button>}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog open={lonePendingConfirmOpen} onOpenChange={(open) => { if (!applyingLonePending) setLonePendingConfirmOpen(open); }}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Aprovar disciplinas pendentes?</DialogTitle>
            <DialogDescription>
              A aprovação vale só para estudantes com exatamente {lonePendingSubjectCount === 1 ? "1 disciplina pendente" : `${lonePendingSubjectCount} disciplinas pendentes`}. Clique em um estudante para deixá-lo de fora. Quem já tem alguma dessas disciplinas marcada como Reprovar permanece excluído deste ajuste.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div role="radiogroup" aria-label="Quantidade de disciplinas pendentes" className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
              {PENDING_SUBJECT_COUNTS.map((count) => {
                const selected = lonePendingSubjectCount === count;
                const available = lonePendingPlans[count].approved.length;
                return (
                  <button
                    key={count}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={applyingLonePending}
                    onClick={() => chooseLonePendingSubjectCount(count)}
                    className={`rounded-md px-2 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 ${
                      selected
                        ? "bg-background text-foreground shadow-sm"
                        : "text-muted-foreground hover:bg-background/60 hover:text-foreground"
                    }`}
                  >
                    <span className="block">{count} {count === 1 ? "disciplina" : "disciplinas"}</span>
                    <span className="block text-[11px] font-normal tabular-nums text-muted-foreground">{available}</span>
                  </button>
                );
              })}
            </div>
            <LonePendingSelectableList
              items={lonePendingPlan.approved}
              subjectCount={lonePendingSubjectCount}
              selectedIds={lonePendingSelectedIds}
              disabled={applyingLonePending}
              onToggle={toggleLonePendingStudent}
            />
            <LonePendingLockedList items={lonePendingPlan.skippedReprove} />
          </div>
          {actionError && <p className="text-sm text-destructive">{actionError}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={applyingLonePending} onClick={() => setLonePendingConfirmOpen(false)}>Cancelar</Button>
            <Button
              type="button"
              disabled={applyingLonePending || [...lonePendingSelectedIds].length === 0}
              onClick={() => void applyLonePendingApprovals()}
              className="bg-emerald-600 text-white hover:bg-emerald-700"
            >
              {applyingLonePending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
              {applyingLonePending ? "Aplicando" : `Confirmar aprovação (${lonePendingSelectedIds.size})`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <Button
            variant="ghost"
            className="mb-2 -ml-3"
            onClick={() => {
              void flushPendingSaves().then((saved) => {
                if (!saved) {
                  toast.error("Não foi possível salvar todas as decisões. Tente novamente antes de sair.");
                  return;
                }
                router.push(`/hub/conselhos/${councilId}`);
              });
            }}
          >
            <ArrowLeft className="h-4 w-4" />Voltar ao conselho
          </Button>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold">Turma {initialData.class.display_name}</h1>
            <Badge variant="secondary" className={classStatusBadgeClass(initialData.class.status)}>{classStatusLabel(initialData.class.status)}</Badge>
            <Badge variant="outline" className="border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-200">Conselho final</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{initialData.class.official_code} · {initialData.students.length} estudantes</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline"><Printer className="h-4 w-4" />Relatórios<ChevronDown className="h-4 w-4 opacity-70" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent className="w-72">
              {reports.map((report, index) => (
                <div key={report.href}>
                  {index === 2 && <DropdownMenuSeparator />}
                  <DropdownMenuItem asChild>
                    <Link href={report.href} className="items-start">
                      <report.icon className="mt-0.5 h-4 w-4 text-muted-foreground" />
                      <div className="min-w-0"><p className="font-medium leading-tight">{report.label}</p><p className="mt-0.5 text-xs text-muted-foreground">{report.description}</p></div>
                    </Link>
                  </DropdownMenuItem>
                </div>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {!initialData.readOnly && (
            <Button
              type="button"
              variant="outline"
              onClick={openLonePendingConfirm}
              disabled={applyingLonePending || hasPendingSaves || lonePendingActionCount === 0}
              title={lonePendingActionCount === 0
                ? "Nenhum estudante desta turma tem 1, 2 ou 3 disciplinas pendentes."
                : "Escolher 1, 2 ou 3 disciplinas pendentes e confirmar quem terá essas disciplinas marcadas como Aprovar."}
              className={lonePendingApprovedCount > 0 ? "border-emerald-300 bg-emerald-50/70 text-emerald-900 hover:bg-emerald-100/80 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200 dark:hover:bg-emerald-950/70" : ""}
            >
              {applyingLonePending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
              Aprovar disciplinas
              {lonePendingApprovedCount > 0 && (
                <Badge variant="secondary" className="ml-0.5 bg-emerald-600 px-1.5 py-0 text-[11px] text-white tabular-nums">
                  {lonePendingApprovedCount}
                </Badge>
              )}
            </Button>
          )}
          {!initialData.readOnly && <Button onClick={() => setCompletionDialogOpen(true)} disabled={completing || hasPendingSaves}><CheckCircle2 className="h-4 w-4" />Concluir turma</Button>}
          {initialData.class.status === "completed" && initialData.council.status !== "completed" && <Button variant="outline" onClick={() => void reopenClass()} disabled={reopening}><RotateCcw className="h-4 w-4" />Reabrir turma</Button>}
          {initialData.class.status === "completed" && initialData.nextClass && <Button onClick={() => {
            void flushPendingSaves().then((saved) => {
              if (!saved) {
                toast.error("Não foi possível salvar todas as decisões. Tente novamente antes de sair.");
                return;
              }
              router.push(`/hub/conselhos/${councilId}/turmas/${initialData.nextClass!.id}`);
            });
          }}><ArrowRight className="h-4 w-4" />Próxima turma</Button>}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 px-4 py-2.5">
        <p className="text-xs text-muted-foreground">
          {considerItineraries
            ? "Itinerários formativos estão contando normalmente nas decisões do conselho final."
            : "Itinerários formativos abaixo de 24 pontos não reprovam e entram automaticamente como aprovados."}
        </p>
        <ItineraryToggleControl checked={considerItineraries} disabled={initialData.council.status === "completed"} saving={savingSettings} onChange={(next) => void updateItineraries(next)} />
      </div>

      <section className="mb-4 rounded-2xl border bg-white px-4 py-3 shadow-sm dark:bg-card">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between lg:gap-6">
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <strong className="tabular-nums">{summary.approved}</strong>
              <span className="text-muted-foreground">aprovados</span>
            </span>
            {!isThirdGrade && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                <strong className="tabular-nums">{summary.partialProgression}</strong>
                <span className="text-muted-foreground">em progressão parcial</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-violet-500" />
              <strong className="tabular-nums">{summary.conditionalApproval}</strong>
              <span className="text-muted-foreground">em recuperação</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-orange-500" />
              <strong className="tabular-nums">{summary.pendingDecision}</strong>
              <span className="text-muted-foreground">aguardando decisão</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-rose-500" />
              <strong className="tabular-nums">{summary.notApproved}</strong>
              <span className="text-muted-foreground">reprovados</span>
            </span>
            <span className="inline-flex items-center gap-4">
              <span className="hidden h-4 w-px bg-foreground/25 sm:block" aria-hidden="true" />
              <span className="inline-flex items-center gap-1.5">
                <strong className="tabular-nums">{summary.forDeliberation}</strong>
                <span className="text-muted-foreground">para deliberação</span>
              </span>
            </span>
          </div>
          <div className="w-full shrink-0 lg:w-[22rem]">
            <FlowTargetBar
              summary={schoolFlowSummary}
              label="Fluxo da escola"
              editable={initialData.council.status !== "completed"}
              saving={savingSettings}
              onSaveTarget={updateFlowTarget}
              compact
            />
          </div>
        </div>
      </section>

      {actionError && <div className="mb-4 flex items-center gap-2 rounded-xl bg-destructive/10 p-3 text-sm text-destructive"><AlertCircle className="h-4 w-4" />{actionError}</div>}
      {initialData.readOnly && <div className="mb-4 flex items-center gap-2 rounded-xl border bg-muted/60 p-3 text-sm"><CheckCircle2 className="h-4 w-4" /><span><strong>Reunião concluída.</strong> As decisões do conselho final estão protegidas.</span></div>}

      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as Tab)}>
        <TabsList className="mx-auto mb-5 flex h-auto w-full max-w-5xl justify-start gap-1.5 overflow-x-auto overflow-y-hidden rounded-2xl border bg-muted/70 p-2 group-data-[orientation=horizontal]/tabs:h-auto!">
          {tabs.map(({ value, label, icon: Icon }) => (
            <TabsTrigger key={value} value={value} className="h-12 min-w-max flex-1 rounded-lg px-5 text-[15px]"><Icon className="h-[18px] w-[18px]" /><span>{label}</span></TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="students">
          <div className="grid overflow-hidden rounded-2xl border bg-white lg:grid-cols-[360px_minmax(0,1fr)] dark:bg-card">
            <aside className="flex max-h-[min(50vh,28rem)] min-h-0 flex-col overflow-hidden border-b lg:h-0 lg:max-h-none lg:min-h-full lg:border-b-0 lg:border-r">
              <div className="grid shrink-0 gap-2 border-b p-3">
                <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as typeof statusFilter)}>
                  <SelectTrigger aria-label="Filtrar estudantes" className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>{filterOptions.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
                </Select>
                <Select value={studentOrder} onValueChange={(value) => setStudentOrder(value as "priority" | "report")}>
                  <SelectTrigger aria-label="Ordenar estudantes" className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="priority">Prioridade de deliberação</SelectItem>
                    <SelectItem value="report">Ordem do relatório (SIGEduc)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-2">
                {students.map((student) => {
                  const evaluation = evaluations.get(student.enrollmentId)!;
                  const isSelected = selected?.enrollmentId === student.enrollmentId;
                  return (
                    <button
                      key={student.enrollmentId}
                      type="button"
                      onClick={() => chooseStudent(student.enrollmentId)}
                      className={`mb-1 flex w-full items-start justify-between gap-2 rounded-xl p-3 text-left transition ${isSelected ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{student.name}</span>
                        <span className={`mt-1 inline-flex rounded px-1.5 py-0.5 text-xs font-medium ${closingStatusClass(evaluation.status, isSelected)}`}>
                          {closingStatusLabel(evaluation.status, evaluation.gradeLevel)}
                        </span>
                        {(evaluation.pendingExamSubjects.length > 0 || evaluation.failedSubjects.length > 0) && (
                          <span className={`mt-1 block text-[11px] ${isSelected ? "text-primary-foreground/80" : "text-muted-foreground"}`}>
                            {evaluation.failedSubjects.length} reprovada(s) · {evaluation.pendingExamSubjects.length} prova(s) pendente(s)
                          </span>
                        )}
                      </span>
                      {drafts[student.enrollmentId]?.discussed && <Check className="h-4 w-4 shrink-0" />}
                    </button>
                  );
                })}
                {students.length === 0 && <p className="p-4 text-center text-sm text-muted-foreground">Nenhum estudante neste filtro.</p>}
              </div>
            </aside>
            {selected && activeDraft && evaluations.get(selected.enrollmentId) ? (
              <ClosingStudentPanel
                student={selected}
                evaluation={evaluations.get(selected.enrollmentId)!}
                className={initialData.class.display_name}
                draft={activeDraft}
                readOnly={initialData.readOnly}
                state={saveState[selected.enrollmentId] ?? "idle"}
                updateDraft={updateDraft}
                retry={() => void saveStudent(selected.enrollmentId)}
                previous={selectedIndex > 0 ? () => chooseStudent(students[selectedIndex - 1].enrollmentId) : undefined}
                next={selectedIndex >= 0 && selectedIndex < students.length - 1 ? () => chooseStudent(students[selectedIndex + 1].enrollmentId) : undefined}
                councilId={councilId}
                classId={classId}
              />
            ) : <div className="grid place-items-center p-10 text-sm text-muted-foreground">Nenhum estudante neste filtro.</div>}
          </div>
        </TabsContent>
        <TabsContent value="class"><FinalClassAnalysisEditor data={initialData} councilId={councilId} classId={classId} setOperationPending={setOperationPending} /></TabsContent>
        <TabsContent value="occurrences"><ClassOccurrencesPanel councilId={councilId} classId={classId} active={activeTab === "occurrences"} /></TabsContent>
        <TabsContent value="participants"><ParticipantsEditor data={initialData} councilId={councilId} classId={classId} reload={reload} setOperationPending={setOperationPending} /></TabsContent>
        <TabsContent value="views">
          <section className="rounded-2xl border bg-white p-5 dark:bg-card">
            <h2 className="font-semibold">Distribuição das decisões do conselho final</h2>
            <div className="mt-4 space-y-3">
              {distribution.map((row) => {
                const pct = summary.total > 0 ? Math.round((row.count / summary.total) * 1000) / 10 : 0;
                return (
                  <div key={row.label}>
                    <div className="mb-1 flex justify-between text-sm"><span>{row.label}</span><strong>{row.count} · {pct.toLocaleString("pt-BR")}%</strong></div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${row.color}`} style={{ width: `${pct}%` }} /></div>
                  </div>
                );
              })}
            </div>
            <p className="mt-5 border-t pt-4 text-sm text-muted-foreground">
              Fluxo da turma: <strong className="text-foreground">{summary.flowRate === null ? "—" : `${summary.flowRate.toLocaleString("pt-BR")}%`}</strong> ({summary.flowApproved} de {summary.eligible} estudantes)
            </p>
          </section>
        </TabsContent>
      </Tabs>
    </main>
  );
}

function pendingSubjectLabels(item: LonePendingSubjectAction) {
  return item.subjects.map((subject) => shortSubjectName(subject.subjectName)).join(", ");
}

function LonePendingSelectableList({
  items,
  subjectCount,
  selectedIds,
  disabled,
  onToggle,
}: {
  items: LonePendingSubjectAction[];
  subjectCount: PendingSubjectCount;
  selectedIds: Set<string>;
  disabled: boolean;
  onToggle: (enrollmentId: string) => void;
}) {
  const selectedCount = items.filter((item) => selectedIds.has(item.enrollmentId)).length;
  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold">Serão aprovados</h3>
        <p className="text-xs tabular-nums text-muted-foreground">{selectedCount} de {items.length}</p>
      </div>
      {items.length === 0 ? (
        <p className="rounded-lg border bg-muted/20 px-3 py-2 text-sm text-muted-foreground">
          Nenhum estudante com exatamente {subjectCount === 1 ? "1 disciplina pendente" : `${subjectCount} disciplinas pendentes`} para aprovar.
        </p>
      ) : (
        <ul className="max-h-52 overflow-y-auto rounded-lg border border-emerald-200 dark:border-emerald-900">
          {items.map((item) => {
            const selected = selectedIds.has(item.enrollmentId);
            return (
              <li key={item.enrollmentId} className="border-b last:border-b-0">
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={selected}
                  onClick={() => onToggle(item.enrollmentId)}
                  className={`flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-not-allowed ${
                    selected
                      ? "bg-emerald-50/80 hover:bg-emerald-100/80 dark:bg-emerald-950/30 dark:hover:bg-emerald-950/50"
                      : "bg-background text-muted-foreground hover:bg-muted/60"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`grid size-4 shrink-0 place-content-center rounded-[4px] border shadow-xs ${
                      selected
                        ? "border-emerald-700 bg-emerald-700 text-white dark:border-emerald-400 dark:bg-emerald-400 dark:text-emerald-950"
                        : "border-input bg-background"
                    }`}
                  >
                    {selected && <Check className="size-3" strokeWidth={3} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-sm font-medium ${selected ? "text-foreground" : ""}`}>{item.studentName}</span>
                    <span className={`block text-xs font-medium ${selected ? "text-emerald-800 dark:text-emerald-200" : "text-muted-foreground"}`}>
                      {pendingSubjectLabels(item)}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function LonePendingLockedList({ items }: { items: LonePendingSubjectAction[] }) {
  if (items.length === 0) return null;
  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold">Já marcados como Reprovar</h3>
        <p className="text-xs tabular-nums text-muted-foreground">{items.length}</p>
      </div>
      <ul className="max-h-40 overflow-y-auto rounded-lg border border-rose-200 bg-rose-50/50 dark:border-rose-900 dark:bg-rose-950/20">
        {items.map((item) => (
          <li key={item.enrollmentId} className="border-b px-3 py-2.5 text-sm last:border-b-0">
            <span className="block truncate font-medium text-rose-950/80 dark:text-rose-100">{item.studentName}</span>
            <span className="block text-xs font-medium text-rose-800 dark:text-rose-200">{pendingSubjectLabels(item)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1.5 text-xs text-muted-foreground">Esses estudantes não entram no ajuste e não podem ser selecionados.</p>
    </section>
  );
}
