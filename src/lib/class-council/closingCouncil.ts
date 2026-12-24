import { COUNCIL_CRITERIA, type CouncilCriteria } from "./constants";
import { evaluateFinalStudent, type FinalEvaluationOptions, type FinalStudentInput } from "./finalCouncil";
import type {
  ClosingCouncilStatus,
  ClosingCouncilSummary,
  ClosingStudentEvaluation,
  ClosingSubjectDecision,
  ClosingSubjectEvaluation,
  ClosingSubjectSituation,
  FinalResultOverride,
  FinalSubjectEvaluation,
} from "@/types/class-council";

export type ClosingStudentInput = FinalStudentInput & {
  failedSubjectIds?: readonly string[];
  inheritedAdjustmentSubjectIds?: readonly string[];
  discussed?: boolean;
};

const CLOSING_OVERRIDES: ReadonlySet<string> = new Set([
  "approved",
  "partial_progression",
  "conditional_approval",
  "failed_grade",
  "failed_attendance",
]);

export function isClosingCouncil(council: { council_kind?: string | null }): boolean {
  return council.council_kind === "final";
}

function subjectDecision(
  subject: FinalSubjectEvaluation,
  failedIds: ReadonlySet<string>,
  pendingIds: ReadonlySet<string>,
  considerFormativeItineraries: boolean,
): ClosingSubjectDecision | null {
  if (subject.adjustmentSource === "manual") return "approved";
  if (failedIds.has(subject.subjectId)) return "failed";
  if (subject.allowedFinalExam) return "pending_exam";
  const ignored = subject.rawStatus === "not_assessed"
    || (!considerFormativeItineraries && subject.isItinerary && subject.rawStatus === "no_result");
  if (
    pendingIds.has(subject.subjectId)
    && !ignored
    && subject.rawStatus !== "approved"
    && subject.adjustmentSource !== "itinerary"
  ) return "pending_exam";
  return null;
}

function subjectSituation(
  subject: FinalSubjectEvaluation,
  decision: ClosingSubjectDecision | null,
  considerFormativeItineraries: boolean,
): ClosingSubjectSituation {
  if (subject.rawStatus === "not_assessed") return "not_assessed";
  if (!considerFormativeItineraries && subject.isItinerary && subject.rawStatus === "no_result") return "not_assessed";
  if (decision === "approved") return "approved";
  if (decision === "failed") return "failed";
  if (decision === "pending_exam") return "pending_exam";
  if (subject.adjustmentSource === "itinerary") return "approved";
  if (subject.rawStatus === "approved") return "approved";
  // Disciplinas em recuperação final ou com nota ainda não lançada aparecem como prova pendente.
  if (subject.rawStatus === "final_exam" || subject.rawStatus === "no_result") return "pending_exam";
  return "failed";
}

