import { unstable_cache } from "next/cache";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { calculateStudentAlerts } from "@/lib/class-council/calculateAlerts";
import { calculateProjectedFlow, type ProjectedFlowStudent, type ProjectedFlowStudentInput, type ProjectedFlowSummary } from "@/lib/class-council/calculateFlow";
import { resolveCouncilCriteria } from "@/lib/class-council/constants";
import { evaluateFinalStudent, summarizeFinalCouncil } from "@/lib/class-council/finalCouncil";
import { isMissingGradeResult, isSpecialGradeResult } from "@/lib/class-council/gradeResults";
import { filterDashboardStudents, normalizeDashboardSearch } from "@/lib/dashboard/studentFilters";
import { listStudentOccurrenceSummaries } from "@/services/server/studentOccurrenceService";
import type { FinalResultOverride, FinalStudentEvaluation } from "@/types/class-council";
import type { DashboardClassSummary, DashboardMatrixCell, DashboardMissingGradeDetail, DashboardPeriod, DashboardQualityItem, DashboardStudent, DashboardStudentFilter, DashboardStudentsPage, PedagogicalDashboardData, PedagogicalDashboardOverviewData } from "@/types/dashboard";
import type { Tables } from "@/types/database.types";

function assertNoError(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

export type DashboardFilters = { year?: number; term?: number };
export type DashboardStudentQuery = { metric?: DashboardStudentFilter; gradeLevel?: 1 | 2 | 3; subjectIds?: string[]; search?: string; cursor?: number; limit?: number };

type DashboardOverview = Omit<PedagogicalDashboardOverviewData, "periods">;
type DashboardPopulation = Pick<PedagogicalDashboardData, "students">;
type DashboardOverviewContext = {
  periods: Array<DashboardPeriod & { importId: string }>;
  revision: string | null;
};

type DashboardInputs = {
  council: Pick<Tables<"class_councils">, "id" | "term" | "criteria" | "consider_formative_itineraries" | "flow_target_rate"> | null;
  importRecord: Pick<Tables<"class_council_imports">, "id" | "version" | "source_generated_at" | "confirmed_at" | "warning_count"> | null;
  classes: Array<Pick<Tables<"class_council_classes">, "id" | "official_code" | "display_name" | "grade_level" | "shift">>;
  enrollments: Array<Pick<Tables<"class_council_enrollments">, "id" | "council_class_id" | "student_id" | "discussed" | "activities_status" | "final_result_override">
  & Pick<Tables<"students">, "enrollment_number" | "current_situation">
  & Pick<Tables<"class_council_student_snapshots">, "attendance_rate" | "enrollment_status"> & {
    name: string;
    has_observation: boolean;
    has_positive_notes: boolean;
  }>;
  subjects: Array<Pick<Tables<"class_council_subjects">, "id" | "normalized_name" | "display_name">>;
  interventionTotal: number;
  interventionsByClass: Array<{ id: string; count: number }>;
  interventionsByEnrollment: Array<{ id: string; count: number }>;
  results: Array<[enrollmentId: string, subjectId: string, term: number, grade: number | null, gradeMarker: string | null, missingAbsences: boolean]>;
  behaviorCounts: Array<{ enrollment_id: string; count: number }>;
  gradeAdjustments: Array<Pick<Tables<"class_council_grade_adjustments">, "enrollment_id" | "subject_id" | "adjustment_type">>;
};

export async function listDashboardPeriods(): Promise<DashboardPeriod[]> {
  const { data, error } = await supabaseAdmin
    .from("class_councils")
    .select("id, school_year, term, council_kind")
    .not("current_import_id", "is", null)
    .is("archived_at", null)
    .order("school_year", { ascending: false })
    .order("term", { ascending: false })
    .order("id");
  assertNoError(error);
  return (data ?? [])
    .filter((item) => item.council_kind !== "final")
    .map((item) => ({ councilId: item.id, year: item.school_year, term: item.term }));
}

function findDashboardPeriod<T extends DashboardPeriod>(periods: T[], filters: DashboardFilters): T | null {
  return periods.find((period) =>
    (filters.year === undefined || period.year === filters.year)
    && (filters.term === undefined || period.term === filters.term),
  ) ?? null;
}

function finalEvaluationToFlowStudent(id: string, evaluation: FinalStudentEvaluation): ProjectedFlowStudent {
  if (evaluation.status === "transferred") {
    return { id, status: "excluded_movement", projectedFailedSubjects: null, projectedConclusion: null };
  }
  if (evaluation.status === "dropout") {
    return { id, status: "abandonment", projectedFailedSubjects: null, projectedConclusion: false };
  }
  if (!evaluation.countsInFlowDenominator) {
    return { id, status: "insufficient_data", projectedFailedSubjects: null, projectedConclusion: null };
  }
  if (evaluation.countsAsFlowApproved) {
    return {
      id,
      status: "projected_approved",
      projectedFailedSubjects: evaluation.finalExamSubjects.length + evaluation.failedSubjects.length,
      projectedConclusion: evaluation.gradeLevel === 3 ? evaluation.status === "approved" : null,
    };
  }
  return {
    id,
    status: "projected_retained",
    projectedFailedSubjects: evaluation.finalExamSubjects.length + evaluation.failedSubjects.length,
    projectedConclusion: evaluation.gradeLevel === 3 ? false : null,
  };
}

function summarizeFlowStudents(items: Array<{ gradeLevel: 1 | 2 | 3 | null; projection: ProjectedFlowStudent }>): ProjectedFlowSummary {
  const pct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 1000) / 10 : null);
  const projectedApproved = items.filter((item) => item.projection.status === "projected_approved").length;
  const projectedRetained = items.filter((item) => item.projection.status === "projected_retained").length;
  const abandonment = items.filter((item) => item.projection.status === "abandonment").length;
  const insufficientData = items.filter((item) => item.projection.status === "insufficient_data").length;
  const excludedMovement = items.filter((item) => item.projection.status === "excluded_movement").length;
  const resolved = projectedApproved + projectedRetained + abandonment;
  const eligible = items.length - excludedMovement;
  const thirdGradeResolvedItems = items.filter((item) => item.gradeLevel === 3 && item.projection.projectedConclusion !== null);
  const thirdGradeProjectedConclusion = thirdGradeResolvedItems.filter((item) => item.projection.projectedConclusion === true).length;
  return {
    total: items.length,
    resolved,
    projectedApproved,
    projectedRetained,
    abandonment,
    insufficientData,
    excludedMovement,
    projectedApprovalRate: pct(projectedApproved, resolved),
    coverageRate: pct(resolved, eligible) ?? 0,
    thirdGradeResolved: thirdGradeResolvedItems.length,
    thirdGradeProjectedConclusion,
    thirdGradeProjectedConclusionRate: pct(thirdGradeProjectedConclusion, thirdGradeResolvedItems.length),
  };
}

