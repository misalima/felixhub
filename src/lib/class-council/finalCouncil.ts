import { COUNCIL_CRITERIA, type CouncilCriteria } from "./constants";
import { isNotAssessedGradeMarker, isSpecialGradeResult } from "./gradeResults";
import { normalizeTechnicalText } from "./normalize";
import type {
  AttendanceSituation,
  FinalAdjustmentSource,
  FinalCouncilSummary,
  FinalResultOverride,
  FinalStudentEvaluation,
  FinalStudentStatus,
  FinalSubjectEvaluation,
  FinalSubjectStatus,
} from "@/types/class-council";

const SCHOOL_TERMS = 4;
const FINAL_EXAM_MIN_POINTS = 12;
const FINAL_EXAM_TOTAL_TARGET = 42; // (Soma + 3 * RF) / 7 >= 6.0 => Soma + 3 * RF >= 42
const FINAL_EXAM_WEIGHT = 3;
export const HARD_FINAL_EXAM_THRESHOLD = 8.5;
export const OPTIMISTIC_MISSING_GRADE_MAX_MISSING_POINTS = 7;

const EXACT_ITINERARY_NAMES = new Set([
  "PRATICAS DE MAT E CNT NO TERRITORIO",
  "PRATICAS DE LGG E CHS NO TERRITORIO",
  "TEMAS DE APROFUNDAMENTO MAT E CNT",
  "TEMAS DE APROFUNDAMENTO LGG E CHS",
  "PRATICAS DE INTEGRACAO COM O TERRITORIO (PIT)",
  "TEMAS DE APROFUNDAMENTO CURRICULAR (TAC)",
  "PROJETO DE VIDA",
  "PIT",
  "TAC",
]);

const ABANDONMENT_STATUSES = ["ABANDONO", "ABANDONOU", "DEIXOU DE FREQUENTAR", "EVADIDO"];
const EXCLUDED_MOVEMENT_STATUSES = ["TRANSFERIDO", "TRANSFERIDA", "FALECIDO", "FALECIDA", "CANCELADO", "CANCELADA"];

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function ceil1(value: number): number {
  return Math.ceil((value - 1e-9) * 10) / 10;
}

function percentage(numerator: number, denominator: number): number | null {
  return denominator > 0 ? Math.round((numerator / denominator) * 1000) / 10 : null;
}

function matchesEnrollmentStatus(status: string, values: string[]) {
  return values.some((value) => status === value || status.includes(value));
}

export function isFormativeItinerarySubject(subjectName: string): boolean {
  const normalized = normalizeTechnicalText(subjectName);
  if (!normalized) return false;
  if (EXACT_ITINERARY_NAMES.has(normalized)) return true;
  if (normalized.startsWith("TEMAS DE APROFUNDAMENTO")) return true;
  if (normalized.startsWith("PRATICAS DE ")) return true;
  if (normalized.startsWith("ELETIVA")) return true;
  if (normalized.includes("ITINERARIO FORMATIVO")) return true;
  if (normalized.includes("(PIT)") || normalized.includes("(TAC)")) return true;
  return false;
}

export type FinalStudentInput = {
  gradeLevel: 1 | 2 | 3 | null;
  attendanceRate: number | null;
  enrollmentStatus: string | null;
  attendanceSituation: AttendanceSituation;
  finalResultOverride?: FinalResultOverride | null;
  manualAdjustmentSubjectIds?: readonly string[];
  manualAllowFinalExamSubjectIds?: readonly string[];
  results: Array<{
    subjectId: string;
    subjectName: string;
    term: number;
    grade: number | null;
    gradeMarker?: string | null;
  }>;
};

export type FinalEvaluationOptions = {
  considerFormativeItineraries?: boolean;
  criteria?: Pick<CouncilCriteria, "annualRequiredPoints" | "partialProgressionLimit" | "attendanceRetentionThreshold">;
};

export function calculateRequiredFinalExamGrade(accumulatedPoints: number): number | null {
  if (accumulatedPoints >= COUNCIL_CRITERIA.annualRequiredPoints) return 0;
  if (accumulatedPoints < FINAL_EXAM_MIN_POINTS) return null;
  const raw = (FINAL_EXAM_TOTAL_TARGET - accumulatedPoints) / FINAL_EXAM_WEIGHT;
  const rounded = ceil1(raw);
  if (rounded > 10) return null;
  return Math.max(0, rounded);
}

export type TermGradeMap = Partial<Record<1 | 2 | 3 | 4, number | null>>;

export type SuggestedTermAdjustment = {
  term: 1 | 2 | 3 | 4 | null;
  currentGrade: number | null;
  suggestedGrade: number | null;
};

export function calculateSuggestedTermAdjustment(
  termGrades: TermGradeMap | null | undefined,
  missingPoints: number,
): SuggestedTermAdjustment {
  if (!termGrades) {
    return { term: null, currentGrade: null, suggestedGrade: null };
  }
  const delta = round2(Math.max(0, missingPoints));
  if (delta <= 0) {
    return { term: null, currentGrade: null, suggestedGrade: null };
  }

  // No SIGEduc, apenas o 4º bimestre pode ser alterado diretamente; bimestres
  // anteriores só aceitam alteração via recuperação, que não consta na planilha.
  const fourth = termGrades[4];
  if (typeof fourth === "number" && Number.isFinite(fourth)) {
    const currentGrade = round2(fourth);
    const suggestedGrade = round2(currentGrade + delta);
    if (suggestedGrade < 10) {
      return { term: 4, currentGrade, suggestedGrade };
    }
  }

  return { term: null, currentGrade: null, suggestedGrade: null };
}