export function evaluateClosingStudent(
  input: ClosingStudentInput,
  options: FinalEvaluationOptions = {},
): ClosingStudentEvaluation {
  const considerFormativeItineraries = options.considerFormativeItineraries ?? false;
  const partialProgressionLimit = options.criteria?.partialProgressionLimit ?? COUNCIL_CRITERIA.partialProgressionLimit;
  const base = evaluateFinalStudent({ ...input, finalResultOverride: null }, options);
  const failedIds = new Set(input.failedSubjectIds ?? []);
  const pendingIds = new Set(input.manualAllowFinalExamSubjectIds ?? []);
  const inheritedIds = new Set(input.inheritedAdjustmentSubjectIds ?? []);

  const subjects: ClosingSubjectEvaluation[] = base.subjects.map((subject) => {
    const decision = subjectDecision(subject, failedIds, pendingIds, considerFormativeItineraries);
    const situation = subjectSituation(subject, decision, considerFormativeItineraries);
    const ignored = situation === "not_assessed";
    return {
      subjectId: subject.subjectId,
      subjectName: subject.subjectName,
      isItinerary: subject.isItinerary,
      accumulatedPoints: subject.accumulatedPoints,
      annualAverage: subject.annualAverage,
      situation,
      decision,
      inherited: decision !== null && inheritedIds.has(subject.subjectId),
      itineraryAdjustment: subject.adjustmentSource === "itinerary",
      canDecide: !ignored && subject.rawStatus !== "approved" && subject.adjustmentSource !== "itinerary",
    };
  });

  const failedSubjects = subjects.filter((subject) => subject.situation === "failed");
  const pendingExamSubjects = subjects.filter((subject) => subject.situation === "pending_exam");
  const approvedByDecisionSubjects = subjects.filter((subject) => subject.decision === "approved");
  const failedCount = failedSubjects.length;
  const pendingCount = pendingExamSubjects.length;
  const isThirdGrade = input.gradeLevel === 3;

  let automaticStatus: ClosingCouncilStatus;
  if (base.status === "transferred") {
    automaticStatus = "transferred";
  } else if (base.status === "dropout") {
    automaticStatus = "dropout";
  } else if (base.automaticStatus === "failed_attendance") {
    automaticStatus = "failed_attendance";
  } else if (isThirdGrade) {
    if (failedCount > 0) automaticStatus = "failed_grade";
    else if (pendingCount > 0) automaticStatus = "pending_decision";
    else automaticStatus = "approved";
  } else if (failedCount > partialProgressionLimit) {
    automaticStatus = "failed_grade";
  } else if (pendingCount > 0 && (failedCount + pendingCount > partialProgressionLimit || failedCount === 0)) {
    automaticStatus = "pending_decision";
  } else if (failedCount > 0) {
    automaticStatus = "partial_progression";
  } else {
    automaticStatus = "approved";
  }

  const override = input.finalResultOverride;
  const inactive = automaticStatus === "transferred" || automaticStatus === "dropout";
  const sanitizedOverride: FinalResultOverride | null = override
    && CLOSING_OVERRIDES.has(override)
    && !(isThirdGrade && override === "partial_progression")
    && !inactive
    ? override
    : null;
  const status: ClosingCouncilStatus = sanitizedOverride ?? automaticStatus;
  const isManualOverride = sanitizedOverride !== null && sanitizedOverride !== automaticStatus;

  let reasonLabel: string | null = null;
  if (status === "failed_attendance") {
    reasonLabel = "Frequência abaixo de 75%";
  } else if (status === "failed_grade") {
    reasonLabel = isThirdGrade
      ? `${failedCount} ${failedCount === 1 ? "disciplina reprovada" : "disciplinas reprovadas"}`
      : `${failedCount} disciplinas reprovadas`;
  } else if (status === "partial_progression") {
    reasonLabel = `${failedCount} ${failedCount === 1 ? "disciplina reprovada" : "disciplinas reprovadas"} para o próximo ano`;
  } else if (status === "conditional_approval") {
    reasonLabel = "Aprovação condicionada ao comparecimento para prova pendente";
  } else if (status === "pending_decision") {
    reasonLabel = `${pendingCount} ${pendingCount === 1 ? "prova pendente" : "provas pendentes"} aguardando decisão`;
  } else if (status === "dropout") {
    reasonLabel = "Desistente";
  } else if (status === "transferred") {
    reasonLabel = "Fora do fluxo";
  }

  const deliberationCase = status !== "transferred" && status !== "approved";
  const needsDeliberation = !input.discussed && deliberationCase;

  return {
    status,
    automaticStatus,
    isManualOverride,
    gradeLevel: input.gradeLevel,
    reasonLabel,
    needsDeliberation,
    deliberationCase,
    subjects,
    failedSubjects,
    pendingExamSubjects,
    approvedByDecisionSubjects,
    countsAsFlowApproved: status === "approved" || status === "partial_progression" || status === "pending_decision" || status === "conditional_approval",
    countsInFlowDenominator: status !== "transferred",
  };
}

export function approveDecidableSubjects(
  subjects: readonly Pick<ClosingSubjectEvaluation, "subjectId" | "canDecide">[],
  draft: {
    gradeAdjustmentSubjectIds: readonly string[];
    allowFinalExamSubjectIds: readonly string[];
    failedSubjectIds: readonly string[];
  },
) {
  const approved = new Set(draft.gradeAdjustmentSubjectIds);
  for (const subject of subjects) {
    if (subject.canDecide) approved.add(subject.subjectId);
  }
  return {
    gradeAdjustmentSubjectIds: [...approved],
    allowFinalExamSubjectIds: draft.allowFinalExamSubjectIds.filter((id) => !approved.has(id)),
    failedSubjectIds: draft.failedSubjectIds.filter((id) => !approved.has(id)),
  };
}

export type PendingSubjectCount = 1 | 2 | 3;

export type LonePendingSubjectAction = {
  enrollmentId: string;
  studentName: string;
  subjects: Array<{ subjectId: string; subjectName: string }>;
};

export type LonePendingSubjectPlan = {
  approved: LonePendingSubjectAction[];
  skippedReprove: LonePendingSubjectAction[];
};