function emptyDashboardOverview(): DashboardOverview {
  const emptyFlow = calculateProjectedFlow([]).summary;
  return {
    selected: null,
    source: null,
    metrics: { students: 0, monitoring: 0, retentionRisk: 0, completionRisk: 0, lowAttendance: 0, infrequent: 0, dropout: 0, missingGrades: 0, pendingInterventions: 0 },
    matrix: [],
    classes: [],
    quality: { missingAttendance: 0, bySubject: [], byClass: [], missingGradeDetails: [] },
    flow: { overall: emptyFlow, byGrade: [], byClass: [] },
  };
}

function qualityItem(map: Map<string, DashboardQualityItem>, id: string, label: string) {
  const current = map.get(id) ?? { id, label, missingGrades: 0, specialResults: 0, missingAbsences: 0 };
  map.set(id, current);
  return current;
}

function getPedagogicalDashboard(selected: DashboardPeriod | null): Promise<DashboardOverview>;
function getPedagogicalDashboard(selected: DashboardPeriod | null, studentsOnly: true, search: string): Promise<DashboardPopulation>;
async function getPedagogicalDashboard(selected: DashboardPeriod | null, studentsOnly = false, search = ""): Promise<DashboardOverview | DashboardPopulation> {
  if (!selected) return studentsOnly ? { students: [] } : emptyDashboardOverview();

  const { data, error } = await supabaseAdmin.rpc("read_dashboard_inputs", {
    p_council_id: selected.councilId,
    p_students_only: studentsOnly,
    // Keep locale-specific case folding in JS for searches outside ASCII after
    // stripping accents. Normal Portuguese searches can narrow the SQL reads.
    p_search: /^[\x20-\x7e]*$/.test(search) ? search : "",
  });
  assertNoError(error);
  const { council, importRecord, classes, enrollments: activeEnrollments, subjects, interventionTotal, interventionsByClass, interventionsByEnrollment, results, behaviorCounts, gradeAdjustments } = data as unknown as DashboardInputs;
  if (!council || !importRecord || !classes.length) return studentsOnly ? { students: [] } : emptyDashboardOverview();
  const adjustmentsByEnrollment = new Map<string, string[]>();
  const allowFinalByEnrollment = new Map<string, string[]>();
  for (const row of gradeAdjustments) {
    const target = row.adjustment_type === "allow_final_exam" ? allowFinalByEnrollment : adjustmentsByEnrollment;
    const list = target.get(row.enrollment_id) ?? [];
    list.push(row.subject_id);
    target.set(row.enrollment_id, list);
  }

  const criteria = resolveCouncilCriteria(council.criteria);
  const classMap = new Map(classes.map((item) => [item.id, item]));
  const subjectMap = new Map(subjects.map((item) => [item.id, item]));
  const resultsByEnrollment = new Map<string, Array<{ term: number; grade: number | null; gradeMarker: string | null; subjectId: string; subjectName: string }>>();
  for (const [enrollmentId, subjectId, term, grade, gradeMarker] of results) {
    const current = resultsByEnrollment.get(enrollmentId) ?? [];
    current.push({ term, grade, gradeMarker, subjectId, subjectName: subjectMap.get(subjectId)?.display_name ?? "Disciplina" });
    resultsByEnrollment.set(enrollmentId, current);
  }
  const pendingByEnrollment = new Map(interventionsByEnrollment.map((item) => [item.id, item.count]));

  const isFinalCouncil = council.term === 4;
  const flowTargetRate = council.flow_target_rate === null ? null : Number(council.flow_target_rate);
  const finalEvaluationByEnrollment = new Map<string, FinalStudentEvaluation>();
  const baseDashboardStudents = activeEnrollments.map((enrollment) => {
    const { name, enrollment_status: enrollmentStatus } = enrollment;
    const councilClass = classMap.get(enrollment.council_class_id)!;
    const alertResults = resultsByEnrollment.get(enrollment.id) ?? [];
    const gradeLevel = councilClass.grade_level as 1 | 2 | 3 | null;
    const attendanceRate = enrollment.attendance_rate === null ? null : Number(enrollment.attendance_rate);
    const attendanceSituation = enrollment.current_situation as DashboardStudent["attendanceSituation"];
    if (isFinalCouncil) {
      finalEvaluationByEnrollment.set(enrollment.id, evaluateFinalStudent({
        gradeLevel, attendanceRate, enrollmentStatus, attendanceSituation,
        finalResultOverride: enrollment.final_result_override as FinalResultOverride | null,
        manualAdjustmentSubjectIds: adjustmentsByEnrollment.get(enrollment.id) ?? [],
        manualAllowFinalExamSubjectIds: allowFinalByEnrollment.get(enrollment.id) ?? [],
        results: alertResults,
      }, { considerFormativeItineraries: council.consider_formative_itineraries, criteria }));
    }
    return {
      studentId: enrollment.student_id,
      enrollmentId: enrollment.id,
      name,
      enrollmentNumber: enrollment.enrollment_number,
      classId: councilClass.id,
      className: councilClass.display_name,
      gradeLevel,
      attendanceRate,
      enrollmentStatus,
      attendanceSituation,
      pendingInterventions: pendingByEnrollment.get(enrollment.id) ?? 0,
      occurrences: { count: 0, latest: null },
      alerts: calculateStudentAlerts({ name, attendanceRate, gradeLevel, results: alertResults }, council.term, criteria),
    };
  });
  const flowOptions = { partialProgressionLimit: criteria.partialProgressionLimit, attendanceRetentionThreshold: criteria.attendanceRetentionThreshold };
  const flowInputs: ProjectedFlowStudentInput[] = baseDashboardStudents.map((student) => ({
    id: student.enrollmentId,
    gradeLevel: student.gradeLevel,
    enrollmentStatus: student.enrollmentStatus,
    attendanceSituation: student.attendanceSituation,
    attendanceRate: student.attendanceRate,
    alerts: student.alerts,
  }));
  const overallFlow = isFinalCouncil
    ? (() => {
        const items = baseDashboardStudents.map((student) => ({
          gradeLevel: student.gradeLevel,
          projection: finalEvaluationToFlowStudent(student.enrollmentId, finalEvaluationByEnrollment.get(student.enrollmentId)!),
        }));
        return { summary: summarizeFlowStudents(items), students: items.map((item) => item.projection) };
      })()
    : calculateProjectedFlow(flowInputs, flowOptions);
  const projectedFlowByStudent = new Map(overallFlow.students.map((item) => [item.id, item]));
  const dashboardStudents: DashboardStudent[] = baseDashboardStudents.map((student) => {
    const projection = projectedFlowByStudent.get(student.enrollmentId)!;
    return { ...student, projectedFlowStatus: projection.status, projectedFailedSubjects: projection.projectedFailedSubjects, projectedConclusion: projection.projectedConclusion };
  });
  if (studentsOnly) return { students: dashboardStudents.sort((a, b) => a.name.localeCompare(b.name, "pt-BR")) };

  const activeEnrollmentById = new Map(activeEnrollments.map((item) => [item.id, item]));
  const activeEnrollmentsByClass = new Map<string, typeof activeEnrollments>();
  for (const enrollment of activeEnrollments) {
    const values = activeEnrollmentsByClass.get(enrollment.council_class_id) ?? [];
    values.push(enrollment);
    activeEnrollmentsByClass.set(enrollment.council_class_id, values);
  }
  const behaviorsByEnrollment = new Map(behaviorCounts.map((item) => [item.enrollment_id, item.count]));
  const pendingByClass = new Map(interventionsByClass.map((item) => [item.id, item.count]));
  const dashboardStudentByEnrollment = new Map(dashboardStudents.map((student) => [student.enrollmentId, student]));
  const dashboardStudentsByClass = new Map<string, DashboardStudent[]>();
  const flowInputsByClass = new Map<string, ProjectedFlowStudentInput[]>();
  for (const student of dashboardStudents) {
    const students = dashboardStudentsByClass.get(student.classId) ?? [];
    students.push(student);
    dashboardStudentsByClass.set(student.classId, students);
  }
  for (const input of flowInputs) {
    const student = dashboardStudentByEnrollment.get(input.id);
    if (!student) continue;
    const inputs = flowInputsByClass.get(student.classId) ?? [];
    inputs.push(input);
    flowInputsByClass.set(student.classId, inputs);
  }
  const flowByGrade = ([1, 2, 3] as const).map((gradeLevel) => {
    const summary = isFinalCouncil
      ? summarizeFlowStudents(
          dashboardStudents
            .filter((student) => student.gradeLevel === gradeLevel)
            .map((student) => ({ gradeLevel: student.gradeLevel, projection: projectedFlowByStudent.get(student.enrollmentId)! })),
        )
      : calculateProjectedFlow(flowInputs.filter((student) => student.gradeLevel === gradeLevel), flowOptions).summary;
    return { id: String(gradeLevel), label: `${gradeLevel}ª série`, ...summary };
  }).filter((item) => item.total > 0);
  const flowByClass = classes.map((item) => {
    const summary = isFinalCouncil
      ? summarizeFlowStudents(
          (dashboardStudentsByClass.get(item.id) ?? []).map((student) => ({
            gradeLevel: student.gradeLevel,
            projection: projectedFlowByStudent.get(student.enrollmentId)!,
          })),
        )
      : calculateProjectedFlow(flowInputsByClass.get(item.id) ?? [], flowOptions).summary;
    return { id: item.id, label: item.display_name, ...summary };
  }).filter((item) => item.total > 0).sort((a, b) => (a.projectedApprovalRate ?? 101) - (b.projectedApprovalRate ?? 101));
  const finalSummary = isFinalCouncil
    ? summarizeFinalCouncil([...finalEvaluationByEnrollment.values()], flowTargetRate)
    : null;

  const matrixMap = new Map<string, DashboardMatrixCell>();
  for (const student of dashboardStudents) {
    for (const detail of student.alerts.subjectDetails) {
      if (detail.incomplete) continue;
      const subject = subjectMap.get(detail.subjectId);
      if (!subject) continue;
      const key = `${student.gradeLevel ?? "unknown"}:${subject.normalized_name}`;
      const cell = matrixMap.get(key) ?? { gradeLevel: student.gradeLevel, normalizedName: subject.normalized_name, displayName: subject.display_name, subjectIds: [], offPace: 0, analyzed: 0, percentage: 0 };
      if (!cell.subjectIds.includes(subject.id)) cell.subjectIds.push(subject.id);
      cell.analyzed += 1;
      cell.offPace += Number(detail.offPace);
      matrixMap.set(key, cell);
    }
  }
  const matrix = [...matrixMap.values()].map((cell) => ({ ...cell, percentage: cell.analyzed ? Math.round((cell.offPace / cell.analyzed) * 1000) / 10 : 0 }));

  const bySubject = new Map<string, DashboardQualityItem>();
  const byClass = new Map<string, DashboardQualityItem>();
  const missingGradeDetails = new Map<string, Omit<DashboardMissingGradeDetail, "byTerm"> & { byTerm: Map<number, number> }>();
  for (const [enrollmentId, subjectId, term, grade, gradeMarker, missingAbsences] of results) {
    const subject = subjectMap.get(subjectId);
    const enrollment = activeEnrollmentById.get(enrollmentId);
    const councilClass = enrollment ? classMap.get(enrollment.council_class_id) : null;
    if (!subject || !councilClass) continue;
    const subjectQuality = qualityItem(bySubject, subject.normalized_name, subject.display_name);
    const classQuality = qualityItem(byClass, councilClass.id, councilClass.display_name);
    const gradeResult = { grade, gradeMarker };
    const isMissing = isMissingGradeResult(gradeResult);
    const isSpecial = isSpecialGradeResult(gradeResult);
    if (isMissing) {
      subjectQuality.missingGrades += 1;
      classQuality.missingGrades += 1;
      const key = `${councilClass.id}:${subject.id}`;
      const detail = missingGradeDetails.get(key) ?? {
        classId: councilClass.id,
        className: councilClass.display_name,
        classCode: councilClass.official_code,
        subjectId: subject.id,
        subjectName: subject.display_name,
        missingGrades: 0,
        byTerm: new Map<number, number>(),
      };
      detail.missingGrades += 1;
      detail.byTerm.set(term, (detail.byTerm.get(term) ?? 0) + 1);
      missingGradeDetails.set(key, detail);
    }
    if (isSpecial) { subjectQuality.specialResults += 1; classQuality.specialResults += 1; }
    if (missingAbsences) { subjectQuality.missingAbsences += 1; classQuality.missingAbsences += 1; }
  }

  const classSummaries: DashboardClassSummary[] = classes.map((item) => {
    const classStudents = dashboardStudentsByClass.get(item.id) ?? [];
    const classEnrollments = activeEnrollmentsByClass.get(item.id) ?? [];
    return {
      id: item.id,
      name: item.display_name,
      officialCode: item.official_code,
      gradeLevel: item.grade_level as 1 | 2 | 3 | null,
      shift: item.shift,
      students: classStudents.length,
      monitoring: classStudents.filter((student) => student.alerts.academicStatus === "monitoring").length,
      academicRisk: classStudents.filter((student) => student.alerts.academicRisk).length,
      lowAttendance: classStudents.filter((student) => student.alerts.lowAttendance).length,
      infrequent: classStudents.filter((student) => student.attendanceSituation === "infrequent").length,
      dropout: classStudents.filter((student) => student.attendanceSituation === "dropout").length,
      transferred: classStudents.filter((student) => student.attendanceSituation === "transferred").length,
      behaviorRecords: classEnrollments.reduce((total, enrollment) => total + (behaviorsByEnrollment.get(enrollment.id) ?? 0), 0),
      pendingInterventions: pendingByClass.get(item.id) ?? 0,
      riskWithoutRecord: classEnrollments.filter((enrollment) => {
        const student = dashboardStudentByEnrollment.get(enrollment.id);
        if (!student?.alerts.academicRisk) return false;
        return !enrollment.discussed
          && enrollment.activities_status === "not_informed"
          && !enrollment.has_observation
          && !enrollment.has_positive_notes
          && !(pendingByEnrollment.get(enrollment.id) ?? 0)
          && !(behaviorsByEnrollment.get(enrollment.id) ?? 0);
      }).length,
    };
  }).filter((item) => item.students > 0).sort((a, b) => b.academicRisk - a.academicRisk || b.monitoring - a.monitoring || a.name.localeCompare(b.name, "pt-BR"));

  return {
    selected,
    source: {
      importId: importRecord.id,
      version: importRecord.version,
      generatedAt: importRecord.source_generated_at,
      confirmedAt: importRecord.confirmed_at,
      warningCount: importRecord.warning_count,
      policyVersion: criteria.policyVersion,
      policySource: criteria.sourceReference,
    },
    metrics: {
      students: dashboardStudents.length,
      monitoring: dashboardStudents.filter((student) => student.alerts.academicStatus === "monitoring").length,
      retentionRisk: dashboardStudents.filter((student) => student.alerts.academicStatus === "retention_risk").length,
      completionRisk: dashboardStudents.filter((student) => student.alerts.academicStatus === "completion_risk").length,
      lowAttendance: dashboardStudents.filter((student) => student.alerts.lowAttendance).length,
      infrequent: dashboardStudents.filter((student) => student.attendanceSituation === "infrequent").length,
      dropout: dashboardStudents.filter((student) => student.attendanceSituation === "dropout").length,
      missingGrades: [...bySubject.values()].reduce((total, item) => total + item.missingGrades, 0),
      pendingInterventions: interventionTotal,
    },
    matrix: matrix.sort((a, b) => (a.gradeLevel ?? 9) - (b.gradeLevel ?? 9) || a.displayName.localeCompare(b.displayName, "pt-BR")),
    classes: classSummaries,
    quality: {
      missingAttendance: dashboardStudents.filter((student) => student.attendanceRate === null).length,
      bySubject: [...bySubject.values()].sort((a, b) => b.missingGrades - a.missingGrades || a.label.localeCompare(b.label, "pt-BR")),
      byClass: [...byClass.values()].sort((a, b) => b.missingGrades - a.missingGrades || a.label.localeCompare(b.label, "pt-BR")),
      missingGradeDetails: [...missingGradeDetails.values()].map((item) => ({
        ...item,
        byTerm: [...item.byTerm].map(([term, missingGrades]) => ({ term, missingGrades })).sort((a, b) => a.term - b.term),
      })).sort((a, b) => a.className.localeCompare(b.className, "pt-BR") || b.missingGrades - a.missingGrades || a.subjectName.localeCompare(b.subjectName, "pt-BR")),
    },
    flow: {
      overall: overallFlow.summary,
      byGrade: flowByGrade,
      byClass: flowByClass,
      isFinalCouncil,
      considerFormativeItineraries: council.consider_formative_itineraries,
      flowTargetRate,
      finalSummary,
    },
  };
}

