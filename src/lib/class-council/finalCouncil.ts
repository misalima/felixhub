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

export function evaluateFinalStudent(
  input: FinalStudentInput,
  options: FinalEvaluationOptions = {},
): FinalStudentEvaluation {
  const considerFormativeItineraries = options.considerFormativeItineraries ?? false;
  const annualRequiredPoints = options.criteria?.annualRequiredPoints ?? COUNCIL_CRITERIA.annualRequiredPoints;
  const partialProgressionLimit = options.criteria?.partialProgressionLimit ?? COUNCIL_CRITERIA.partialProgressionLimit;
  const attendanceRetentionThreshold = options.criteria?.attendanceRetentionThreshold ?? COUNCIL_CRITERIA.attendanceRetentionThreshold;
  const manualSet = new Set(input.manualAdjustmentSubjectIds ?? []);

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
      const canBeAdjusted = rawStatus !== "approved" && rawStatus !== "not_assessed" && !ignoredItineraryNoResult;
      let adjustmentSource: FinalAdjustmentSource = null;
      if (canBeAdjusted) {
        if (!considerFormativeItineraries && isItinerary && (rawStatus === "final_exam" || rawStatus === "failed")) {
          adjustmentSource = "itinerary";
        } else if (manualSet.has(subjectId)) {
          adjustmentSource = "manual";
        }
      }

      const needsAdjustment = adjustmentSource !== null;
      const countsAsPending = canBeAdjusted && !needsAdjustment;

      return {
        subjectId,
        subjectName: entry.subjectName,
        isItinerary,
        accumulatedPoints: roundedPoints,
        annualAverage,
        missingPoints,
        requiredFinalExamGrade,
        hardFinalExam: requiredFinalExamGrade !== null && requiredFinalExamGrade > HARD_FINAL_EXAM_THRESHOLD,
        missingTermCount,
        specialResultCount,
        rawStatus,
        adjustmentSource,
        needsAdjustment,
        countsAsPending,
      };
    })
    .sort((a, b) => a.subjectName.localeCompare(b.subjectName, "pt-BR"));

  const pendingSubjects = subjects.filter((item) => item.countsAsPending);
  const finalExamSubjects = pendingSubjects.filter((item) => item.rawStatus === "final_exam");
  const failedSubjects = pendingSubjects.filter((item) => item.rawStatus === "failed");
  const noResultSubjects = pendingSubjects.filter((item) => item.rawStatus === "no_result");
  const confirmedPendingCount = finalExamSubjects.length + failedSubjects.length;
  const adjustmentSubjects = subjects.filter((item) => item.needsAdjustment);
  const manualAdjustmentSubjectIds = subjects
    .filter((item) => item.adjustmentSource === "manual")
    .map((item) => item.subjectId);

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
    manualAdjustmentSubjectIds,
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
    if (item.adjustmentSubjects.length > 0 && item.status !== "transferred" && item.status !== "dropout") {
      withAdjustment += 1;
      totalAdjustments += item.adjustmentSubjects.length;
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