function unresolvedClosingSubjects(evaluation: ClosingStudentEvaluation) {
  return evaluation.subjects.filter((subject) => subject.situation === "pending_exam" || subject.situation === "failed");
}

export function approveLonePendingSubject(
  draft: {
    gradeAdjustmentSubjectIds: readonly string[];
    allowFinalExamSubjectIds: readonly string[];
    failedSubjectIds: readonly string[];
  },
  subjectId: string,
) {
  const approved = new Set(draft.gradeAdjustmentSubjectIds);
  approved.add(subjectId);
  return {
    gradeAdjustmentSubjectIds: [...approved],
    allowFinalExamSubjectIds: draft.allowFinalExamSubjectIds.filter((id) => id !== subjectId),
    failedSubjectIds: draft.failedSubjectIds.filter((id) => id !== subjectId),
  };
}

export function planLonePendingSubjectApprovals(
  students: ReadonlyArray<{ enrollmentId: string; name: string; evaluation: ClosingStudentEvaluation }>,
  subjectCount: PendingSubjectCount = 1,
): LonePendingSubjectPlan {
  const approved: LonePendingSubjectAction[] = [];
  const skippedReprove: LonePendingSubjectAction[] = [];
  for (const student of students) {
    const { evaluation } = student;
    if (evaluation.status === "dropout" || evaluation.status === "transferred" || evaluation.status === "failed_attendance") {
      continue;
    }
    const unresolved = unresolvedClosingSubjects(evaluation)
      .slice()
      .sort((a, b) => a.subjectName.localeCompare(b.subjectName, "pt-BR"));
    if (unresolved.length !== subjectCount) continue;
    if (unresolved.some((subject) => !subject.canDecide)) continue;
    const row = {
      enrollmentId: student.enrollmentId,
      studentName: student.name,
      subjects: unresolved.map((subject) => ({ subjectId: subject.subjectId, subjectName: subject.subjectName })),
    };
    if (unresolved.some((subject) => subject.decision === "failed")) {
      skippedReprove.push(row);
      continue;
    }
    approved.push(row);
  }
  const byName = (a: LonePendingSubjectAction, b: LonePendingSubjectAction) => a.studentName.localeCompare(b.studentName, "pt-BR");
  return {
    approved: approved.sort(byName),
    skippedReprove: skippedReprove.sort(byName),
  };
}

export function closingStatusLabel(status: ClosingCouncilStatus, gradeLevel?: 1 | 2 | 3 | null): string {
  if (status === "approved") return "Aprovado";
  if (status === "partial_progression") return "Aprovado com progressão parcial";
  if (status === "conditional_approval") return "Em recuperação";
  if (status === "pending_decision") return "Aguardando decisão";
  if (status === "failed_grade") return gradeLevel === 3 ? "Reprovado" : "Reprovado por nota";
  if (status === "failed_attendance") return gradeLevel === 3 ? "Reprovado" : "Reprovado por frequência";
  if (status === "dropout") return "Desistente";
  return "Transferido(a)";
}

export function closingSubjectSituationLabel(subject: ClosingSubjectEvaluation): string {
  if (subject.situation === "not_assessed") return "Sem avaliação";
  if (subject.situation === "approved") {
    if (subject.decision === "approved") return subject.inherited ? "Aprovado (4º bim.)" : "Aprovado (Conselho)";
    if (subject.itineraryAdjustment) return "Aprovado (Itinerário)";
    return "Aprovado";
  }
  if (subject.situation === "pending_exam") return "Prova pendente";
  return "Reprovado";
}

const CLOSING_PRIORITY: Record<ClosingCouncilStatus, number> = {
  pending_decision: 7,
  failed_grade: 6,
  failed_attendance: 5,
  conditional_approval: 4,
  partial_progression: 3,
  dropout: 2,
  approved: 1,
  transferred: 0,
};

export function compareClosingStudentPriority(
  a: { name: string; evaluation: ClosingStudentEvaluation },
  b: { name: string; evaluation: ClosingStudentEvaluation },
): number {
  const deliberationDiff = Number(b.evaluation.needsDeliberation) - Number(a.evaluation.needsDeliberation);
  if (deliberationDiff) return deliberationDiff;
  const statusDiff = CLOSING_PRIORITY[b.evaluation.status] - CLOSING_PRIORITY[a.evaluation.status];
  if (statusDiff) return statusDiff;
  return a.name.localeCompare(b.name, "pt-BR");
}