const readCachedDashboardOverview = unstable_cache(
  (selected: DashboardPeriod, _importId: string, _revision: string) => getPedagogicalDashboard(selected),
  [
    "pedagogical-dashboard-overview-v1",
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    process.env.VERCEL_GIT_COMMIT_SHA ?? "",
  ],
  { revalidate: 300 },
);

export async function getPedagogicalDashboardOverview(filters: DashboardFilters = {}): Promise<PedagogicalDashboardOverviewData> {
  const { data, error } = await supabaseAdmin.rpc("read_dashboard_overview_context");
  if (error || !data) {
    // The revision is required only for safe caching, not for rendering.
    const periods = await listDashboardPeriods();
    return { ...await getPedagogicalDashboard(findDashboardPeriod(periods, filters)), periods };
  }

  const { periods: available, revision } = data as unknown as DashboardOverviewContext;
  const periods = available.map(({ importId: _importId, ...period }) => period);
  const selected = findDashboardPeriod(available, filters);
  if (!selected) return { ...emptyDashboardOverview(), periods };
  const { importId, ...period } = selected;
  const overview = revision
    ? await readCachedDashboardOverview(period, importId, revision)
    : await getPedagogicalDashboard(period);
  return { ...overview, periods };
}

export async function getPedagogicalDashboardStudents(filters: DashboardFilters, query: DashboardStudentQuery): Promise<DashboardStudentsPage> {
  const selected = findDashboardPeriod(await listDashboardPeriods(), filters);
  const dashboard = await getPedagogicalDashboard(selected, true, normalizeDashboardSearch(query.search ?? ""));
  const students = filterDashboardStudents(dashboard.students, query);
  const cursor = Math.max(0, query.cursor ?? 0);
  const limit = Math.min(100, Math.max(1, query.limit ?? 30));
  const pageItems = students.slice(cursor, cursor + limit);
  const occurrenceSummaries = await listStudentOccurrenceSummaries(pageItems.map((student) => student.studentId));
  const items = pageItems.map((student) => ({ ...student, occurrences: occurrenceSummaries.get(student.studentId) ?? { count: 0, latest: null } }));
  return { items, total: students.length, nextCursor: cursor + items.length < students.length ? cursor + items.length : null };
}