export function evaluateFinalStudent(
  input: FinalStudentInput,
  options: FinalEvaluationOptions = {},
): FinalStudentEvaluation {
  const considerFormativeItineraries = options.considerFormativeItineraries ?? false;
  const annualRequiredPoints = options.criteria?.annualRequiredPoints ?? COUNCIL_CRITERIA.annualRequiredPoints;
  const partialProgressionLimit = options.criteria?.partialProgressionLimit ?? COUNCIL_CRITERIA.partialProgressionLimit;
  const attendanceRetentionThreshold = options.criteria?.attendanceRetentionThreshold ?? COUNCIL_CRITERIA.attendanceRetentionThreshold;
  const manualSet = new Set(input.manualAdjustmentSubjectIds ?? []);
  const manualAllowFinalSet = new Set(input.manualAllowFinalExamSubjectIds ?? []);

  const grouped = new Map<string, { subjectName: string; byTerm: Map<number, { grade: number | null; gradeMarker: string | null }> }>();
  for (const result of input.results) {
    if (result.term < 1 || result.term > SCHOOL_TERMS) continue;
    const entry = grouped.get(result.subjectId) ?? { subjectName: result.subjectName, byTerm: new Map() };
    entry.byTerm.set(result.term, { grade: result.grade, gradeMarker: result.gradeMarker ?? null });
    grouped.set(result.subjectId, entry);
  }

  const subjects: FinalSubjectEvaluation[] = [...grouped.entries()]
    .map(([subjectId, entry]) => {
      let accumulatedPoints = 0;
      let missingTermCount = 0;
      let specialResultCount = 0;
      let notAssessedCount = 0;

      for (let term = 1; term <= SCHOOL_TERMS; term += 1) {
        const item = entry.byTerm.get(term);
        if (typeof item?.grade === "number") {
          accumulatedPoints += item.grade;
        } else if (item && isSpecialGradeResult({ grade: item.grade, gradeMarker: item.gradeMarker })) {
          specialResultCount += 1;
          if (isNotAssessedGradeMarker(item.gradeMarker)) notAssessedCount += 1;
        } else {
          missingTermCount += 1;
        }
      }

      const roundedPoints = round2(accumulatedPoints);
      const isItinerary = isFormativeItinerarySubject(entry.subjectName);
      const allTermsNumeric = missingTermCount === 0 && specialResultCount === 0;
      const annualAverage = allTermsNumeric ? round2(roundedPoints / SCHOOL_TERMS) : null;
      const missingPoints = round2(Math.max(0, annualRequiredPoints - roundedPoints));
      const missingPointsForFinal = round2(Math.max(0, FINAL_EXAM_MIN_POINTS - roundedPoints));
      const notAssessed = notAssessedCount === SCHOOL_TERMS || (notAssessedCount > 0 && missingTermCount === 0 && roundedPoints === 0 && specialResultCount === notAssessedCount);
      const pendingGradeTermCount = missingTermCount + (specialResultCount - notAssessedCount);

      let rawStatus: FinalSubjectStatus;
      let requiredFinalExamGrade: number | null = null;

      if (notAssessed) {
        rawStatus = "not_assessed";
      } else if (roundedPoints >= annualRequiredPoints) {
        rawStatus = "approved";
      } else if (pendingGradeTermCount > 0) {
        const maxPossiblePoints = roundedPoints + pendingGradeTermCount * 10;
        // Só reprova antecipadamente se mesmo tirando 10 nas notas faltantes não alcançar o piso da final (12 pts).
        rawStatus = maxPossiblePoints < FINAL_EXAM_MIN_POINTS ? "failed" : "no_result";
      } else if (roundedPoints >= FINAL_EXAM_MIN_POINTS) {
        rawStatus = "final_exam";
        requiredFinalExamGrade = calculateRequiredFinalExamGrade(roundedPoints);
      } else {
        rawStatus = "failed";
      }

      const ignoredItineraryNoResult = !considerFormativeItineraries && isItinerary && rawStatus === "no_result";
      const optimisticApproval = rawStatus === "no_result" && missingPoints < OPTIMISTIC_MISSING_GRADE_MAX_MISSING_POINTS;
      const eligibleForAdjustment = rawStatus !== "approved" && rawStatus !== "not_assessed" && !ignoredItineraryNoResult;
      const canBeAdjusted = eligibleForAdjustment && !optimisticApproval;
      let adjustmentSource: FinalAdjustmentSource = null;
      if (eligibleForAdjustment && manualSet.has(subjectId)) {
        adjustmentSource = "manual";
      } else if (canBeAdjusted && !considerFormativeItineraries && isItinerary && (rawStatus === "final_exam" || rawStatus === "failed")) {
        adjustmentSource = "itinerary";
      }

      const needsAdjustment = adjustmentSource !== null;
      const allowedFinalExam = !needsAdjustment && canBeAdjusted && rawStatus === "failed" && manualAllowFinalSet.has(subjectId);
      const countsAsPending = canBeAdjusted && !needsAdjustment;

      return {
        subjectId,
        subjectName: entry.subjectName,
        isItinerary,
        accumulatedPoints: roundedPoints,
        annualAverage,
        missingPoints,
        requiredFinalExamGrade,
        hardFinalExam: (requiredFinalExamGrade !== null && requiredFinalExamGrade > HARD_FINAL_EXAM_THRESHOLD) || allowedFinalExam,
        missingTermCount,
        specialResultCount,
        rawStatus,
        adjustmentSource,
        needsAdjustment,
        allowedFinalExam,
        optimisticApproval,
        missingPointsForFinal,
        countsAsPending,
      };
    })
    .sort((a, b) => a.subjectName.localeCompare(b.subjectName, "pt-BR"));

  const pendingSubjects = subjects.filter((item) => item.countsAsPending);
  const finalExamSubjects = pendingSubjects.filter((item) => item.rawStatus === "final_exam" || item.allowedFinalExam);
  const failedSubjects = pendingSubjects.filter((item) => item.rawStatus === "failed" && !item.allowedFinalExam);
  const noResultSubjects = pendingSubjects.filter((item) => item.rawStatus === "no_result");
  const confirmedPendingCount = finalExamSubjects.length + failedSubjects.length;
  const adjustmentSubjects = subjects.filter((item) => item.needsAdjustment);
  const allowedFinalExamSubjects = subjects.filter((item) => item.allowedFinalExam);
  const manualAdjustmentSubjectIds = subjects
    .filter((item) => item.adjustmentSource === "manual")
    .map((item) => item.subjectId);
  const manualAllowFinalExamSubjectIds = allowedFinalExamSubjects.map((item) => item.subjectId);

  const normalizedEnrollmentStatus = normalizeTechnicalText(input.enrollmentStatus);
  const isTransferred = input.attendanceSituation === "transferred" || matchesEnrollmentStatus(normalizedEnrollmentStatus, EXCLUDED_MOVEMENT_STATUSES);
  const isDropout = !isTransferred && (input.attendanceSituation === "dropout" || matchesEnrollmentStatus(normalizedEnrollmentStatus, ABANDONMENT_STATUSES));
  const retainedByAttendance = typeof input.attendanceRate === "number" && input.attendanceRate < attendanceRetentionThreshold;
  const isThirdGrade = input.gradeLevel === 3;
  const failedByGrades = isThirdGrade ? confirmedPendingCount > 0 : confirmedPendingCount > partialProgressionLimit;

  let automaticStatus: FinalStudentStatus;
  if (isTransferred) {
    automaticStatus = "transferred";
  } else if (isDropout) {
    automaticStatus = "dropout";
  } else if (retainedByAttendance) {
    automaticStatus = "failed_attendance";
  } else if (isThirdGrade) {
    if (confirmedPendingCount > 0) {
      automaticStatus = "failed_grade";
    } else if (noResultSubjects.length > 0) {
      automaticStatus = "no_result";
    } else {
      automaticStatus = "approved";
    }
  } else if (confirmedPendingCount > partialProgressionLimit) {
    automaticStatus = "failed_grade";
  } else if (confirmedPendingCount + noResultSubjects.length > partialProgressionLimit) {
    // Ainda há notas não lançadas suficientes para mudar o desfecho entre PP e Reprovado
    automaticStatus = "no_result";
  } else if (confirmedPendingCount === 0 && noResultSubjects.length > 0) {
    // Nenhuma reprovação fechada, mas há 1..4 notas não lançadas (pode aprovar direto ou ir para PP)
    automaticStatus = "no_result";
  } else if (confirmedPendingCount === 0) {
    automaticStatus = "approved";
  } else {
    automaticStatus = "partial_progression";
  }

  const sanitizedOverride = input.finalResultOverride
    && input.finalResultOverride !== "conditional_approval"
    && !(isThirdGrade && input.finalResultOverride === "partial_progression")
    && !isTransferred
    && !isDropout
    ? input.finalResultOverride
    : null;

  const isManualOverride = sanitizedOverride !== null && sanitizedOverride !== automaticStatus;
  const status: FinalStudentStatus = sanitizedOverride ?? automaticStatus;

  let certainty: "defined" | "undefined" = "defined";
  let hasHardFinal = false;

  if (status === "no_result") {
    certainty = "undefined";
  } else if (!isManualOverride && status !== "approved" && status !== "transferred" && status !== "dropout" && status !== "failed_attendance") {
    const reversibleCount = finalExamSubjects.length + noResultSubjects.length;
    if (status === "partial_progression") {
      if (failedSubjects.length === 0 && reversibleCount > 0) {
        certainty = "undefined";
        hasHardFinal = finalExamSubjects.some((item) => item.hardFinalExam);
      }
    } else if (status === "failed_grade") {
      if (isThirdGrade) {
        if (failedSubjects.length === 0 && reversibleCount > 0) {
          certainty = "undefined";
          hasHardFinal = finalExamSubjects.some((item) => item.hardFinalExam);
        }
      } else if (failedSubjects.length <= partialProgressionLimit && finalExamSubjects.length > 0) {
        const neededPasses = confirmedPendingCount - partialProgressionLimit;
        certainty = "undefined";
        const examGrades = finalExamSubjects
          .map((item) => item.requiredFinalExamGrade ?? 10)
          .sort((a, b) => a - b);
        const criticalRequiredGrade = examGrades[neededPasses - 1] ?? 10;
        hasHardFinal = criticalRequiredGrade > HARD_FINAL_EXAM_THRESHOLD;
      }
    }
  }

  let reasonLabel: string | null = null;
  if (status === "failed_attendance") {
    reasonLabel = failedByGrades ? "Frequência (< 75%) e nota" : "Frequência abaixo de 75%";
  } else if (status === "failed_grade") {
    reasonLabel = "Nota";
  } else if (status === "no_result") {
    reasonLabel = `${noResultSubjects.length} ${noResultSubjects.length === 1 ? "disciplina aguardando nota" : "disciplinas aguardando nota"}`;
  } else if (status === "dropout") {
    reasonLabel = "Desistente";
  } else if (status === "transferred") {
    reasonLabel = "Fora do fluxo";
  }

  // Na 1ª/2ª série, se mesmo no pior caso (todas as notas faltantes reprovando) o total não passa de 4,
  // o estudante já tem aprovação garantida no fluxo (Aprovado ou Progressão Parcial).
  const guaranteedFlowInNoResult = status === "no_result"
    && !isThirdGrade
    && !retainedByAttendance
    && confirmedPendingCount + noResultSubjects.length <= partialProgressionLimit;
  const countsInFlowDenominator = status !== "transferred" && (status !== "no_result" || guaranteedFlowInNoResult);
  const countsAsFlowApproved = status === "approved" || (!isThirdGrade && status === "partial_progression") || guaranteedFlowInNoResult;
  const countsAsFailed = status === "failed_grade" || status === "failed_attendance" || status === "dropout";
  const approvedWithAdjustment = status === "approved" && adjustmentSubjects.length > 0;
  const hasRelevantPendingOrAdjustment = subjects.some((item) => item.countsAsPending || item.needsAdjustment);
  const needsDeliberation = status !== "transferred" && (
    status !== "approved"
    || approvedWithAdjustment
    || isManualOverride
    || hasRelevantPendingOrAdjustment
    || retainedByAttendance
  );

  return {
    status,
    automaticStatus,
    isManualOverride,
    certainty,
    hasHardFinal,
    approvedWithAdjustment,
    needsDeliberation,
    countsInFlowDenominator,
    countsAsFlowApproved,
    countsAsFailed,
    gradeLevel: input.gradeLevel,
    reasonLabel,
    subjects,
    pendingSubjects,
    finalExamSubjects,
    failedSubjects,
    noResultSubjects,
    adjustmentSubjects,
    allowedFinalExamSubjects,
    manualAdjustmentSubjectIds,
    manualAllowFinalExamSubjectIds,
  };
}