export function summarizeClosingCouncil(evaluations: readonly ClosingStudentEvaluation[]): ClosingCouncilSummary {
  const summary: ClosingCouncilSummary = {
    total: evaluations.length,
    approved: 0,
    partialProgression: 0,
    conditionalApproval: 0,
    pendingDecision: 0,
    notApproved: 0,
    failedGrade: 0,
    failedAttendance: 0,
    dropout: 0,
    transferred: 0,
    forDeliberation: 0,
    flowApproved: 0,
    eligible: 0,
    flowRate: null,
  };
  for (const item of evaluations) {
    if (item.status === "approved") summary.approved += 1;
    else if (item.status === "partial_progression") summary.partialProgression += 1;
    else if (item.status === "conditional_approval") summary.conditionalApproval += 1;
    else if (item.status === "pending_decision") summary.pendingDecision += 1;
    else if (item.status === "failed_grade") summary.failedGrade += 1;
    else if (item.status === "failed_attendance") summary.failedAttendance += 1;
    else if (item.status === "dropout") summary.dropout += 1;
    else if (item.status === "transferred") summary.transferred += 1;
    if (item.needsDeliberation) summary.forDeliberation += 1;
    if (item.countsInFlowDenominator) summary.eligible += 1;
    if (item.countsAsFlowApproved) summary.flowApproved += 1;
  }
  summary.notApproved = summary.failedGrade + summary.failedAttendance + summary.dropout;
  summary.flowRate = summary.eligible > 0 ? Math.round((summary.flowApproved / summary.eligible) * 1000) / 10 : null;
  return summary;
}

export function closingEvaluationInput(
  student: {
    attendanceRate: number | null;
    enrollmentStatus?: string | null;
    attendanceSituation: FinalStudentInput["attendanceSituation"];
    finalResultOverride?: FinalResultOverride | null;
    gradeAdjustmentSubjectIds?: string[];
    allowFinalExamSubjectIds?: string[];
    failedSubjectIds?: string[];
    inheritedAdjustmentSubjectIds?: string[];
    discussed?: boolean;
    results: Array<{ subject_id: string; subjectName: string; term: number; grade: number | null; grade_marker: string | null }>;
  },
  gradeLevel: 1 | 2 | 3 | null,
): ClosingStudentInput {
  return {
    gradeLevel,
    attendanceRate: student.attendanceRate,
    enrollmentStatus: student.enrollmentStatus ?? null,
    attendanceSituation: student.attendanceSituation,
    finalResultOverride: student.finalResultOverride ?? null,
    manualAdjustmentSubjectIds: student.gradeAdjustmentSubjectIds ?? [],
    manualAllowFinalExamSubjectIds: student.allowFinalExamSubjectIds ?? [],
    failedSubjectIds: student.failedSubjectIds ?? [],
    inheritedAdjustmentSubjectIds: student.inheritedAdjustmentSubjectIds ?? [],
    discussed: student.discussed,
    results: student.results.map((item) => ({
      subjectId: item.subject_id,
      subjectName: item.subjectName,
      term: item.term,
      grade: item.grade,
      gradeMarker: item.grade_marker,
    })),
  };
}

export type ClosingCriteria = Pick<CouncilCriteria, "partialProgressionLimit">;

export type ClosingFlowTargetSummary = {
  flowRate: number | null;
  targetRate: number | null;
  targetGapPoints: number | null;
  flowApproved: number;
  eligible: number;
  noResult: number;
  studentsNeededForTarget: number;
};

export function closingFlowTargetSummary(
  counts: { eligible: number; flowApproved: number },
  targetRate: number | null | undefined,
): ClosingFlowTargetSummary {
  const normalizedTarget = typeof targetRate === "number" && Number.isFinite(targetRate) ? targetRate : null;
  const flowRate = counts.eligible > 0 ? Math.round((counts.flowApproved / counts.eligible) * 1000) / 10 : null;
  const targetGapPoints = flowRate !== null && normalizedTarget !== null ? Math.round((flowRate - normalizedTarget) * 10) / 10 : null;
  const requiredApproved = normalizedTarget !== null && counts.eligible > 0 ? Math.ceil((normalizedTarget / 100) * counts.eligible - 1e-9) : 0;
  return {
    flowRate,
    targetRate: normalizedTarget,
    targetGapPoints,
    flowApproved: counts.flowApproved,
    eligible: counts.eligible,
    noResult: 0,
    studentsNeededForTarget: normalizedTarget !== null && counts.eligible > 0 ? Math.max(0, requiredApproved - counts.flowApproved) : 0,
  };
}
