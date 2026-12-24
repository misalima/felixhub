import { COUNCIL_CRITERIA } from "./constants";
import { closingStatusLabel, closingSubjectSituationLabel } from "./closingCouncil";
import { calculateRequiredFinalExamGrade, isFormativeItinerarySubject } from "./finalCouncil";
import { normalizeSubjectName, normalizeTechnicalText, normalizedPersonName } from "./normalize";
import { shortSubjectName, subjectAbbreviation } from "./presentation";
import type {
  ClosingCouncilStatus,
  ClosingStudentEvaluation,
  ClosingSubjectEvaluation,
} from "@/types/class-council";
import type {
  MonitoringDivergenceItem,
  MonitoringDivergenceStatus,
  MonitoringDivergentStudent,
  MonitoringTeacherAction,
  ParsedSagealGradeMap,
  ParsedSagealStudent,
  ParsedSagealSubjectGrade,
  SystemDerivedStudentStatus,
  SystemSubjectStatus,
} from "@/types/closing-monitoring";

const PASSING_EPSILON = 1e-9;
const NOT_ASSESSED_MARKERS = new Set([
  "S/N",
  "SN",
  "DISP",
  "DISPENSA",
  "DISPENSADO",
  "DISPENSADA",
  "ISENTO",
  "ISENTA",
  "N/A",
  "NA",
  "NAO AVALIADO",
  "TR",
  "TRANSF",
  "TRANSFERIDO",
  "TRANSFERIDA",
]);

const SUBJECT_ALIAS_GROUPS: ReadonlyArray<readonly string[]> = [
  ["LINGUA PORTUGUESA", "LINGUA PORTUGUESA E SUAS LITERATURAS", "PORTUGUES"],
  ["ARTE", "ARTES"],
  ["EDUCACAO FISICA", "ED FISICA", "ED. FISICA"],
  ["LINGUA INGLESA", "INGLES"],
  ["LINGUA ESPANHOLA", "ESPANHOL"],
  ["PRATICAS DE INTEGRACAO COM O TERRITORIO (PIT)", "PRATICAS DE INTEGRACAO COM O TERRITORIO", "PIT"],
  ["TEMAS DE APROFUNDAMENTO CURRICULAR (TAC)", "TEMAS DE APROFUNDAMENTO CURRICULAR", "TAC"],
  ["PRATICAS DE MAT E CNT NO TERRITORIO", "PRAT MAT E CNT"],
  ["PRATICAS DE LGG E CHS NO TERRITORIO", "PRAT LGG E CHS"],
  ["TEMAS DE APROFUNDAMENTO MAT E CNT", "APROF MAT E CNT"],
  ["TEMAS DE APROFUNDAMENTO LGG E CHS", "APROF LGG E CHS"],
  ["PROJETO DE VIDA", "PV"],
];

const SUBJECT_ALIAS_CANONICAL = new Map<string, string>();
for (const group of SUBJECT_ALIAS_GROUPS) {
  const canonical = group[0];
  for (const alias of group) {
    SUBJECT_ALIAS_CANONICAL.set(normalizeTechnicalText(alias), canonical);
  }
}

export type CouncilClassMonitoringStudentInput = {
  enrollmentId: string;
  studentId: string;
  enrollmentNumber: string;
  name: string;
  canonicalName?: string | null;
  evaluation: ClosingStudentEvaluation;
};

export type PersistedDivergenceState = {
  status: MonitoringDivergenceStatus;
  updatedAt: string | null;
  updatedByName: string | null;
};

export type CompareClassWithSagealOptions = {
  gradeLevel: 1 | 2 | 3 | null;
  considerFormativeItineraries?: boolean;
  passingGrade?: number;
  partialProgressionLimit?: number;
  lastUploadedAt?: string | null;
  persistedStates?: ReadonlyMap<string, PersistedDivergenceState>;
  teacherBySubjectId?: ReadonlyMap<string, string | null>;
};