export function summarizeFinalCouncil(
  evaluations: readonly FinalStudentEvaluation[],
  targetRate: number | null = null,
): FinalCouncilSummary {
  const total = evaluations.length;
  let approved = 0;
  let approvedDirect = 0;
  let approvedWithAdjustment = 0;
  let partialProgression = 0;
  let failedGrade = 0;
  let failedAttendance = 0;
  let failedDefined = 0;
  let failedUndefined = 0;
  let noResult = 0;
  let dropout = 0;
  let transferred = 0;
  let inFinalExam = 0;
  let withAdjustment = 0;
  let totalAdjustments = 0;
  let definedCount = 0;
  let undefinedCount = 0;
  let forDeliberationCount = 0;
  let flowApproved = 0;
  let eligible = 0;

  for (const item of evaluations) {
    if (item.countsInFlowDenominator) eligible += 1;
    if (item.countsAsFlowApproved) flowApproved += 1;
    if (item.status === "approved") {
      approved += 1;
      if (item.approvedWithAdjustment) approvedWithAdjustment += 1;
      else approvedDirect += 1;
    } else if (item.status === "partial_progression") {
      partialProgression += 1;
    } else if (item.status === "failed_grade") {
      failedGrade += 1;
      if (item.certainty === "defined") failedDefined += 1;
      else failedUndefined += 1;
    } else if (item.status === "failed_attendance") {
      failedAttendance += 1;
      failedDefined += 1;
    } else if (item.status === "no_result") {
      noResult += 1;
    } else if (item.status === "dropout") {
      dropout += 1;
      failedDefined += 1;
    } else if (item.status === "transferred") {
      transferred += 1;
    }

    if (
      item.status !== "transferred"
      && item.status !== "dropout"
      && item.status !== "failed_attendance"
      && item.finalExamSubjects.length > 0
    ) {
      inFinalExam += 1;
    }
    const studentAdjustmentCount = item.adjustmentSubjects.length + item.allowedFinalExamSubjects.length;
    if (studentAdjustmentCount > 0 && item.status !== "transferred" && item.status !== "dropout") {
      withAdjustment += 1;
      totalAdjustments += studentAdjustmentCount;
    }
    if (item.certainty === "defined") definedCount += 1;
    else undefinedCount += 1;
    if (item.needsDeliberation) forDeliberationCount += 1;
  }

  const totalFailed = failedGrade + failedAttendance + dropout;
  const flowRate = percentage(flowApproved, eligible);
  const normalizedTarget = typeof targetRate === "number" && Number.isFinite(targetRate) ? targetRate : null;
  const targetGapPoints = flowRate !== null && normalizedTarget !== null ? Math.round((flowRate - normalizedTarget) * 10) / 10 : null;
  const requiredApproved = normalizedTarget !== null && eligible > 0 ? Math.ceil((normalizedTarget / 100) * eligible - 1e-9) : 0;
  const studentsNeededForTarget = normalizedTarget !== null && eligible > 0 ? Math.max(0, requiredApproved - flowApproved) : 0;

  return {
    total,
    eligible,
    approved,
    approvedDirect,
    approvedWithAdjustment,
    partialProgression,
    failedGrade,
    failedAttendance,
    noResult,
    dropout,
    transferred,
    totalFailed,
    failedDefined,
    failedUndefined,
    inFinalExam,
    withAdjustment,
    totalAdjustments,
    definedCount,
    undefinedCount,
    forDeliberationCount,
    flowApproved,
    flowRate,
    targetRate: normalizedTarget,
    targetGapPoints,
    studentsNeededForTarget,
  };
}

export function finalStatusLabel(status: FinalStudentStatus, gradeLevel?: 1 | 2 | 3 | null): string {
  if (status === "approved") return "Aprovado";
  if (status === "partial_progression") return "Progressão Parcial";
  if (status === "failed_grade") return gradeLevel === 3 ? "Reprovado" : "Reprovado por nota";
  if (status === "failed_attendance") return gradeLevel === 3 ? "Reprovado" : "Reprovado por frequência";
  if (status === "no_result") return "Sem resultado";
  if (status === "dropout") return "Desistente";
  return "Transferido(a)";
}

export function finalSubjectStatusLabel(subject: FinalSubjectEvaluation): string {
  if (subject.needsAdjustment) return subject.adjustmentSource === "itinerary" ? "Ajustar nota (Itinerário)" : "Ajustar nota";
  if (subject.allowedFinalExam) return "Final liberada";
  if (subject.optimisticApproval) return "Aprovado (proj.)";
  if (subject.rawStatus === "approved") return "Aprovado";
  if (subject.rawStatus === "final_exam") return "Rec. Final";
  if (subject.rawStatus === "failed") return "Reprovado";
  if (subject.rawStatus === "no_result") return "Sem resultado";
  return "Sem nota";
}

const FINAL_STATUS_PRIORITY: Record<FinalStudentStatus, number> = {
  failed_grade: 6,
  failed_attendance: 5,
  partial_progression: 4,
  no_result: 3,
  dropout: 2,
  approved: 1,
  transferred: 0,
};

export function compareFinalStudentPriority(
  a: { name: string; finalEvaluation: FinalStudentEvaluation },
  b: { name: string; finalEvaluation: FinalStudentEvaluation },
): number {
  const deliberationDiff = Number(b.finalEvaluation.needsDeliberation) - Number(a.finalEvaluation.needsDeliberation);
  if (deliberationDiff) return deliberationDiff;
  const statusDiff = FINAL_STATUS_PRIORITY[b.finalEvaluation.status] - FINAL_STATUS_PRIORITY[a.finalEvaluation.status];
  if (statusDiff) return statusDiff;
  const uncertaintyDiff = Number(b.finalEvaluation.certainty === "undefined") - Number(a.finalEvaluation.certainty === "undefined");
  if (uncertaintyDiff) return uncertaintyDiff;
  const pendingDiff = b.finalEvaluation.pendingSubjects.length - a.finalEvaluation.pendingSubjects.length;
  if (pendingDiff) return pendingDiff;
  return a.name.localeCompare(b.name, "pt-BR");
}

export const DEFAULT_AUTO_APPROVE_MAX_MISSING_POINTS = 2;

export type AutoApproveSubjectCandidate = {
  subjectId: string;
  subjectName: string;
  accumulatedPoints: number;
  missingPoints: number;
};

export type AutoApproveStudentCandidate = {
  enrollmentId: string;
  studentName: string;
  subjects: AutoApproveSubjectCandidate[];
};

export function findAutoApproveCloseGradeCandidates(
  students: ReadonlyArray<{
    enrollmentId: string;
    name: string;
    evaluation: FinalStudentEvaluation;
  }>,
  maxMissingPoints = DEFAULT_AUTO_APPROVE_MAX_MISSING_POINTS,
): AutoApproveStudentCandidate[] {
  const candidates: AutoApproveStudentCandidate[] = [];
  for (const student of students) {
    const { evaluation } = student;
    if (
      evaluation.status === "dropout"
      || evaluation.status === "transferred"
      || evaluation.status === "failed_attendance"
    ) {
      continue;
    }
    const eligibleSubjects: AutoApproveSubjectCandidate[] = evaluation.finalExamSubjects
      .filter((subject) => !subject.allowedFinalExam && subject.missingPoints > 0 && subject.missingPoints <= maxMissingPoints + 1e-9)
      .map((subject) => ({
        subjectId: subject.subjectId,
        subjectName: subject.subjectName,
        accumulatedPoints: subject.accumulatedPoints,
        missingPoints: subject.missingPoints,
      }));
    if (eligibleSubjects.length > 0) {
      candidates.push({
        enrollmentId: student.enrollmentId,
        studentName: student.name,
        subjects: eligibleSubjects,
      });
    }
  }
  return candidates.sort((a, b) => a.studentName.localeCompare(b.studentName, "pt-BR"));
}