export type ClassComparisonResult = {
  checkedStudents: number;
  matchedStudents: number;
  divergentStudents: number;
  criticalStudents: number;
  divergenceItemsCount: number;
  observationStudents: number;
  observationItemsCount: number;
  students: MonitoringDivergentStudent[];
  observationStudentRows: MonitoringDivergentStudent[];
  activeDivergenceKeys: string[];
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function formatGrade(value: number | null, fallback = "—"): string {
  if (value === null) return fallback;
  return value.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
}

function canonicalSubjectToken(name: string): string {
  const normalized = normalizeTechnicalText(name);
  const direct = SUBJECT_ALIAS_CANONICAL.get(normalized);
  if (direct) return direct;
  const withoutParens = normalized.replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
  return SUBJECT_ALIAS_CANONICAL.get(withoutParens) ?? normalized;
}

function isNotAssessedRaw(raw: string | null): boolean {
  if (!raw) return false;
  return NOT_ASSESSED_MARKERS.has(normalizeTechnicalText(raw));
}

function isEmptyOrDash(raw: string | null): boolean {
  if (!raw) return true;
  return /^[-–—*]+$/.test(raw.trim());
}

function hasNoBimesterGradesLaunched(grade: ParsedSagealSubjectGrade): boolean {
  return (
    grade.b1.value === null
    && grade.b2.value === null
    && grade.b3.value === null
    && grade.b4.value === null
    && (grade.ma.value === null || grade.ma.value === 0)
    && (grade.ef.value === null || grade.ef.value === 0)
    && (grade.mf.value === null || grade.mf.value === 0)
  );
}

function detectUngradedMapSubjects(sagealMap: ParsedSagealGradeMap): Set<string> {
  const ungraded = new Set<string>();
  if (sagealMap.students.length === 0) return ungraded;
  for (const subject of sagealMap.subjects) {
    const allBlank = sagealMap.students.every((student) => {
      const grade = student.grades.find((item) => item.subjectKey === subject.key);
      return !grade || hasNoBimesterGradesLaunched(grade);
    });
    if (allBlank) ungraded.add(subject.key);
  }
  return ungraded;
}

export function deriveSystemSubjectOutcome(
  grade: ParsedSagealSubjectGrade,
  options: {
    passingGrade?: number;
    treatAllEmptyAsNotAssessed?: boolean;
  } = {},
): {
  status: SystemSubjectStatus;
  effectiveMa: number | null;
  effectiveEf: number | null;
  effectiveMf: number | null;
  label: string;
} {
  const passingGrade = options.passingGrade ?? COUNCIL_CRITERIA.termExpectedPoints;
  const b1 = grade.b1.value;
  const b2 = grade.b2.value;
  const b3 = grade.b3.value;
  const b4 = grade.b4.value;
  const ef = grade.ef.value;

  // No SAGEAL, componentes sem notas lançadas nos 4 bimestres (ex.: PROJETO DE VIDA)
  // saem com 1º..4º vazios e MA=0,0 / EF=0,0 / MF=0,0.
  const noBimesterGrades = hasNoBimesterGradesLaunched(grade);
  const allCellsEmpty =
    noBimesterGrades
    && isEmptyOrDash(grade.b1.raw)
    && isEmptyOrDash(grade.b2.raw)
    && isEmptyOrDash(grade.b3.raw)
    && isEmptyOrDash(grade.b4.raw);

  const hasExplicitNotAssessed =
    [grade.mf.raw, grade.ma.raw, grade.b4.raw, grade.b1.raw].some(isNotAssessedRaw)
    && grade.b1.value === null
    && grade.b2.value === null
    && grade.b3.value === null
    && grade.b4.value === null;

  if (hasExplicitNotAssessed || (allCellsEmpty && options.treatAllEmptyAsNotAssessed)) {
    return {
      status: "not_assessed",
      effectiveMa: null,
      effectiveEf: null,
      effectiveMf: null,
      label: "Sem avaliação",
    };
  }

  if (allCellsEmpty) {
    return {
      status: "missing_grade",
      effectiveMa: null,
      effectiveEf: null,
      effectiveMf: null,
      label: "Sem notas lançadas nos bimestres",
    };
  }

  const allFourNumeric = b1 !== null && b2 !== null && b3 !== null && b4 !== null;
  const effectiveMa = grade.ma.value ?? (allFourNumeric ? round2((b1 + b2 + b3 + b4) / 4) : null);

  let effectiveMf = grade.mf.value;
  if (effectiveMf === null) {
    if (effectiveMa !== null && effectiveMa >= passingGrade - PASSING_EPSILON && (ef === null || ef === 0)) {
      effectiveMf = effectiveMa;
    } else if (effectiveMa !== null && ef !== null && ef > 0) {
      effectiveMf = allFourNumeric
        ? round2((b1 + b2 + b3 + b4 + 3 * ef) / 7)
        : round2((4 * effectiveMa + 3 * ef) / 7);
    }
  }

  if (effectiveMf !== null && effectiveMf >= passingGrade - PASSING_EPSILON) {
    const viaFinal =
      ef !== null && ef > 0 && (effectiveMa === null || effectiveMa < passingGrade - PASSING_EPSILON);
    return {
      status: "approved",
      effectiveMa,
      effectiveEf: ef,
      effectiveMf,
      label: viaFinal
        ? `Aprovado na final (MF ${formatGrade(effectiveMf)} · EF ${formatGrade(ef)})`
        : `Aprovado (MF ${formatGrade(effectiveMf)})`,
    };
  }

  if (effectiveMf !== null && effectiveMf < passingGrade - PASSING_EPSILON) {
    if (ef !== null && ef > 0) {
      return {
        status: "failed",
        effectiveMa,
        effectiveEf: ef,
        effectiveMf,
        label: `Reprovado (MF ${formatGrade(effectiveMf)} · EF ${formatGrade(ef)})`,
      };
    }
    if (effectiveMf === 0 && effectiveMa !== null && effectiveMa >= 3.0) {
      return {
        status: "failed",
        effectiveMa,
        effectiveEf: ef,
        effectiveMf,
        label: `Sem nota de rec. final (MA ${formatGrade(effectiveMa)} · MF 0,0)`,
      };
    }
    if (effectiveMa !== null && effectiveMa >= 3.0) {
      return {
        status: "failed",
        effectiveMa,
        effectiveEf: ef,
        effectiveMf,
        label: `Reprovado sem rec. final (MA ${formatGrade(effectiveMa)} · MF ${formatGrade(effectiveMf)})`,
      };
    }
    if (effectiveMf === 0 && effectiveMa !== null && effectiveMa > 0) {
      return {
        status: "failed",
        effectiveMa,
        effectiveEf: ef,
        effectiveMf,
        label: `Reprovado (MA ${formatGrade(effectiveMa)} · MF 0,0)`,
      };
    }
    return {
      status: "failed",
      effectiveMa,
      effectiveEf: ef,
      effectiveMf,
      label: `Reprovado (MF ${formatGrade(effectiveMf)})`,
    };
  }

  if (effectiveMa !== null && effectiveMa < 3.0) {
    return {
      status: "failed",
      effectiveMa,
      effectiveEf: ef,
      effectiveMf,
      label: `Reprovado (MA ${formatGrade(effectiveMa)})`,
    };
  }

  if (effectiveMa !== null && effectiveMa < passingGrade - PASSING_EPSILON) {
    return {
      status: "pending_exam",
      effectiveMa,
      effectiveEf: ef,
      effectiveMf,
      label: `Sem nota final (MA ${formatGrade(effectiveMa)} · EF não lançada)`,
    };
  }

  return {
    status: "missing_grade",
    effectiveMa,
    effectiveEf: ef,
    effectiveMf,
    label: "Notas incompletas no sistema",
  };
}

export function systemStatusLabel(
  status: SystemDerivedStudentStatus,
  gradeLevel?: 1 | 2 | 3 | null,
): string {
  if (status === "approved") return "Aprovado";
  if (status === "partial_progression") return "Progressão parcial";
  if (status === "failed_grade") return gradeLevel === 3 ? "Reprovado" : "Reprovado por nota";
  if (status === "incomplete") return "Notas pendentes no sistema";
  return "Não encontrado no mapa";
}

function deriveOverallSystemStatus(
  statuses: readonly SystemSubjectStatus[],
  gradeLevel: 1 | 2 | 3 | null,
  partialProgressionLimit: number,
): SystemDerivedStudentStatus {
  const notApproved = statuses.filter(
    (status) => status !== "approved" && status !== "not_assessed",
  );
  if (notApproved.length === 0) return "approved";

  const onlyMissing = notApproved.every((status) => status === "missing_grade");
  if (onlyMissing) return "incomplete";

  if (gradeLevel === 3) return "failed_grade";
  if (notApproved.length > partialProgressionLimit) return "failed_grade";
  return "partial_progression";
}

function matchSagealSubjectsToCouncil(
  councilSubjects: readonly ClosingSubjectEvaluation[],
  sagealGrades: readonly ParsedSagealSubjectGrade[],
): {
  byCouncilSubjectId: Map<string, ParsedSagealSubjectGrade>;
  unmatchedSagealGrades: ParsedSagealSubjectGrade[];
} {
  const byCouncilSubjectId = new Map<string, ParsedSagealSubjectGrade>();
  const usedSagealKeys = new Set<string>();

  const tryMatch = (
    predicate: (council: ClosingSubjectEvaluation, sageal: ParsedSagealSubjectGrade) => boolean,
  ) => {
    for (const council of councilSubjects) {
      if (byCouncilSubjectId.has(council.subjectId)) continue;
      const candidates = sagealGrades.filter(
        (sageal) => !usedSagealKeys.has(sageal.subjectKey) && predicate(council, sageal),
      );
      if (candidates.length === 1) {
        byCouncilSubjectId.set(council.subjectId, candidates[0]);
        usedSagealKeys.add(candidates[0].subjectKey);
      }
    }
  };

  // 1. Nome normalizado idêntico
  tryMatch(
    (council, sageal) => normalizeSubjectName(council.subjectName) === normalizeSubjectName(sageal.subjectName),
  );
  // 2. Alias / nome canônico conhecido
  tryMatch(
    (council, sageal) => canonicalSubjectToken(council.subjectName) === canonicalSubjectToken(sageal.subjectName),
  );
  // 3. Nome curto ou sigla
  tryMatch(
    (council, sageal) =>
      normalizeTechnicalText(shortSubjectName(council.subjectName)) === normalizeTechnicalText(shortSubjectName(sageal.subjectName))
      || normalizeTechnicalText(subjectAbbreviation(council.subjectName)) === normalizeTechnicalText(sageal.subjectName),
  );
  // 4. Prefixo/inclusão inequívoca (para títulos truncados pelo SAGEAL)
  tryMatch((council, sageal) => {
    const a = normalizeTechnicalText(council.subjectName);
    const b = normalizeTechnicalText(sageal.subjectName);
    if (a.length < 4 || b.length < 4) return false;
    return a.startsWith(b) || b.startsWith(a);
  });

  const unmatchedSagealGrades = sagealGrades.filter((grade) => !usedSagealKeys.has(grade.subjectKey));
  return { byCouncilSubjectId, unmatchedSagealGrades };
}

function stripStatusSuffix(name: string): string {
  return name
    .replace(/\s*[\(\-]\s*(?:TRANSFERID[OA]|DESISTENTE|ABANDONO|CANCELAD[OA]|REMANEJAD[OA]).*$/i, "")
    .trim();
}

function matchSagealStudents(
  councilStudents: readonly CouncilClassMonitoringStudentInput[],
  sagealStudents: readonly ParsedSagealStudent[],
): {
  byEnrollmentId: Map<string, ParsedSagealStudent>;
  unmatchedSagealStudents: ParsedSagealStudent[];
} {
  const byEnrollmentId = new Map<string, ParsedSagealStudent>();
  const usedIndices = new Set<number>();

  const claim = (enrollmentId: string, index: number) => {
    byEnrollmentId.set(enrollmentId, sagealStudents[index]);
    usedIndices.add(index);
  };

  // 1. Matrícula exata (quando disponível no mapa)
  for (const student of councilStudents) {
    if (!student.enrollmentNumber) continue;
    const index = sagealStudents.findIndex(
      (candidate, idx) => !usedIndices.has(idx) && candidate.enrollmentNumber === student.enrollmentNumber,
    );
    if (index >= 0) claim(student.enrollmentId, index);
  }

  // 2. Nome normalizado exato (nome importado ou canônico)
  for (const student of councilStudents) {
    if (byEnrollmentId.has(student.enrollmentId)) continue;
    const targets = new Set([
      normalizedPersonName(student.name),
      ...(student.canonicalName ? [normalizedPersonName(student.canonicalName)] : []),
    ]);
    const index = sagealStudents.findIndex(
      (candidate, idx) => !usedIndices.has(idx) && targets.has(candidate.normalizedName),
    );
    if (index >= 0) claim(student.enrollmentId, index);
  }

  // 3. Nome normalizado removendo sufixo de situação (ex.: "MARIA - TRANSFERIDA")
  for (const student of councilStudents) {
    if (byEnrollmentId.has(student.enrollmentId)) continue;
    const target = normalizedPersonName(stripStatusSuffix(student.name));
    if (!target) continue;
    const index = sagealStudents.findIndex(
      (candidate, idx) => !usedIndices.has(idx) && normalizedPersonName(stripStatusSuffix(candidate.name)) === target,
    );
    if (index >= 0) claim(student.enrollmentId, index);
  }

  const unmatchedSagealStudents = sagealStudents.filter((_, idx) => !usedIndices.has(idx));
  return { byEnrollmentId, unmatchedSagealStudents };
}

function resolvePersistedState(
  divergenceKey: string,
  persistedStates: ReadonlyMap<string, PersistedDivergenceState> | undefined,
  lastUploadedAt: string | null | undefined,
): {
  status: MonitoringDivergenceStatus;
  statusUpdatedAt: string | null;
  statusUpdatedByName: string | null;
  staleCorrected: boolean;
} {
  const persisted = persistedStates?.get(divergenceKey);
  const status: MonitoringDivergenceStatus = persisted?.status ?? "pending_entry";
  const statusUpdatedAt = persisted?.updatedAt ?? null;
  const statusUpdatedByName = persisted?.updatedByName ?? null;
  const staleCorrected = Boolean(
    status === "corrected"
    && statusUpdatedAt
    && lastUploadedAt
    && new Date(lastUploadedAt).getTime() > new Date(statusUpdatedAt).getTime(),
  );
  return { status, statusUpdatedAt, statusUpdatedByName, staleCorrected };
}

function councilExpectedSubjectSituation(
  councilStatus: ClosingCouncilStatus,
  subject: ClosingSubjectEvaluation,
): "approved" | "failed" | "pending_exam" | "not_assessed" {
  // Se o Conselho Final decidiu pela aprovação direta do estudante (inclusive por override),
  // todos os componentes avaliados precisam estar aprovados no SAGEAL.
  if (councilStatus === "approved" && subject.situation !== "not_assessed") {
    return "approved";
  }
  return subject.situation;
}

function subjectStatusesMatch(
  expected: "approved" | "failed" | "pending_exam" | "not_assessed",
  systemStatus: SystemSubjectStatus,
): boolean {
  if (expected === "not_assessed") return systemStatus === "not_assessed";
  if (expected === "approved") return systemStatus === "approved";
  // Se o Conselho indicou reprovação mas o professor já aprovou no SAGEAL,
  // ignoramos (não se reverte aprovação já lançada pelo professor).
  if (expected === "failed") {
    return systemStatus === "failed" || systemStatus === "pending_exam" || systemStatus === "approved";
  }
  // "pending_exam" no conselho (Em recuperação / Aguardando decisão) exige conferência até fechar.
  return false;
}

function buildTeacherGuidance(
  expected: "approved" | "failed" | "pending_exam" | "not_assessed",
  grade: ParsedSagealSubjectGrade | null,
  effectiveMa: number | null,
): { recommendedAction: MonitoringTeacherAction; adjustmentHint: string | null } {
  if (expected === "approved" || expected === "not_assessed") {
    const b1 = grade?.b1.value ?? null;
    const b2 = grade?.b2.value ?? null;
    const b3 = grade?.b3.value ?? null;
    const b4 = grade?.b4.value ?? null;
    const allFour = b1 !== null && b2 !== null && b3 !== null && b4 !== null;
    const points = allFour ? round2(b1 + b2 + b3 + b4) : effectiveMa !== null ? round2(effectiveMa * 4) : null;

    if (points !== null && points >= 12) {
      const requiredEf = calculateRequiredFinalExamGrade(points);
      if (requiredEf !== null && requiredEf > 0) {
        return {
          recommendedAction: "approve",
          adjustmentHint: `Lançar EF ≥ ${formatGrade(requiredEf)} ou ajustar bimestre (MF ≥ 6,0)`,
        };
      }
      return {
        recommendedAction: "approve",
        adjustmentHint: "Lançar nota da final (EF) ou ajustar bimestre (MF ≥ 6,0)",
      };
    }
    if (points !== null && points < 12) {
      return {
        recommendedAction: "approve",
        adjustmentHint: "Ajustar notas bimestrais (e lançar EF se necessário) até MF ≥ 6,0",
      };
    }
    return {
      recommendedAction: "approve",
      adjustmentHint: "Lançar notas bimestrais ou EF até MF ≥ 6,0",
    };
  }

  if (expected === "failed") {
    return {
      recommendedAction: "fail",
      adjustmentHint: "Ajustar notas lançadas para manter MF abaixo de 6,0",
    };
  }

  return {
    recommendedAction: "review",
    adjustmentHint: "Confirmar situação da prova pendente com a coordenação",
  };
}

export function compareClassWithSagealMap(
  councilStudents: readonly CouncilClassMonitoringStudentInput[],
  sagealMap: ParsedSagealGradeMap,
  options: CompareClassWithSagealOptions,
): ClassComparisonResult {
  const passingGrade = options.passingGrade ?? COUNCIL_CRITERIA.termExpectedPoints;
  const partialProgressionLimit = options.partialProgressionLimit ?? COUNCIL_CRITERIA.partialProgressionLimit;
  const considerFormativeItineraries = options.considerFormativeItineraries ?? false;
  const ungradedMapSubjects = detectUngradedMapSubjects(sagealMap);
  const { byEnrollmentId, unmatchedSagealStudents } = matchSagealStudents(
    councilStudents,
    sagealMap.students,
  );

  let matchedStudents = 0;
  let divergentStudents = 0;
  let criticalStudents = 0;
  let divergenceItemsCount = 0;
  let observationStudents = 0;
  let observationItemsCount = 0;
  const divergentRows: MonitoringDivergentStudent[] = [];
  const observationRows: MonitoringDivergentStudent[] = [];
  const activeDivergenceKeys: string[] = [];

  for (const student of councilStudents) {
    const { evaluation } = student;
    const councilStatus = evaluation.status;
    const councilLabel = closingStatusLabel(councilStatus, options.gradeLevel);
    const sagealStudent = byEnrollmentId.get(student.enrollmentId);

    // Transferidos estão fora do fluxo letivo e não geram divergência de notas.
    if (councilStatus === "transferred") {
      matchedStudents += 1;
      continue;
    }

    // Desistentes ausentes no mapa permanecem concordantes.
    if (councilStatus === "dropout" && !sagealStudent) {
      matchedStudents += 1;
      continue;
    }

    if (!sagealStudent) {
      const divergenceKey = `enrollment:${student.enrollmentId}:missing_in_map`;
      activeDivergenceKeys.push(divergenceKey);
      const state = resolvePersistedState(divergenceKey, options.persistedStates, options.lastUploadedAt);
      const isCritical = councilStatus === "approved";
      divergentStudents += 1;
      if (isCritical) criticalStudents += 1;
      divergenceItemsCount += 1;
      divergentRows.push({
        studentKey: student.enrollmentId,
        enrollmentId: student.enrollmentId,
        studentId: student.studentId,
        enrollmentNumber: student.enrollmentNumber,
        studentName: student.name,
        councilStatus,
        councilStatusLabel: councilLabel,
        councilReasonLabel: evaluation.reasonLabel,
        councilFailedSubjects: evaluation.failedSubjects.map((subject) => subject.subjectName),
        systemStatus: "not_found",
        systemStatusLabel: systemStatusLabel("not_found", options.gradeLevel),
        isCriticalApprovalMismatch: isCritical,
        items: [
          {
            divergenceKey,
            kind: "missing_in_map",
            subjectId: null,
            subjectName: "Estudante ausente no mapa",
            teacherName: null,
            recommendedAction: "review",
            adjustmentHint: null,
            councilSubjectLabel: councilLabel,
            systemSubjectLabel: "Não localizado no Mapa Geral do SAGEAL",
            b1: null,
            b2: null,
            b3: null,
            b4: null,
            ma: null,
            ef: null,
            mf: null,
            rawEf: null,
            rawMf: null,
            ...state,
          },
        ],
      });
      continue;
    }

    const { byCouncilSubjectId, unmatchedSagealGrades } = matchSagealSubjectsToCouncil(
      evaluation.subjects,
      sagealStudent.grades,
    );

    // Passo 1: deriva a situação de cada componente no SAGEAL e a situação geral do estudante no sistema.
    const evaluatedCouncilSubjects = evaluation.subjects.map((councilSubject) => {
      const expected = councilExpectedSubjectSituation(councilStatus, councilSubject);
      const sagealGrade = byCouncilSubjectId.get(councilSubject.subjectId) ?? null;
      if (!sagealGrade) {
        return { councilSubject, expected, sagealGrade: null, derived: null };
      }
      const treatAllEmptyAsNotAssessed =
        expected === "not_assessed"
        || (!considerFormativeItineraries && councilSubject.isItinerary)
        || ungradedMapSubjects.has(sagealGrade.subjectKey);
      const derived = deriveSystemSubjectOutcome(sagealGrade, {
        passingGrade,
        treatAllEmptyAsNotAssessed,
      });
      return { councilSubject, expected, sagealGrade, derived };
    });

    const evaluatedExtraGrades = unmatchedSagealGrades.map((extraGrade) => {
      const treatEmptyItinerary =
        ungradedMapSubjects.has(extraGrade.subjectKey)
        || (!considerFormativeItineraries && isFormativeItinerarySubject(extraGrade.subjectName));
      const derived = deriveSystemSubjectOutcome(extraGrade, {
        passingGrade,
        treatAllEmptyAsNotAssessed: treatEmptyItinerary,
      });
      return { extraGrade, derived };
    });

    const allSystemSubjectStatuses: SystemSubjectStatus[] = [];
    for (const entry of evaluatedCouncilSubjects) {
      if (entry.derived) {
        allSystemSubjectStatuses.push(entry.derived.status);
      } else if (entry.expected !== "not_assessed" && councilStatus !== "dropout") {
        allSystemSubjectStatuses.push("missing_grade");
      }
    }
    for (const entry of evaluatedExtraGrades) {
      allSystemSubjectStatuses.push(entry.derived.status);
    }

    const systemStatus = deriveOverallSystemStatus(
      allSystemSubjectStatuses,
      options.gradeLevel,
      partialProgressionLimit,
    );

    // Regras para alunos já reprovados ou em progressão parcial:
    // 1. Se o aluno já está reprovado no Conselho (inclusive via seletor geral ou frequência)
    //    e também já está reprovado no SAGEAL:
    //    - provas pendentes são ignoradas;
    //    - disciplinas marcadas como "Aprovado" no Conselho mas reprovadas no SAGEAL viram
    //      apenas "Observação" para a coordenação (não entram em cobrança aos professores).
    // 2. Se o aluno já está em Progressão Parcial no Conselho e também em Progressão Parcial
    //    (ou Aprovado) no SAGEAL, ignorar provas pendentes implícitas — manter apenas as explícitas.
    const isAlreadyRetainedInBoth =
      councilStatus === "failed_attendance"
      || (councilStatus === "failed_grade" && systemStatus === "failed_grade");
    const ignoreAllPendingExams = isAlreadyRetainedInBoth;
    const ignoreImplicitPendingExams =
      councilStatus === "partial_progression"
      && (systemStatus === "partial_progression" || systemStatus === "approved");
    const retainedObservationReason =
      "Estudante já reprovado no Conselho e no SAGEAL — não altera o resultado geral.";

    // Passo 2: registra as divergências efetivas e observações componente a componente.
    const items: MonitoringDivergenceItem[] = [];
    const observationItems: MonitoringDivergenceItem[] = [];

    for (const { councilSubject, expected, sagealGrade, derived } of evaluatedCouncilSubjects) {
      if (expected === "pending_exam") {
        if (ignoreAllPendingExams) continue;
        if (ignoreImplicitPendingExams && councilSubject.decision !== "pending_exam") continue;
      }

      if (!sagealGrade || !derived) {
        // Se a disciplina é dispensada/não avaliada no conselho e não existe no mapa, ok.
        if (expected === "not_assessed") continue;
        // Para desistentes, ausência de coluna específica não gera divergência se o aluno não está passando.
        if (councilStatus === "dropout") continue;

        const divergenceKey = `enrollment:${student.enrollmentId}:subject:${councilSubject.subjectId}`;
        activeDivergenceKeys.push(divergenceKey);
        const state = resolvePersistedState(divergenceKey, options.persistedStates, options.lastUploadedAt);
        const guidance = buildTeacherGuidance(expected, null, null);
        const isObservationOnly = isAlreadyRetainedInBoth && expected === "approved";
        const targetList = isObservationOnly ? observationItems : items;
        targetList.push({
          divergenceKey,
          kind: "subject",
          subjectId: councilSubject.subjectId,
          subjectName: councilSubject.subjectName,
          teacherName: options.teacherBySubjectId?.get(councilSubject.subjectId) ?? null,
          ...guidance,
          councilSubjectLabel:
            councilStatus === "approved" && councilSubject.situation !== "approved"
              ? "Aprovado (Conselho)"
              : closingSubjectSituationLabel(councilSubject),
          systemSubjectLabel: "Componente ausente no mapa",
          b1: null,
          b2: null,
          b3: null,
          b4: null,
          ma: null,
          ef: null,
          mf: null,
          rawEf: null,
          rawMf: null,
          ...state,
          isObservationOnly,
          observationReason: isObservationOnly ? retainedObservationReason : null,
        });
        continue;
      }

      if (councilStatus === "dropout") continue;

      const isClassWideUngradedItinerary =
        ungradedMapSubjects.has(sagealGrade.subjectKey) && councilSubject.isItinerary;
      const matches =
        subjectStatusesMatch(expected, derived.status)
        || (isClassWideUngradedItinerary && derived.status === "not_assessed" && expected === "approved");

      if (!matches) {
        const divergenceKey = `enrollment:${student.enrollmentId}:subject:${councilSubject.subjectId}`;
        activeDivergenceKeys.push(divergenceKey);
        const state = resolvePersistedState(divergenceKey, options.persistedStates, options.lastUploadedAt);
        const councilSubLabel =
          councilStatus === "approved" && councilSubject.situation !== "approved"
            ? "Aprovado (Conselho)"
            : closingSubjectSituationLabel(councilSubject);

        const guidance = buildTeacherGuidance(expected, sagealGrade, derived.effectiveMa);
        const isObservationOnly = isAlreadyRetainedInBoth && expected === "approved";
        const targetList = isObservationOnly ? observationItems : items;
        targetList.push({
          divergenceKey,
          kind: "subject",
          subjectId: councilSubject.subjectId,
          subjectName: councilSubject.subjectName,
          teacherName: options.teacherBySubjectId?.get(councilSubject.subjectId) ?? null,
          ...guidance,
          councilSubjectLabel: councilSubLabel,
          systemSubjectLabel: derived.label,
          b1: sagealGrade.b1.value,
          b2: sagealGrade.b2.value,
          b3: sagealGrade.b3.value,
          b4: sagealGrade.b4.value,
          ma: derived.effectiveMa,
          ef: derived.effectiveEf,
          mf: derived.effectiveMf,
          rawEf: sagealGrade.ef.raw,
          rawMf: sagealGrade.mf.raw,
          ...state,
          isObservationOnly,
          observationReason: isObservationOnly ? retainedObservationReason : null,
        });
      }
    }

    // Componentes extras presentes no mapa do SAGEAL que não puderam ser pareados no conselho.
    for (const { extraGrade, derived } of evaluatedExtraGrades) {
      if (councilStatus === "dropout") continue;
      if (derived.status !== "approved" && derived.status !== "not_assessed") {
        const divergenceKey = `enrollment:${student.enrollmentId}:map_subject:${extraGrade.subjectKey}`;
        activeDivergenceKeys.push(divergenceKey);
        const state = resolvePersistedState(divergenceKey, options.persistedStates, options.lastUploadedAt);
        const guidance = buildTeacherGuidance(
          councilStatus === "approved" ? "approved" : "pending_exam",
          extraGrade,
          derived.effectiveMa,
        );
        items.push({
          divergenceKey,
          kind: "subject",
          subjectId: null,
          subjectName: extraGrade.subjectName,
          teacherName: null,
          ...guidance,
          councilSubjectLabel: councilStatus === "approved" ? "Aprovado" : "Sem correspondência no conselho",
          systemSubjectLabel: derived.label,
          b1: extraGrade.b1.value,
          b2: extraGrade.b2.value,
          b3: extraGrade.b3.value,
          b4: extraGrade.b4.value,
          ma: derived.effectiveMa,
          ef: derived.effectiveEf,
          mf: derived.effectiveMf,
          rawEf: extraGrade.ef.raw,
          rawMf: extraGrade.mf.raw,
          ...state,
        });
      }
    }

    if (councilStatus === "dropout") {
      // Só diverge para desistente se o sistema estiver aprovando o estudante (direto ou com PP).
      if (systemStatus === "approved" || systemStatus === "partial_progression") {
        const divergenceKey = `enrollment:${student.enrollmentId}:overall`;
        activeDivergenceKeys.push(divergenceKey);
        const state = resolvePersistedState(divergenceKey, options.persistedStates, options.lastUploadedAt);
        items.push({
          divergenceKey,
          kind: "overall",
          subjectId: null,
          subjectName: "Resultado geral",
          teacherName: null,
          recommendedAction: "review",
          adjustmentHint: null,
          councilSubjectLabel: councilLabel,
          systemSubjectLabel: systemStatusLabel(systemStatus, options.gradeLevel),
          b1: null,
          b2: null,
          b3: null,
          b4: null,
          ma: null,
          ef: null,
          mf: null,
          rawEf: null,
          rawMf: null,
          ...state,
        });
      }
    } else if (councilStatus !== "failed_attendance") {
      // Se no SAGEAL o aluno já está em situação igual ou mais favorável (ex.: professor aprovou
      // disciplina que estava para reprovar no Conselho), não gerar divergência geral.
      const overallAcceptable =
        (councilStatus === "approved" && systemStatus === "approved")
        || (councilStatus === "partial_progression"
          && (systemStatus === "partial_progression" || systemStatus === "approved"))
        || (councilStatus === "failed_grade"
          && (systemStatus === "failed_grade" || systemStatus === "partial_progression" || systemStatus === "approved"));

      if (!overallAcceptable && items.length === 0) {
        const divergenceKey = `enrollment:${student.enrollmentId}:overall`;
        activeDivergenceKeys.push(divergenceKey);
        const state = resolvePersistedState(divergenceKey, options.persistedStates, options.lastUploadedAt);
        items.push({
          divergenceKey,
          kind: "overall",
          subjectId: null,
          subjectName: "Resultado geral",
          teacherName: null,
          recommendedAction: "review",
          adjustmentHint: null,
          councilSubjectLabel: councilLabel,
          systemSubjectLabel: systemStatusLabel(systemStatus, options.gradeLevel),
          b1: null,
          b2: null,
          b3: null,
          b4: null,
          ma: null,
          ef: null,
          mf: null,
          rawEf: null,
          rawMf: null,
          ...state,
        });
      }
    }

    if (observationItems.length > 0) {
      observationStudents += 1;
      observationItemsCount += observationItems.length;
      observationRows.push({
        studentKey: student.enrollmentId,
        enrollmentId: student.enrollmentId,
        studentId: student.studentId,
        enrollmentNumber: student.enrollmentNumber,
        studentName: student.name,
        councilStatus,
        councilStatusLabel: councilLabel,
        councilReasonLabel: evaluation.reasonLabel,
        councilFailedSubjects: evaluation.failedSubjects.map((subject) => subject.subjectName),
        systemStatus,
        systemStatusLabel: systemStatusLabel(systemStatus, options.gradeLevel),
        isCriticalApprovalMismatch: false,
        items: observationItems.sort((a, b) => a.subjectName.localeCompare(b.subjectName, "pt-BR")),
      });
    }

    if (items.length === 0) {
      matchedStudents += 1;
      continue;
    }

    const isCritical = councilStatus === "approved" && systemStatus !== "approved";
    divergentStudents += 1;
    if (isCritical) criticalStudents += 1;
    divergenceItemsCount += items.length;
    divergentRows.push({
      studentKey: student.enrollmentId,
      enrollmentId: student.enrollmentId,
      studentId: student.studentId,
      enrollmentNumber: student.enrollmentNumber,
      studentName: student.name,
      councilStatus,
      councilStatusLabel: councilLabel,
      councilReasonLabel: evaluation.reasonLabel,
      councilFailedSubjects: evaluation.failedSubjects.map((subject) => subject.subjectName),
      systemStatus,
      systemStatusLabel: systemStatusLabel(systemStatus, options.gradeLevel),
      isCriticalApprovalMismatch: isCritical,
      items: items.sort((a, b) => a.subjectName.localeCompare(b.subjectName, "pt-BR")),
    });
  }

  // Estudantes presentes no mapa do SAGEAL sem correspondência no Conselho Final da turma.
  for (const extraStudent of unmatchedSagealStudents) {
    const extraOutcomes = extraStudent.grades.map((grade) =>
      deriveSystemSubjectOutcome(grade, {
        passingGrade,
        treatAllEmptyAsNotAssessed:
          ungradedMapSubjects.has(grade.subjectKey)
          || (!considerFormativeItineraries && isFormativeItinerarySubject(grade.subjectName)),
      }),
    );
    const extraSystemStatus = deriveOverallSystemStatus(
      extraOutcomes.map((item) => item.status),
      options.gradeLevel,
      partialProgressionLimit,
    );
    const divergenceKey = `extra:${extraStudent.normalizedName}`;
    activeDivergenceKeys.push(divergenceKey);
    const state = resolvePersistedState(divergenceKey, options.persistedStates, options.lastUploadedAt);
    divergentStudents += 1;
    divergenceItemsCount += 1;
    divergentRows.push({
      studentKey: divergenceKey,
      enrollmentId: null,
      studentId: null,
      enrollmentNumber: extraStudent.enrollmentNumber,
      studentName: extraStudent.name,
      councilStatus: null,
      councilStatusLabel: "Não consta no Conselho",
      councilReasonLabel: null,
      councilFailedSubjects: [],
      systemStatus: extraSystemStatus,
      systemStatusLabel: systemStatusLabel(extraSystemStatus, options.gradeLevel),
      isCriticalApprovalMismatch: false,
      items: [
        {
          divergenceKey,
          kind: "extra_in_map",
          subjectId: null,
          subjectName: "Estudante sem vínculo no Conselho",
          teacherName: null,
          recommendedAction: "review",
          adjustmentHint: null,
          councilSubjectLabel: "Não localizado no Conselho Final",
          systemSubjectLabel: `Consta no mapa (${systemStatusLabel(extraSystemStatus, options.gradeLevel)})`,
          b1: null,
          b2: null,
          b3: null,
          b4: null,
          ma: null,
          ef: null,
          mf: null,
          rawEf: null,
          rawMf: null,
          ...state,
        },
      ],
    });
  }

  // Ordena priorizando casos críticos (aprovado direto no conselho com divergência no sistema) e depois nome.
  divergentRows.sort(
    (a, b) =>
      Number(b.isCriticalApprovalMismatch) - Number(a.isCriticalApprovalMismatch)
      || a.studentName.localeCompare(b.studentName, "pt-BR"),
  );
  observationRows.sort((a, b) => a.studentName.localeCompare(b.studentName, "pt-BR"));

  return {
    checkedStudents: councilStudents.length,
    matchedStudents,
    divergentStudents,
    criticalStudents,
    divergenceItemsCount,
    observationStudents,
    observationItemsCount,
    students: divergentRows,
    observationStudentRows: observationRows,
    activeDivergenceKeys,
  };
}