export type PublicDisclosureSituation =
  | "final_exam"
  | "failed_grade"
  | "failed_attendance"
  | "dropout";

export type PublicDisclosureRow = {
  enrollmentId: string;
  studentName: string;
  subjects: FinalSubjectEvaluation[];
  finalExamSubjects: FinalSubjectEvaluation[];
  failedSubjects: FinalSubjectEvaluation[];
  situation: PublicDisclosureSituation;
  situationLabel: string;
  attendanceWarning: boolean;
};

export function buildPublicFinalDisclosureRows(
  students: ReadonlyArray<{
    enrollmentId: string;
    name: string;
    evaluation: FinalStudentEvaluation;
  }>,
  options: { includeDropouts?: boolean; omitDirectFailures?: boolean } = {},
): PublicDisclosureRow[] {
  const includeDropouts = options.includeDropouts ?? true;
  const omitDirectFailures = options.omitDirectFailures ?? false;
  const rows: PublicDisclosureRow[] = [];

  for (const student of students) {
    const { evaluation } = student;
    if (evaluation.status === "transferred" || evaluation.status === "approved") {
      continue;
    }

    const hasFinalExams = evaluation.finalExamSubjects.length > 0;

    if (omitDirectFailures) {
      if (evaluation.status === "dropout" && !includeDropouts) continue;
      if (!hasFinalExams) continue;
      const isAttendanceWarning = evaluation.status === "failed_attendance";
      rows.push({
        enrollmentId: student.enrollmentId,
        studentName: student.name,
        subjects: evaluation.subjects,
        finalExamSubjects: evaluation.finalExamSubjects,
        failedSubjects: [],
        situation: "final_exam",
        situationLabel: isAttendanceWarning ? "Recuperação Final*" : "Recuperação Final",
        attendanceWarning: isAttendanceWarning,
      });
      continue;
    }

    if (evaluation.status === "dropout") {
      if (!includeDropouts) continue;
      rows.push({
        enrollmentId: student.enrollmentId,
        studentName: student.name,
        subjects: evaluation.subjects,
        finalExamSubjects: evaluation.finalExamSubjects,
        failedSubjects: evaluation.failedSubjects,
        situation: "dropout",
        situationLabel: "Reprovado",
        attendanceWarning: false,
      });
      continue;
    }

    if (evaluation.status === "partial_progression") {
      if (!hasFinalExams) continue;
      rows.push({
        enrollmentId: student.enrollmentId,
        studentName: student.name,
        subjects: evaluation.subjects,
        finalExamSubjects: evaluation.finalExamSubjects,
        failedSubjects: evaluation.failedSubjects,
        situation: "final_exam",
        situationLabel: "Recuperação Final",
        attendanceWarning: false,
      });
      continue;
    }

    if (evaluation.status === "no_result") {
      if (!hasFinalExams) continue;
      rows.push({
        enrollmentId: student.enrollmentId,
        studentName: student.name,
        subjects: evaluation.subjects,
        finalExamSubjects: evaluation.finalExamSubjects,
        failedSubjects: evaluation.failedSubjects,
        situation: "final_exam",
        situationLabel: "Recuperação Final",
        attendanceWarning: false,
      });
      continue;
    }

    const nonItineraryFailedCount = evaluation.failedSubjects.filter((subject) => !subject.isItinerary).length;
    const isDefinedFailedByGradeForDisclosure = evaluation.gradeLevel === 3
      ? nonItineraryFailedCount > 0
      : evaluation.failedSubjects.length > COUNCIL_CRITERIA.partialProgressionLimit;

    if (evaluation.status === "failed_attendance") {
      rows.push({
        enrollmentId: student.enrollmentId,
        studentName: student.name,
        subjects: evaluation.subjects,
        finalExamSubjects: evaluation.finalExamSubjects,
        failedSubjects: evaluation.failedSubjects,
        situation: isDefinedFailedByGradeForDisclosure ? "failed_grade" : "final_exam",
        situationLabel: isDefinedFailedByGradeForDisclosure ? "Reprovado" : "Recuperação Final*",
        attendanceWarning: !isDefinedFailedByGradeForDisclosure,
      });
      continue;
    }

    // status === "failed_grade"
    // Na 3ª série, disciplinas dos itinerários formativos não reprovam o estudante sozinhas
    // na divulgação: só marca como "Reprovado" definitivo quando há reprovação direta fora
    // dos itinerários (ou deliberação manual). Na 1ª/2ª série, contam normalmente no limite de 4.
    const isDefinedFailure = evaluation.certainty === "defined"
      && (evaluation.isManualOverride || isDefinedFailedByGradeForDisclosure);
    rows.push({
      enrollmentId: student.enrollmentId,
      studentName: student.name,
      subjects: evaluation.subjects,
      finalExamSubjects: evaluation.finalExamSubjects,
      failedSubjects: evaluation.failedSubjects,
      situation: isDefinedFailure ? "failed_grade" : "final_exam",
      situationLabel: isDefinedFailure ? "Reprovado" : "Recuperação Final",
      attendanceWarning: false,
    });
  }

  return rows.sort((a, b) => a.studentName.localeCompare(b.studentName, "pt-BR"));
}

export type TeacherDisclosureSubjectStatus =
  | "final_exam"
  | "failed"
  | "pending_grade"
  | "approved";

export type TeacherDisclosureStudentRow = {
  enrollmentId: string;
  studentName: string;
  accumulatedPoints: number;
  requiredFinalExamGrade: number | null;
  allowedFinalExam: boolean;
  approvedByCouncil: boolean;
  failedByAttendance: boolean;
  isDropout: boolean;
  status: TeacherDisclosureSubjectStatus;
  statusLabel: string;
};

export type TeacherDisclosureSubjectGroup = {
  subjectId: string;
  subjectName: string;
  teacherName: string | null;
  finalExamCount: number;
  failedCount: number;
  approvedCount: number;
  pendingGradeCount: number;
  allGradesPending: boolean;
  rows: TeacherDisclosureStudentRow[];
};

const TEACHER_DISCLOSURE_STATUS_ORDER: Record<TeacherDisclosureSubjectStatus, number> = {
  final_exam: 0,
  failed: 1,
  pending_grade: 2,
  approved: 3,
};

function resolveTeacherName(
  teacherBySubjectId: ReadonlyMap<string, string | null> | Readonly<Record<string, string | null>> | undefined,
  subjectId: string,
): string | null {
  if (!teacherBySubjectId) return null;
  if (teacherBySubjectId instanceof Map) return teacherBySubjectId.get(subjectId) ?? null;
  return (teacherBySubjectId as Readonly<Record<string, string | null>>)[subjectId] ?? null;
}

export function buildTeacherFinalDisclosureGroups(
  students: ReadonlyArray<{
    enrollmentId: string;
    name: string;
    evaluation: FinalStudentEvaluation;
  }>,
  options: {
    teacherBySubjectId?: ReadonlyMap<string, string | null> | Readonly<Record<string, string | null>>;
    includeApproved?: boolean;
  } = {},
): TeacherDisclosureSubjectGroup[] {
  const includeApproved = options.includeApproved ?? false;
  const groups = new Map<string, TeacherDisclosureSubjectGroup & { anyAllTermsGraded: boolean }>();

  for (const student of students) {
    const { evaluation } = student;
    if (evaluation.status === "transferred") {
      continue;
    }
    const failedByAttendance = evaluation.status === "failed_attendance";
    const isDropout = evaluation.status === "dropout";

    for (const subject of evaluation.subjects) {
      if (subject.rawStatus === "not_assessed") continue;

      let group = groups.get(subject.subjectId);
      if (!group) {
        group = {
          subjectId: subject.subjectId,
          subjectName: subject.subjectName,
          teacherName: resolveTeacherName(options.teacherBySubjectId, subject.subjectId),
          finalExamCount: 0,
          failedCount: 0,
          approvedCount: 0,
          pendingGradeCount: 0,
          allGradesPending: false,
          anyAllTermsGraded: false,
          rows: [],
        };
        groups.set(subject.subjectId, group);
      }

      if (subject.missingTermCount === 0 && subject.specialResultCount === 0) {
        group.anyAllTermsGraded = true;
      }

      const isApproved = subject.rawStatus === "approved"
        || subject.needsAdjustment
        || subject.optimisticApproval
        || (subject.rawStatus === "no_result" && !subject.countsAsPending);

      if (isApproved) {
        group.approvedCount += 1;
        if (includeApproved) {
          group.rows.push({
            enrollmentId: student.enrollmentId,
            studentName: student.name,
            accumulatedPoints: subject.accumulatedPoints,
            requiredFinalExamGrade: null,
            allowedFinalExam: false,
            approvedByCouncil: subject.needsAdjustment,
            failedByAttendance,
            isDropout,
            status: "approved",
            statusLabel: subject.needsAdjustment
              ? (subject.adjustmentSource === "itinerary" ? "Aprovado (Itinerário)" : "Aprovado (Conselho)")
              : subject.optimisticApproval
                ? "Aprovado (proj.)"
                : "Aprovado",
          });
        }
        continue;
      }

      if (subject.rawStatus === "final_exam" || subject.allowedFinalExam) {
        group.finalExamCount += 1;
        group.rows.push({
          enrollmentId: student.enrollmentId,
          studentName: student.name,
          accumulatedPoints: subject.accumulatedPoints,
          requiredFinalExamGrade: subject.requiredFinalExamGrade,
          allowedFinalExam: subject.allowedFinalExam,
          approvedByCouncil: false,
          failedByAttendance,
          isDropout,
          status: "final_exam",
          statusLabel: subject.allowedFinalExam ? "Final liberada" : "Recuperação Final",
        });
        continue;
      }

      if (subject.rawStatus === "failed") {
        group.failedCount += 1;
        group.rows.push({
          enrollmentId: student.enrollmentId,
          studentName: student.name,
          accumulatedPoints: subject.accumulatedPoints,
          requiredFinalExamGrade: null,
          allowedFinalExam: false,
          approvedByCouncil: false,
          failedByAttendance,
          isDropout,
          status: "failed",
          statusLabel: "Reprovado direto",
        });
        continue;
      }

      group.pendingGradeCount += 1;
      group.rows.push({
        enrollmentId: student.enrollmentId,
        studentName: student.name,
        accumulatedPoints: subject.accumulatedPoints,
        requiredFinalExamGrade: null,
        allowedFinalExam: false,
        approvedByCouncil: false,
        failedByAttendance,
        isDropout,
        status: "pending_grade",
        statusLabel: "Nota pendente",
      });
    }
  }

  return [...groups.values()]
    .filter((group) => group.rows.length > 0)
    .map(({ anyAllTermsGraded, ...group }) => ({
      ...group,
      allGradesPending: group.pendingGradeCount > 0 && !anyAllTermsGraded && group.finalExamCount === 0 && group.failedCount === 0,
      rows: group.rows.sort(
        (a, b) =>
          TEACHER_DISCLOSURE_STATUS_ORDER[a.status] - TEACHER_DISCLOSURE_STATUS_ORDER[b.status]
          || a.studentName.localeCompare(b.studentName, "pt-BR"),
      ),
    }))
    .sort((a, b) => a.subjectName.localeCompare(b.subjectName, "pt-BR"));
}

export type FinalFlowStudentInput = {
  enrollmentId: string;
  name: string;
  classId: string;
  className: string;
  gradeLevel: 1 | 2 | 3 | null;
  attendanceRate: number | null;
  evaluation: FinalStudentEvaluation;
};

export type FinalFlowMetrics = {
  total: number;
  eligible: number;
  approved: number;
  approvedDirect: number;
  approvedWithAdjustment: number;
  partialProgression: number;
  guaranteedFlowNoResult: number;
  flowGuaranteedCount: number;
  retentionRiskTotal: number;
  retentionRiskHigh: number;
  retentionRiskModerate: number;
  effectivelyFailedTotal: number;
  failedGradeDefined: number;
  failedAttendance: number;
  dropout: number;
  noResultPending: number;
  noResultTotal: number;
  transferred: number;
  guaranteedFlowRate: number | null;
  maxPossibleFlowRate: number | null;
  effectiveRetentionRate: number | null;
  targetRate: number | null;
  requiredApprovedForTarget: number;
  studentsNeededForTarget: number;
  targetAchievable: boolean | null;
};

export type FinalFlowGradeGroup = {
  gradeLevel: 1 | 2 | 3 | null;
  label: string;
  classCount: number;
  metrics: FinalFlowMetrics;
};

export type FinalFlowClassGroup = {
  classId: string;
  className: string;
  gradeLevel: 1 | 2 | 3 | null;
  gradeLabel: string;
  metrics: FinalFlowMetrics;
};

export type FinalFlowRetentionRiskStudent = {
  enrollmentId: string;
  studentName: string;
  classId: string;
  className: string;
  gradeLevel: 1 | 2 | 3 | null;
  highRisk: boolean;
  neededPasses: number;
  totalFinalExams: number;
  failedDirectCount: number;
  criticalRequiredGrade: number | null;
  criticalIsAllowedFinal: boolean;
  finalExamSubjects: FinalSubjectEvaluation[];
  failedSubjects: FinalSubjectEvaluation[];
};

export type FinalFlowFailureReason = "failed_grade" | "failed_attendance" | "dropout";

export type FinalFlowEffectivelyFailedStudent = {
  enrollmentId: string;
  studentName: string;
  classId: string;
  className: string;
  gradeLevel: 1 | 2 | 3 | null;
  reason: FinalFlowFailureReason;
  reasonLabel: string;
  attendanceRate: number | null;
  finalExamSubjects: FinalSubjectEvaluation[];
  failedSubjects: FinalSubjectEvaluation[];
};

export type FinalFlowPartialProgressionStudent = {
  enrollmentId: string;
  studentName: string;
  classId: string;
  className: string;
  gradeLevel: 1 | 2 | 3 | null;
  certainty: "defined" | "undefined";
  finalExamSubjects: FinalSubjectEvaluation[];
  failedSubjects: FinalSubjectEvaluation[];
};

export type FinalFlowApprovedStudent = {
  enrollmentId: string;
  studentName: string;
  classId: string;
  className: string;
  gradeLevel: 1 | 2 | 3 | null;
  approvedWithAdjustment: boolean;
  adjustmentCount: number;
};

export type FinalFlowReportData = {
  overall: FinalFlowMetrics;
  byGrade: FinalFlowGradeGroup[];
  byClass: FinalFlowClassGroup[];
  retentionRiskStudents: FinalFlowRetentionRiskStudent[];
  effectivelyFailedStudents: FinalFlowEffectivelyFailedStudent[];
  partialProgressionStudents: FinalFlowPartialProgressionStudent[];
  approvedStudents: FinalFlowApprovedStudent[];
};

export function finalGradeLevelLabel(gradeLevel: 1 | 2 | 3 | null): string {
  if (gradeLevel === 1) return "1ª série";
  if (gradeLevel === 2) return "2ª série";
  if (gradeLevel === 3) return "3ª série";
  return "Série não informada";
}

function gradeLevelOrder(gradeLevel: 1 | 2 | 3 | null): number {
  return gradeLevel ?? 99;
}

const EFFECTIVE_FAILURE_REASON_ORDER: Record<FinalFlowFailureReason, number> = {
  failed_grade: 0,
  failed_attendance: 1,
  dropout: 2,
};

function computeFlowMetrics(
  students: ReadonlyArray<FinalFlowStudentInput>,
  targetRate: number | null,
): FinalFlowMetrics {
  const total = students.length;
  let eligible = 0;
  let approved = 0;
  let approvedDirect = 0;
  let approvedWithAdjustment = 0;
  let partialProgression = 0;
  let guaranteedFlowNoResult = 0;
  let flowGuaranteedCount = 0;
  let retentionRiskHigh = 0;
  let retentionRiskModerate = 0;
  let failedGradeDefined = 0;
  let failedAttendance = 0;
  let dropout = 0;
  let noResultPending = 0;
  let noResultTotal = 0;
  let transferred = 0;

  for (const student of students) {
    const { evaluation } = student;
    if (evaluation.countsInFlowDenominator) eligible += 1;
    if (evaluation.countsAsFlowApproved) flowGuaranteedCount += 1;

    if (evaluation.status === "approved") {
      approved += 1;
      if (evaluation.approvedWithAdjustment) approvedWithAdjustment += 1;
      else approvedDirect += 1;
    } else if (evaluation.status === "partial_progression") {
      partialProgression += 1;
    } else if (evaluation.status === "failed_grade") {
      if (evaluation.certainty === "undefined") {
        if (evaluation.hasHardFinal) retentionRiskHigh += 1;
        else retentionRiskModerate += 1;
      } else {
        failedGradeDefined += 1;
      }
    } else if (evaluation.status === "failed_attendance") {
      failedAttendance += 1;
    } else if (evaluation.status === "dropout") {
      dropout += 1;
    } else if (evaluation.status === "no_result") {
      noResultTotal += 1;
      if (evaluation.countsAsFlowApproved) guaranteedFlowNoResult += 1;
      else noResultPending += 1;
    } else if (evaluation.status === "transferred") {
      transferred += 1;
    }
  }

  const retentionRiskTotal = retentionRiskHigh + retentionRiskModerate;
  const effectivelyFailedTotal = failedGradeDefined + failedAttendance + dropout;
  const guaranteedFlowRate = percentage(flowGuaranteedCount, eligible);
  const maxPossibleFlowRate = percentage(flowGuaranteedCount + retentionRiskTotal, eligible);
  const effectiveRetentionRate = percentage(effectivelyFailedTotal, eligible);

  const normalizedTarget = typeof targetRate === "number" && Number.isFinite(targetRate) ? targetRate : null;
  const requiredApprovedForTarget = normalizedTarget !== null && eligible > 0
    ? Math.ceil((normalizedTarget / 100) * eligible - 1e-9)
    : 0;
  const studentsNeededForTarget = normalizedTarget !== null && eligible > 0
    ? Math.max(0, requiredApprovedForTarget - flowGuaranteedCount)
    : 0;
  const targetAchievable = normalizedTarget !== null && eligible > 0
    ? (flowGuaranteedCount + retentionRiskTotal) >= requiredApprovedForTarget
    : null;

  return {
    total,
    eligible,
    approved,
    approvedDirect,
    approvedWithAdjustment,
    partialProgression,
    guaranteedFlowNoResult,
    flowGuaranteedCount,
    retentionRiskTotal,
    retentionRiskHigh,
    retentionRiskModerate,
    effectivelyFailedTotal,
    failedGradeDefined,
    failedAttendance,
    dropout,
    noResultPending,
    noResultTotal,
    transferred,
    guaranteedFlowRate,
    maxPossibleFlowRate,
    effectiveRetentionRate,
    targetRate: normalizedTarget,
    requiredApprovedForTarget,
    studentsNeededForTarget,
    targetAchievable,
  };
}

export function buildFinalFlowReportData(
  students: ReadonlyArray<FinalFlowStudentInput>,
  options: {
    targetRate?: number | null;
    partialProgressionLimit?: number;
  } = {},
): FinalFlowReportData {
  const targetRate = options.targetRate ?? null;
  const partialProgressionLimit = options.partialProgressionLimit ?? COUNCIL_CRITERIA.partialProgressionLimit;

  const overall = computeFlowMetrics(students, targetRate);

  const byGradeMap = new Map<1 | 2 | 3 | null, { classIds: Set<string>; items: FinalFlowStudentInput[] }>();
  const byClassMap = new Map<string, { className: string; gradeLevel: 1 | 2 | 3 | null; items: FinalFlowStudentInput[] }>();

  const retentionRiskStudents: FinalFlowRetentionRiskStudent[] = [];
  const effectivelyFailedStudents: FinalFlowEffectivelyFailedStudent[] = [];
  const partialProgressionStudents: FinalFlowPartialProgressionStudent[] = [];
  const approvedStudents: FinalFlowApprovedStudent[] = [];

  for (const student of students) {
    const gradeLevel = student.gradeLevel ?? student.evaluation.gradeLevel ?? null;
    const gradeEntry = byGradeMap.get(gradeLevel) ?? { classIds: new Set<string>(), items: [] };
    gradeEntry.classIds.add(student.classId);
    gradeEntry.items.push(student);
    byGradeMap.set(gradeLevel, gradeEntry);

    const classEntry = byClassMap.get(student.classId) ?? {
      className: student.className,
      gradeLevel,
      items: [],
    };
    classEntry.items.push(student);
    byClassMap.set(student.classId, classEntry);

    const { evaluation } = student;
    if (evaluation.status === "failed_grade" && evaluation.certainty === "undefined") {
      const isThirdGrade = gradeLevel === 3;
      const confirmedPendingCount = evaluation.finalExamSubjects.length + evaluation.failedSubjects.length;
      const totalFinalExams = evaluation.finalExamSubjects.length;
      const neededPasses = totalFinalExams === 0
        ? 0
        : isThirdGrade
          ? totalFinalExams
          : Math.min(totalFinalExams, Math.max(1, confirmedPendingCount - partialProgressionLimit));
      const sortedFinals = [...evaluation.finalExamSubjects].sort(
        (a, b) => (a.requiredFinalExamGrade ?? 10.1) - (b.requiredFinalExamGrade ?? 10.1),
      );
      const criticalSubject = neededPasses > 0 ? sortedFinals[neededPasses - 1] ?? null : null;

      retentionRiskStudents.push({
        enrollmentId: student.enrollmentId,
        studentName: student.name,
        classId: student.classId,
        className: student.className,
        gradeLevel,
        highRisk: evaluation.hasHardFinal,
        neededPasses,
        totalFinalExams,
        failedDirectCount: evaluation.failedSubjects.length,
        criticalRequiredGrade: criticalSubject?.requiredFinalExamGrade ?? null,
        criticalIsAllowedFinal: Boolean(criticalSubject?.allowedFinalExam),
        finalExamSubjects: evaluation.finalExamSubjects,
        failedSubjects: evaluation.failedSubjects,
      });
    } else if (
      (evaluation.status === "failed_grade" && evaluation.certainty === "defined")
      || evaluation.status === "failed_attendance"
      || evaluation.status === "dropout"
    ) {
      const reason: FinalFlowFailureReason = evaluation.status;
      const reasonLabel = reason === "failed_grade"
        ? "Nota (definitivo)"
        : reason === "failed_attendance"
          ? "Frequência (< 75%)"
          : "Desistente";
      effectivelyFailedStudents.push({
        enrollmentId: student.enrollmentId,
        studentName: student.name,
        classId: student.classId,
        className: student.className,
        gradeLevel,
        reason,
        reasonLabel,
        attendanceRate: student.attendanceRate,
        finalExamSubjects: evaluation.finalExamSubjects,
        failedSubjects: evaluation.failedSubjects,
      });
    } else if (evaluation.status === "partial_progression") {
      partialProgressionStudents.push({
        enrollmentId: student.enrollmentId,
        studentName: student.name,
        classId: student.classId,
        className: student.className,
        gradeLevel,
        certainty: evaluation.certainty,
        finalExamSubjects: evaluation.finalExamSubjects,
        failedSubjects: evaluation.failedSubjects,
      });
    } else if (evaluation.status === "approved") {
      approvedStudents.push({
        enrollmentId: student.enrollmentId,
        studentName: student.name,
        classId: student.classId,
        className: student.className,
        gradeLevel,
        approvedWithAdjustment: evaluation.approvedWithAdjustment,
        adjustmentCount: evaluation.adjustmentSubjects.length,
      });
    }
  }

  const byGrade: FinalFlowGradeGroup[] = [...byGradeMap.entries()]
    .sort(([a], [b]) => gradeLevelOrder(a) - gradeLevelOrder(b))
    .map(([gradeLevel, entry]) => ({
      gradeLevel,
      label: finalGradeLevelLabel(gradeLevel),
      classCount: entry.classIds.size,
      metrics: computeFlowMetrics(entry.items, targetRate),
    }));

  const byClass: FinalFlowClassGroup[] = [...byClassMap.entries()]
    .sort(([, a], [, b]) =>
      gradeLevelOrder(a.gradeLevel) - gradeLevelOrder(b.gradeLevel)
      || a.className.localeCompare(b.className, "pt-BR"),
    )
    .map(([classId, entry]) => ({
      classId,
      className: entry.className,
      gradeLevel: entry.gradeLevel,
      gradeLabel: finalGradeLevelLabel(entry.gradeLevel),
      metrics: computeFlowMetrics(entry.items, targetRate),
    }));

  retentionRiskStudents.sort((a, b) =>
    Number(b.highRisk) - Number(a.highRisk)
    || gradeLevelOrder(a.gradeLevel) - gradeLevelOrder(b.gradeLevel)
    || a.className.localeCompare(b.className, "pt-BR")
    || a.studentName.localeCompare(b.studentName, "pt-BR"),
  );

  effectivelyFailedStudents.sort((a, b) =>
    gradeLevelOrder(a.gradeLevel) - gradeLevelOrder(b.gradeLevel)
    || a.className.localeCompare(b.className, "pt-BR")
    || EFFECTIVE_FAILURE_REASON_ORDER[a.reason] - EFFECTIVE_FAILURE_REASON_ORDER[b.reason]
    || a.studentName.localeCompare(b.studentName, "pt-BR"),
  );

  partialProgressionStudents.sort((a, b) =>
    gradeLevelOrder(a.gradeLevel) - gradeLevelOrder(b.gradeLevel)
    || a.className.localeCompare(b.className, "pt-BR")
    || a.studentName.localeCompare(b.studentName, "pt-BR"),
  );

  approvedStudents.sort((a, b) =>
    gradeLevelOrder(a.gradeLevel) - gradeLevelOrder(b.gradeLevel)
    || a.className.localeCompare(b.className, "pt-BR")
    || a.studentName.localeCompare(b.studentName, "pt-BR"),
  );

  return {
    overall,
    byGrade,
    byClass,
    retentionRiskStudents,
    effectivelyFailedStudents,
    partialProgressionStudents,
    approvedStudents,
  };
}
