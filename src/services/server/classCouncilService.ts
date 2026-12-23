import { unstable_cache } from "next/cache";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { filterActiveEnrollments } from "@/lib/class-council/activeImport";
import { calculateStudentAlerts, compareStudentPriority } from "@/lib/class-council/calculateAlerts";
import { BEHAVIOR_LABELS, COUNCIL_CRITERIA, councilCriteriaToJson, resolveCouncilCriteria, type CouncilCriteria } from "@/lib/class-council/constants";
import {
  compareFinalStudentPriority,
  DEFAULT_AUTO_APPROVE_MAX_MISSING_POINTS,
  evaluateFinalStudent,
  findAutoApproveCloseGradeCandidates,
  summarizeFinalCouncil,
} from "@/lib/class-council/finalCouncil";
import { closingEvaluationInput, compareClosingStudentPriority, evaluateClosingStudent, isClosingCouncil, summarizeClosingCouncil } from "@/lib/class-council/closingCouncil";
import { collectSupabasePages, SUPABASE_READ_PAGE_SIZE } from "@/lib/class-council/pagination";
import { parsePerformanceReport } from "@/lib/class-council/parsePerformanceReport";
import { isPcdStatus } from "@/lib/class-council/normalize";
import { hasPedagogicalContent } from "@/lib/class-council/studentRecord";
import { CouncilDomainError, optionalText } from "@/lib/class-council/validation";
import { assertCouncilCanComplete, assertCouncilCanReopen, findNextOpenClass } from "@/lib/class-council/stateRules";
import { downloadImportFile } from "@/services/server/classCouncilImportService";
import { applyAssignmentsAfterPerformanceImport } from "@/services/server/teacherAssignmentService";
import { listStudentOccurrenceSummaries } from "@/services/server/studentOccurrenceService";
import type { ActivitiesStatus, AttendanceSituation, BehaviorCategory, ClosingCouncilSummary, ClosingStudentEvaluation, CouncilClassOption, FinalCouncilSummary, FinalResultOverride, FinalStudentEvaluation, InterventionStatus } from "@/types/class-council";
import type { Database, Json } from "@/types/database.types";
import type { StudentOccurrenceSummary } from "@/types/student-occurrence";

function assertNoError(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

type CouncilEnrollmentRow = Pick<Database["public"]["Tables"]["class_council_enrollments"]["Row"], "id" | "council_class_id" | "student_id" | "activities_status" | "attendance_situation" | "final_result_override" | "next_year_notes"> & {
  students: Pick<Database["public"]["Tables"]["students"]["Row"], "enrollment_number" | "canonical_name" | "current_situation">;
};
type CouncilSnapshotRow = Pick<Database["public"]["Tables"]["class_council_student_snapshots"]["Row"], "enrollment_id" | "attendance_rate" | "imported_name" | "report_position" | "enrollment_status">;
type CouncilResultRow = Pick<Database["public"]["Tables"]["class_council_results"]["Row"], "enrollment_id" | "subject_id" | "term" | "grade" | "grade_marker" | "absences">;
type AcademicResult = Omit<CouncilResultRow, "absences">;
type CouncilAcademicInputs = {
  council: Pick<Database["public"]["Tables"]["class_councils"]["Row"], "term" | "criteria" | "consider_formative_itineraries"> | null;
  classes: Array<{ id: string; grade_level: number | null }>;
  enrollments: Array<CouncilEnrollmentRow & Omit<CouncilSnapshotRow, "enrollment_id">>;
  subjects: Array<Pick<Database["public"]["Tables"]["class_council_subjects"]["Row"], "id" | "council_class_id" | "display_name" | "teacher_name">>;
  adjustments: Awaited<ReturnType<typeof listCouncilGradeAdjustments>>;
  results: Array<[string, string, number, number | null, string | null]>;
};

function isMissingRpc(error: { code: string } | null) {
  return error?.code === "PGRST202" || error?.code === "42883";
}

async function readCouncilAcademicInputs(councilId: string, importId: string) {
  const { data, error } = await supabaseAdmin.rpc("read_council_academic_inputs", { p_council_id: councilId, p_import_id: importId });
  if (isMissingRpc(error)) return null;
  assertNoError(error);
  const input = data as unknown as CouncilAcademicInputs;
  if (!input.council) throw new CouncilDomainError("Importação do Conselho não encontrada.", 404, "not_found");
  return {
    ...input,
    council: input.council,
    snapshotRows: input.enrollments.map(({ id, imported_name, attendance_rate, enrollment_status, report_position }) => ({
      enrollment_id: id, imported_name, attendance_rate, enrollment_status, report_position,
    })),
    resultRows: input.results.map(([enrollment_id, subject_id, term, grade, grade_marker]): AcademicResult => ({
      enrollment_id, subject_id, term, grade, grade_marker,
    })),
  };
}

async function listCouncilEnrollments(classIds: string[]): Promise<CouncilEnrollmentRow[]> {
  if (!classIds.length) return [];
  return collectSupabasePages(async (from, to) => {
    const { data, error } = await supabaseAdmin
      .from("class_council_enrollments")
      .select("id, council_class_id, student_id, activities_status, attendance_situation, final_result_override, next_year_notes, students(enrollment_number, canonical_name, current_situation)")
      .in("council_class_id", classIds)
      .order("id")
      .range(from, to);
    assertNoError(error);
    return (data ?? []) as CouncilEnrollmentRow[];
  });
}

async function listEnrollmentDiscussedByClass(classIds: string[]): Promise<Map<string, boolean>> {
  if (!classIds.length) return new Map();
  const rows = await collectSupabasePages(async (from, to) => {
    const { data, error } = await supabaseAdmin
      .from("class_council_enrollments")
      .select("id, discussed")
      .in("council_class_id", classIds)
      .order("id")
      .range(from, to);
    assertNoError(error);
    return data ?? [];
  });
  return new Map(rows.map((row) => [row.id, Boolean(row.discussed)]));
}

async function listCouncilGradeAdjustments(enrollmentIds: string[]) {
  if (!enrollmentIds.length) return [];
  const batchSize = 60;
  const batches = Array.from({ length: Math.ceil(enrollmentIds.length / batchSize) }, (_, index) => enrollmentIds.slice(index * batchSize, (index + 1) * batchSize));
  const responses = await Promise.all(batches.map(async (batch) => {
    const { data, error } = await supabaseAdmin
      .from("class_council_grade_adjustments")
      .select("enrollment_id, subject_id, adjustment_type, inherited_from_fourth_term")
      .in("enrollment_id", batch);
    assertNoError(error);
    return data ?? [];
  }));
  return responses.flat();
}

function groupGradeAdjustments(rows: ReadonlyArray<{ enrollment_id: string; subject_id: string; adjustment_type: string; inherited_from_fourth_term?: boolean | null }>) {
  const approveByEnrollment = new Map<string, string[]>();
  const allowFinalByEnrollment = new Map<string, string[]>();
  const failedByEnrollment = new Map<string, string[]>();
  const inheritedByEnrollment = new Map<string, string[]>();
  for (const row of rows) {
    const target = row.adjustment_type === "allow_final_exam"
      ? allowFinalByEnrollment
      : row.adjustment_type === "fail"
        ? failedByEnrollment
        : approveByEnrollment;
    const list = target.get(row.enrollment_id) ?? [];
    list.push(row.subject_id);
    target.set(row.enrollment_id, list);
    if (row.inherited_from_fourth_term) {
      const inherited = inheritedByEnrollment.get(row.enrollment_id) ?? [];
      inherited.push(row.subject_id);
      inheritedByEnrollment.set(row.enrollment_id, inherited);
    }
  }
  return { approveByEnrollment, allowFinalByEnrollment, failedByEnrollment, inheritedByEnrollment };
}

async function listCouncilBehaviors(enrollmentIds: string[]) {
  const batchSize = 150;
  const batches = Array.from({ length: Math.ceil(enrollmentIds.length / batchSize) }, (_, index) => enrollmentIds.slice(index * batchSize, (index + 1) * batchSize));
  const responses = await Promise.all(batches.map(async (batch) => {
    const { data, error } = await supabaseAdmin
      .from("class_council_behaviors")
      .select("enrollment_id, category, description, created_at")
      .in("enrollment_id", batch)
      .order("created_at");
    assertNoError(error);
    return data ?? [];
  }));
  return responses.flat();
}

async function listImportSnapshots(importId: string): Promise<CouncilSnapshotRow[]> {
  return collectSupabasePages(async (from, to) => {
    const { data, error } = await supabaseAdmin
      .from("class_council_student_snapshots")
      .select("enrollment_id, attendance_rate, imported_name, report_position, enrollment_status")
      .eq("import_id", importId)
      .order("id")
      .range(from, to);
    assertNoError(error);
    return data ?? [];
  });
}

async function listImportResults(importId: string, enrollmentIds?: string[], throughTerm?: number): Promise<CouncilResultRow[]> {
  if (enrollmentIds && !enrollmentIds.length) return [];

  let countQuery = supabaseAdmin
    .from("class_council_results")
    .select("id", { count: "exact", head: true })
    .eq("import_id", importId);
  if (enrollmentIds) countQuery = countQuery.in("enrollment_id", enrollmentIds);
  if (throughTerm !== undefined) countQuery = countQuery.lte("term", throughTerm);
  const { count, error: countError } = await countQuery;
  assertNoError(countError);
  if (!count) return [];

  const pageStarts = Array.from({ length: Math.ceil(count / SUPABASE_READ_PAGE_SIZE) }, (_, index) => index * SUPABASE_READ_PAGE_SIZE);
  const rows: CouncilResultRow[] = [];
  const concurrency = 6;
  for (let index = 0; index < pageStarts.length; index += concurrency) {
    const pages = await Promise.all(pageStarts.slice(index, index + concurrency).map(async (from) => {
      let query = supabaseAdmin
      .from("class_council_results")
      .select("enrollment_id, subject_id, term, grade, grade_marker, absences")
      .eq("import_id", importId)
      .order("id");
      if (enrollmentIds) query = query.in("enrollment_id", enrollmentIds);
      if (throughTerm !== undefined) query = query.lte("term", throughTerm);
      const { data, error } = await query.range(from, from + SUPABASE_READ_PAGE_SIZE - 1);
      assertNoError(error);
      return data ?? [];
    }));
    for (const page of pages) rows.push(...page);
  }
  return rows;
}

async function getReportStudentPositions(councilId: string, importId: string, schoolYear: number, term: number, officialClassCode: string) {
  try {
    const { buffer } = await downloadImportFile(councilId, importId);
    const parsed = await parsePerformanceReport(buffer, { schoolYear, term, offering: "regular" });
    const parsedClass = parsed.classes.find((item) => item.officialCode === officialClassCode);
    if (!parsedClass) return new Map<string, number>();
    return new Map(parsedClass.students.map((student, index) => [student.enrollmentNumber, index]));
  } catch {
    // Importações anteriores à coluna report_position continuam acessíveis
    // mesmo se o arquivo privado estiver temporariamente indisponível.
    return new Map<string, number>();
  }
}

export async function listCouncils() {
  const { data, error } = await supabaseAdmin
    .from("class_councils")
    .select("id, school_year, term, council_kind, offering, meeting_date, status, current_import_id, created_at, class_council_classes(id, status)")
    .is("archived_at", null)
    .order("meeting_date", { ascending: false })
    .limit(50);
  assertNoError(error);
  return (data ?? []).map((council) => ({
    ...council,
    classCount: council.current_import_id ? council.class_council_classes.length : 0,
    completedClassCount: council.current_import_id ? council.class_council_classes.filter((item) => item.status === "completed").length : 0,
    class_council_classes: undefined,
  }));
}

async function getAnnualCouncilCriteria(schoolYear: number): Promise<CouncilCriteria> {
  const { data, error } = await supabaseAdmin
    .from("pedagogical_risk_policies")
    .select("version, annual_required_points, term_expected_points, partial_progression_limit, grade_1_2_attention_count, grade_3_attention_count, pressure_required_average, critical_required_average, attendance_attention_threshold, attendance_retention_threshold, source_reference")
    .lte("school_year", schoolYear)
    .order("school_year", { ascending: false })
    .limit(1)
    .maybeSingle();
  assertNoError(error);
  if (!data) return COUNCIL_CRITERIA;
  return {
    ...COUNCIL_CRITERIA,
    policyVersion: data.version,
    annualRequiredPoints: Number(data.annual_required_points),
    termExpectedPoints: Number(data.term_expected_points),
    partialProgressionLimit: data.partial_progression_limit,
    grade12AttentionCount: data.grade_1_2_attention_count,
    grade3AttentionCount: data.grade_3_attention_count,
    pressureRequiredAverage: Number(data.pressure_required_average),
    criticalRequiredAverage: Number(data.critical_required_average),
    attendanceAttentionThreshold: Number(data.attendance_attention_threshold),
    attendanceRetentionThreshold: Number(data.attendance_retention_threshold),
    lowAttendanceThreshold: Number(data.attendance_attention_threshold),
    sourceReference: data.source_reference,
  };
}

export async function createCouncil(input: { schoolYear: number; term: number; meetingDate: string; councilKind?: unknown }, actorId: string) {
  const schoolYear = Number(input.schoolYear);
  const councilKind = input.councilKind === undefined || input.councilKind === null ? "bimester" : input.councilKind;
  if (councilKind !== "bimester" && councilKind !== "final") throw new CouncilDomainError("Tipo de conselho inválido.");
  // O conselho final usa o termo 4 para considerar as notas dos quatro bimestres.
  const term = councilKind === "final" ? 4 : Number(input.term);
  if (!Number.isInteger(schoolYear) || schoolYear < 2020 || schoolYear > 2100) throw new CouncilDomainError("Ano letivo inválido.");
  if (![1, 2, 3, 4].includes(term)) throw new CouncilDomainError("Bimestre inválido.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.meetingDate)) throw new CouncilDomainError("Data do conselho inválida.");
  const criteria = await getAnnualCouncilCriteria(schoolYear);
  const { data, error } = await supabaseAdmin
    .from("class_councils")
    .insert({
      school_year: schoolYear,
      term,
      council_kind: councilKind,
      offering: "regular",
      meeting_date: input.meetingDate,
      created_by: actorId,
      updated_by: actorId,
      criteria: councilCriteriaToJson(criteria),
    })
    .select("id, school_year, term, council_kind, offering, meeting_date, status")
    .single();
  if (error?.code === "23505") {
    throw new CouncilDomainError(
      councilKind === "final" ? "Já existe um conselho final ativo para este ano." : "Já existe um conselho ativo para este ano e bimestre.",
      409,
      "council_exists",
    );
  }
  assertNoError(error);
  return data;
}

export async function updateCouncilSettings(
  councilId: string,
  input: { considerFormativeItineraries?: unknown; flowTargetRate?: unknown },
  actorId: string,
) {
  const { data: council, error: councilError } = await supabaseAdmin
    .from("class_councils")
    .select("id, status, consider_formative_itineraries, flow_target_rate")
    .eq("id", councilId)
    .is("archived_at", null)
    .maybeSingle();
  assertNoError(councilError);
  if (!council) throw new CouncilDomainError("Conselho não encontrado.", 404, "not_found");
  if (council.status === "completed") {
    throw new CouncilDomainError("Reabra o conselho para alterar as configurações do encerramento.", 409, "council_read_only");
  }

  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new CouncilDomainError("Dados de configuração inválidos.");
  }

  const updates: Database["public"]["Tables"]["class_councils"]["Update"] = { updated_by: actorId };
  if ("considerFormativeItineraries" in input) {
    if (typeof input.considerFormativeItineraries !== "boolean") {
      throw new CouncilDomainError("Configuração de itinerários formativos inválida.");
    }
    updates.consider_formative_itineraries = input.considerFormativeItineraries;
  }
  if ("flowTargetRate" in input) {
    if (input.flowTargetRate === null || input.flowTargetRate === "") {
      updates.flow_target_rate = null;
    } else {
      const parsed = Number(input.flowTargetRate);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
        throw new CouncilDomainError("A meta de fluxo deve ser um percentual entre 0 e 100.");
      }
      updates.flow_target_rate = Math.round(parsed * 100) / 100;
    }
  }

  const { data, error } = await supabaseAdmin
    .from("class_councils")
    .update(updates)
    .eq("id", councilId)
    .select("id, consider_formative_itineraries, flow_target_rate")
    .single();
  assertNoError(error);
  if (!data) throw new CouncilDomainError("Conselho não encontrado.", 404, "not_found");
  return {
    id: data.id,
    consider_formative_itineraries: data.consider_formative_itineraries,
    flow_target_rate: data.flow_target_rate === null ? null : Number(data.flow_target_rate),
  };
}

export async function listCouncilClassOptions(councilId: string): Promise<CouncilClassOption[]> {
  const { data: council, error: councilError } = await supabaseAdmin
    .from("class_councils")
    .select("current_import_id")
    .eq("id", councilId)
    .is("archived_at", null)
    .maybeSingle();
  assertNoError(councilError);
  if (!council) throw new CouncilDomainError("Conselho não encontrado.", 404, "not_found");
  if (!council.current_import_id) return [];
  return listImportClassOptions(councilId, council.current_import_id);
}

async function listImportClassOptions(councilId: string, importId: string): Promise<CouncilClassOption[]> {
  // Match the overview: a class is available if any enrollment has a snapshot in the current import.
  const { data, error } = await supabaseAdmin
    .from("class_council_classes")
    .select("id, official_code, display_name, class_council_enrollments!inner(id, class_council_student_snapshots!inner())")
    .eq("council_id", councilId)
    .eq("class_council_enrollments.class_council_student_snapshots.import_id", importId)
    .limit(1, { referencedTable: "class_council_enrollments" })
    .order("display_name");
  assertNoError(error);
  return (data ?? []).map(({ id, official_code, display_name }) => ({ id, official_code, display_name }));
}

async function loadOverviewAcademics(councilId: string, classIds: string[], importId: string, term: number, includeReportData: boolean) {
  if (!includeReportData) {
    const input = await readCouncilAcademicInputs(councilId, importId);
    if (input) return {
      activeEnrollments: input.enrollments,
      snapshotRows: input.snapshotRows,
      resultRows: input.resultRows,
      subjects: input.subjects,
      adjustmentRows: input.adjustments,
      behaviorRows: [],
    };
  }
  return loadLegacyOverviewAcademics(classIds, importId, term, includeReportData);
}

async function loadLegacyOverviewAcademics(classIds: string[], importId: string, term: number, includeReportData: boolean) {
  const [enrollments, snapshotRows, resultRows, subjectResponse] = await Promise.all([
    listCouncilEnrollments(classIds),
    listImportSnapshots(importId),
    listImportResults(importId, undefined, term),
    supabaseAdmin.from("class_council_subjects").select("id, council_class_id, display_name, teacher_name").in("council_class_id", classIds),
  ]);
  assertNoError(subjectResponse.error);
  const activeEnrollments = filterActiveEnrollments(enrollments, snapshotRows);
  const activeIds = activeEnrollments.map(({ id }) => id);
  const [behaviorRows, adjustmentRows] = await Promise.all([
    includeReportData ? listCouncilBehaviors(activeIds) : [],
    term === 4 ? listCouncilGradeAdjustments(activeIds) : [],
  ]);
  return { activeEnrollments, snapshotRows, resultRows, subjects: subjectResponse.data ?? [], adjustmentRows, behaviorRows };
}

export async function getCouncilOverview(councilId: string, { includeReportData = true } = {}) {
  const [{ data: councilRow, error: councilError }, { data: classes, error: classesError }, { data: imports, error: importsError }] = await Promise.all([
    supabaseAdmin
      .from("class_councils")
      .select("id, school_year, term, council_kind, closing_inheritance_completed_at, offering, meeting_date, status, criteria, current_import_id, consider_formative_itineraries, flow_target_rate")
      .eq("id", councilId)
      .is("archived_at", null)
      .maybeSingle(),
    supabaseAdmin
      .from("class_council_classes")
      .select("id, official_code, display_name, grade_label, grade_level, shift, status, completed_at, class_strengths, general_difficulties, behavior_and_coexistence, learning_aspects, collective_strategies, final_summary, next_year_observations")
      .eq("council_id", councilId)
      .order("display_name"),
    supabaseAdmin
      .from("class_council_imports")
      .select("id, version, status, original_file_name, file_size_bytes, created_at, confirmed_at")
      .eq("council_id", councilId)
      .order("version", { ascending: false }),
  ]);
  assertNoError(councilError);
  if (!councilRow) throw new CouncilDomainError("Conselho não encontrado.", 404, "not_found");
  if (isClosingCouncil(councilRow) && councilRow.current_import_id && !councilRow.closing_inheritance_completed_at) {
    const { error: inheritanceError } = await supabaseAdmin.rpc("copy_fourth_term_decisions_to_closing_council", { p_council_id: councilId });
    if (inheritanceError) console.error("Falha ao copiar decisões do 4º bimestre para o conselho final:", inheritanceError.message);
    await applyAssignmentsAfterPerformanceImport(councilId);
    const { data: refreshed } = await supabaseAdmin
      .from("class_councils")
      .select("consider_formative_itineraries, flow_target_rate, closing_inheritance_completed_at")
      .eq("id", councilId)
      .maybeSingle();
    if (refreshed) Object.assign(councilRow, refreshed);
    const { data: refreshedClasses } = await supabaseAdmin
      .from("class_council_classes")
      .select("id, official_code, display_name, grade_label, grade_level, shift, status, completed_at, class_strengths, general_difficulties, behavior_and_coexistence, learning_aspects, collective_strategies, final_summary, next_year_observations")
      .eq("council_id", councilId)
      .order("display_name");
    if (refreshedClasses && classes) {
      classes.splice(0, classes.length, ...refreshedClasses);
    }
  }
  assertNoError(classesError);
  assertNoError(importsError);
  const council = {
    ...councilRow,
    flow_target_rate: councilRow.flow_target_rate === null ? null : Number(councilRow.flow_target_rate),
  };

  const classIds = (classes ?? []).map((item) => item.id);
  if (!council.current_import_id || !classIds.length) {
    return {
      council,
      classes: [],
      imports: imports ?? [],
      metrics: { students: 0, monitoring: 0, atRisk: 0, retentionRisk: 0, completionRisk: 0, lowAttendance: 0, infrequent: 0, dropout: 0, worsened: 0, pendingInterventions: 0 },
      finalSummary: council.term === 4 ? summarizeFinalCouncil([], council.flow_target_rate) : null,
      closingSummary: isClosingCouncil(council) ? summarizeClosingCouncil([]) : null,
      gradeAdjustmentItems: [],
      subjectRanking: [],
      studentDetails: [],
      interventionDetails: [],
    };
  }

  const closingCouncil = isClosingCouncil(council);
  const [{ activeEnrollments, snapshotRows, resultRows, subjects: subjectRows, behaviorRows, adjustmentRows }, interventionResponse, participantResponse, occurrenceSummaries, discussedByEnrollment] = await Promise.all([
    loadOverviewAcademics(councilId, classIds, council.current_import_id, council.term, includeReportData),
    supabaseAdmin.from("class_council_interventions").select("id, status, description, responsible_name, due_date, origin_class_id, origin_enrollment_id, target_type").eq("origin_council_id", councilId).in("status", ["pending", "in_progress"]),
    includeReportData ? supabaseAdmin.from("class_council_participants").select("council_class_id, name, role_or_subject, position").in("council_class_id", classIds).order("position") : { data: [], error: null },
    listStudentOccurrenceSummaries(undefined, council.school_year),
    closingCouncil ? listEnrollmentDiscussedByClass(classIds) : Promise.resolve(new Map<string, boolean>()),
  ]);
  for (const response of [interventionResponse, participantResponse]) assertNoError(response.error);

  const snapshots = new Map(snapshotRows.map((item) => [item.enrollment_id, {
    ...item,
    attendance_rate: item.attendance_rate === null ? null : Number(item.attendance_rate),
  }]));
  const { approveByEnrollment: adjustmentsByEnrollment, allowFinalByEnrollment, failedByEnrollment, inheritedByEnrollment } = groupGradeAdjustments(adjustmentRows);
  const classClosingEvaluations = new Map<string, ClosingStudentEvaluation[]>();
  const allClosingEvaluations: ClosingStudentEvaluation[] = [];
  const behaviorsByEnrollment = new Map<string, typeof behaviorRows>();
  for (const behavior of behaviorRows) {
    const current = behaviorsByEnrollment.get(behavior.enrollment_id) ?? [];
    current.push(behavior);
    behaviorsByEnrollment.set(behavior.enrollment_id, current);
  }
  const activitiesByEnrollment = new Map(includeReportData ? activeEnrollments.map((enrollment) => [enrollment.id, enrollment.activities_status]) : []);
  const attendanceSituationByEnrollment = new Map(includeReportData ? activeEnrollments.map((enrollment) => [enrollment.id, enrollment.students.current_situation as AttendanceSituation]) : []);
  const criteria = resolveCouncilCriteria(council.criteria);
  const resultsByEnrollment = new Map<string, Array<{ term: number; grade: number | null; gradeMarker: string | null; subject_id: string }>>();
  for (const result of resultRows) {
    const results = resultsByEnrollment.get(result.enrollment_id) ?? [];
    results.push({ term: result.term, grade: result.grade === null ? null : Number(result.grade), gradeMarker: result.grade_marker, subject_id: result.subject_id });
    resultsByEnrollment.set(result.enrollment_id, results);
  }
  const classMetrics = new Map<string, { studentCount: number; monitoringCount: number; atRiskCount: number }>();
  const classFinalEvaluations = new Map<string, FinalStudentEvaluation[]>();
  let monitoring = 0;
  let atRisk = 0;
  let retentionRisk = 0;
  let completionRisk = 0;
  let lowAttendance = 0;
  let infrequent = 0;
  let dropout = 0;
  let worsened = 0;
  const classById = new Map((classes ?? []).map((item) => [item.id, item]));
  const classNames = new Map((classes ?? []).map((item) => [item.id, item.display_name]));
  const classGradeLevels = new Map((classes ?? []).map((item) => [item.id, item.grade_level as 1 | 2 | 3 | null]));
  const subjects = new Map(subjectRows.map((subject) => [subject.id, subject]));
  const gradeAdjustmentItems: Array<{
    classId: string;
    className: string;
    officialCode: string;
    subjectId: string;
    subjectName: string;
    teacherName: string | null;
    enrollmentId: string;
    studentName: string;
    enrollmentNumber: string;
    adjustmentSource: "manual" | "itinerary" | "allow_final_exam";
    accumulatedPoints: number;
    annualAverage: number | null;
    termGrades: Partial<Record<1 | 2 | 3 | 4, number | null>>;
    missingPoints: number;
  }> = [];
  const allFinalEvaluations: FinalStudentEvaluation[] = [];
  const studentDetails: Array<{
    studentId: string;
    enrollmentId: string;
    name: string;
    enrollmentNumber: string;
    classId: string;
    className: string;
    gradeLevel: 1 | 2 | 3 | null;
    attendanceRate: number | null;
    attendanceSituation: AttendanceSituation;
    nextYearNotes: string | null;
    finalEvaluation: FinalStudentEvaluation | null;
    closingEvaluation: ClosingStudentEvaluation | null;
    alerts: ReturnType<typeof calculateStudentAlerts>;
    occurrences: StudentOccurrenceSummary;
  }> = [];
  for (const enrollment of activeEnrollments) {
    const snapshot = snapshots.get(enrollment.id);
    const attendanceRate = snapshot?.attendance_rate === null || snapshot?.attendance_rate === undefined ? null : Number(snapshot.attendance_rate);
    const name = snapshot?.imported_name ?? enrollment.students.canonical_name;
    const gradeLevel = classGradeLevels.get(enrollment.council_class_id) ?? null;
    const alertResults = (resultsByEnrollment.get(enrollment.id) ?? []).map((result) => ({ ...result, subjectId: result.subject_id, subjectName: subjects.get(result.subject_id)?.display_name ?? "Disciplina" }));
    const alerts = calculateStudentAlerts({ name, attendanceRate, gradeLevel, results: alertResults }, council.term, criteria);
    const finalEvaluation = council.term === 4
      ? evaluateFinalStudent({
          gradeLevel,
          attendanceRate,
          enrollmentStatus: snapshot?.enrollment_status ?? null,
          attendanceSituation: enrollment.students.current_situation as AttendanceSituation,
          finalResultOverride: enrollment.final_result_override as FinalResultOverride | null,
          manualAdjustmentSubjectIds: adjustmentsByEnrollment.get(enrollment.id) ?? [],
          manualAllowFinalExamSubjectIds: allowFinalByEnrollment.get(enrollment.id) ?? [],
          results: alertResults,
        }, {
          considerFormativeItineraries: council.consider_formative_itineraries,
          criteria,
        })
      : null;
    if (finalEvaluation) {
      allFinalEvaluations.push(finalEvaluation);
      const classEvals = classFinalEvaluations.get(enrollment.council_class_id) ?? [];
      classEvals.push(finalEvaluation);
      classFinalEvaluations.set(enrollment.council_class_id, classEvals);
      if (includeReportData && finalEvaluation.status !== "transferred" && finalEvaluation.status !== "dropout") {
        const councilClass = classById.get(enrollment.council_class_id);
        const termGradesBySubject = new Map<string, Partial<Record<1 | 2 | 3 | 4, number | null>>>();
        for (const result of alertResults) {
          if (result.term < 1 || result.term > 4) continue;
          const map = termGradesBySubject.get(result.subjectId) ?? {};
          map[result.term as 1 | 2 | 3 | 4] = result.grade;
          termGradesBySubject.set(result.subjectId, map);
        }
        for (const subjectEval of finalEvaluation.adjustmentSubjects) {
          if (!subjectEval.adjustmentSource) continue;
          const subjectMeta = subjects.get(subjectEval.subjectId);
          gradeAdjustmentItems.push({
            classId: enrollment.council_class_id,
            className: councilClass?.display_name ?? "Turma",
            officialCode: councilClass?.official_code ?? "",
            subjectId: subjectEval.subjectId,
            subjectName: subjectEval.subjectName,
            teacherName: subjectMeta?.teacher_name ?? null,
            enrollmentId: enrollment.id,
            studentName: name,
            enrollmentNumber: enrollment.students.enrollment_number,
            adjustmentSource: subjectEval.adjustmentSource,
            accumulatedPoints: subjectEval.accumulatedPoints,
            annualAverage: subjectEval.annualAverage,
            termGrades: termGradesBySubject.get(subjectEval.subjectId) ?? {},
            missingPoints: subjectEval.missingPoints,
          });
        }
        for (const subjectEval of finalEvaluation.allowedFinalExamSubjects) {
          const subjectMeta = subjects.get(subjectEval.subjectId);
          gradeAdjustmentItems.push({
            classId: enrollment.council_class_id,
            className: councilClass?.display_name ?? "Turma",
            officialCode: councilClass?.official_code ?? "",
            subjectId: subjectEval.subjectId,
            subjectName: subjectEval.subjectName,
            teacherName: subjectMeta?.teacher_name ?? null,
            enrollmentId: enrollment.id,
            studentName: name,
            enrollmentNumber: enrollment.students.enrollment_number,
            adjustmentSource: "allow_final_exam",
            accumulatedPoints: subjectEval.accumulatedPoints,
            annualAverage: subjectEval.annualAverage,
            termGrades: termGradesBySubject.get(subjectEval.subjectId) ?? {},
            missingPoints: subjectEval.missingPointsForFinal,
          });
        }
      }
    }
    const closingEvaluation = closingCouncil
      ? evaluateClosingStudent({
          gradeLevel,
          attendanceRate,
          enrollmentStatus: snapshot?.enrollment_status ?? null,
          attendanceSituation: enrollment.students.current_situation as AttendanceSituation,
          finalResultOverride: enrollment.final_result_override as FinalResultOverride | null,
          manualAdjustmentSubjectIds: adjustmentsByEnrollment.get(enrollment.id) ?? [],
          manualAllowFinalExamSubjectIds: allowFinalByEnrollment.get(enrollment.id) ?? [],
          failedSubjectIds: failedByEnrollment.get(enrollment.id) ?? [],
          inheritedAdjustmentSubjectIds: inheritedByEnrollment.get(enrollment.id) ?? [],
          discussed: discussedByEnrollment.get(enrollment.id) ?? false,
          results: alertResults,
        }, {
          considerFormativeItineraries: council.consider_formative_itineraries,
          criteria,
        })
      : null;
    if (closingEvaluation) {
      allClosingEvaluations.push(closingEvaluation);
      const list = classClosingEvaluations.get(enrollment.council_class_id) ?? [];
      list.push(closingEvaluation);
      classClosingEvaluations.set(enrollment.council_class_id, list);
    }
    const metric = classMetrics.get(enrollment.council_class_id) ?? { studentCount: 0, monitoringCount: 0, atRiskCount: 0 };
    metric.studentCount += 1;
    if (alerts.academicStatus === "monitoring") metric.monitoringCount += 1;
    if (alerts.atRisk) metric.atRiskCount += 1;
    classMetrics.set(enrollment.council_class_id, metric);
    monitoring += Number(alerts.academicStatus === "monitoring");
    atRisk += Number(alerts.atRisk);
    retentionRisk += Number(alerts.academicStatus === "retention_risk");
    completionRisk += Number(alerts.academicStatus === "completion_risk");
    lowAttendance += Number(alerts.lowAttendance);
    infrequent += Number(enrollment.students.current_situation === "infrequent");
    dropout += Number(enrollment.students.current_situation === "dropout");
    worsened += Number(alerts.evolution === "worsened");
    studentDetails.push({
      studentId: enrollment.student_id,
      enrollmentId: enrollment.id,
      name,
      enrollmentNumber: enrollment.students.enrollment_number,
      classId: enrollment.council_class_id,
      className: classNames.get(enrollment.council_class_id) ?? "Turma",
      gradeLevel,
      attendanceRate,
      attendanceSituation: enrollment.students.current_situation as AttendanceSituation,
      nextYearNotes: enrollment.next_year_notes,
      finalEvaluation,
      closingEvaluation,
      alerts,
      occurrences: occurrenceSummaries.get(enrollment.student_id) ?? { count: 0, latest: null },
    });
  }
  const participantsByClass = new Map<string, Array<{ name: string; role_or_subject: string | null }>>();
  for (const participant of participantResponse.data ?? []) {
    const list = participantsByClass.get(participant.council_class_id) ?? [];
    list.push({ name: participant.name, role_or_subject: participant.role_or_subject });
    participantsByClass.set(participant.council_class_id, list);
  }
  const subjectCounts = new Map<string, { name: string; low: number; numeric: number }>();
  if (council.term === 4) {
    for (const evaluation of allFinalEvaluations) {
      if (evaluation.status === "transferred" || evaluation.status === "dropout") continue;
      for (const subjectEval of evaluation.subjects) {
        if (subjectEval.rawStatus === "not_assessed" || subjectEval.rawStatus === "no_result") continue;
        const count = subjectCounts.get(subjectEval.subjectName) ?? { name: subjectEval.subjectName, low: 0, numeric: 0 };
        count.numeric += 1;
        if (subjectEval.countsAsPending && (subjectEval.rawStatus === "final_exam" || subjectEval.rawStatus === "failed")) {
          count.low += 1;
        }
        subjectCounts.set(subjectEval.subjectName, count);
      }
    }
  } else {
    for (const result of resultRows) {
      if (result.term !== council.term || result.grade === null) continue;
      const subject = subjects.get(result.subject_id);
      if (!subject) continue;
      const key = subject.display_name;
      const count = subjectCounts.get(key) ?? { name: subject.display_name, low: 0, numeric: 0 };
      count.numeric += 1;
      if (Number(result.grade) < criteria.lowGradeThreshold) count.low += 1;
      subjectCounts.set(key, count);
    }
  }
  const studentNamesByEnrollment = new Map(studentDetails.map((student) => [student.enrollmentId, student.name]));
  const studentProblemsByEnrollment = new Map((includeReportData ? studentDetails : []).map((student) => {
    const problems = new Set<string>();
    for (const reason of student.alerts.reasons) problems.add(reason);
    const activitiesStatus = activitiesByEnrollment.get(student.enrollmentId);
    const attendanceSituation = attendanceSituationByEnrollment.get(student.enrollmentId);
    if (attendanceSituation === "infrequent") problems.add("Infrequente conforme registro do conselho");
    if (attendanceSituation === "dropout") problems.add("Desistente conforme registro do conselho");
    if (activitiesStatus === "does_not_do") problems.add("Não realiza atividades");
    if (activitiesStatus === "irregular") problems.add("Realização irregular de atividades");
    for (const behavior of behaviorsByEnrollment.get(student.enrollmentId) ?? []) {
      if (behavior.category === "activities_not_completed" && (activitiesStatus === "does_not_do" || activitiesStatus === "irregular")) continue;
      const label = behavior.category === "other" && behavior.description?.trim()
        ? behavior.description.trim()
        : BEHAVIOR_LABELS[behavior.category as BehaviorCategory] ?? behavior.category;
      problems.add(label);
    }
    if (student.alerts.evolution === "worsened" && student.alerts.previousLowGradeCount !== null) {
      problems.add(`Piora: de ${student.alerts.previousLowGradeCount} para ${student.alerts.currentLowGradeCount} disciplinas fora do ritmo`);
    }
    return [student.enrollmentId, [...problems]] as const;
  }));
  const finalSummary: FinalCouncilSummary | null = council.term === 4
    ? summarizeFinalCouncil(allFinalEvaluations, council.flow_target_rate)
    : null;
  gradeAdjustmentItems.sort((a, b) =>
    a.className.localeCompare(b.className, "pt-BR")
    || a.subjectName.localeCompare(b.subjectName, "pt-BR")
    || a.studentName.localeCompare(b.studentName, "pt-BR"));
  return {
    council,
    classes: (classes ?? []).filter((item) => classMetrics.has(item.id)).map((item) => ({
      ...item,
      ...classMetrics.get(item.id)!,
      finalSummary: council.term === 4 ? summarizeFinalCouncil(classFinalEvaluations.get(item.id) ?? [], council.flow_target_rate) : null,
      closingSummary: closingCouncil ? summarizeClosingCouncil(classClosingEvaluations.get(item.id) ?? []) : null,
      participants: participantsByClass.get(item.id) ?? [],
    })),
    imports: imports ?? [],
    metrics: {
      students: activeEnrollments.length,
      monitoring,
      atRisk,
      retentionRisk,
      completionRisk,
      lowAttendance,
      infrequent,
      dropout,
      worsened,
      pendingInterventions: interventionResponse.data?.length ?? 0,
    },
    finalSummary,
    closingSummary: (closingCouncil ? summarizeClosingCouncil(allClosingEvaluations) : null) as ClosingCouncilSummary | null,
    gradeAdjustmentItems,
    subjectTeachers: Object.fromEntries(subjectRows.map((subject) => [subject.id, subject.teacher_name])),
    studentDetails: studentDetails.sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    interventionDetails: (interventionResponse.data ?? []).map((intervention) => ({
      ...intervention,
      className: intervention.origin_class_id ? classNames.get(intervention.origin_class_id) ?? "Turma" : "Turma",
      studentName: intervention.origin_enrollment_id ? studentNamesByEnrollment.get(intervention.origin_enrollment_id) ?? null : null,
      studentProblems: intervention.origin_enrollment_id ? studentProblemsByEnrollment.get(intervention.origin_enrollment_id) ?? [] : [],
    })),
    subjectRanking: [...subjectCounts.values()].map((item) => ({ ...item, percentage: item.numeric ? Math.round((item.low / item.numeric) * 1000) / 10 : 0 })).sort((a, b) => b.low - a.low).slice(0, 12),
  };
}

export async function getCouncilPage(councilId: string) {
  const { council, classes, imports, metrics, finalSummary, closingSummary, studentDetails, interventionDetails, subjectRanking } =
    await getCouncilOverview(councilId, { includeReportData: false });
  return {
    council,
    classes: classes.map(({ id, official_code, display_name, grade_level, status, studentCount, atRiskCount, finalSummary, closingSummary: classClosingSummary }) => ({
      id, official_code, display_name, grade_level, status, studentCount, atRiskCount, finalSummary, closingSummary: classClosingSummary,
    })),
    imports,
    metrics,
    finalSummary,
    closingSummary,
    subjectRanking,
    studentDetails: studentDetails.map(({ studentId, enrollmentId, name, enrollmentNumber, classId, className, attendanceRate, attendanceSituation, alerts, finalEvaluation, closingEvaluation, occurrences, nextYearNotes }) => ({
      studentId, enrollmentId, name, enrollmentNumber, classId, className, attendanceRate, attendanceSituation, occurrences, nextYearNotes,
      closingEvaluation: closingEvaluation && {
        status: closingEvaluation.status,
        gradeLevel: closingEvaluation.gradeLevel,
        isManualOverride: closingEvaluation.isManualOverride,
        reasonLabel: closingEvaluation.reasonLabel,
        needsDeliberation: closingEvaluation.needsDeliberation,
        failedSubjects: closingEvaluation.failedSubjects.map(({ subjectId, subjectName }) => ({ subjectId, subjectName })),
        pendingExamSubjects: closingEvaluation.pendingExamSubjects.map(({ subjectId, subjectName }) => ({ subjectId, subjectName })),
        approvedByDecisionSubjects: closingEvaluation.approvedByDecisionSubjects.map(({ subjectId, subjectName, inherited }) => ({ subjectId, subjectName, inherited })),
      },
      alerts: {
        academicStatus: alerts.academicStatus,
        academicAlert: alerts.academicAlert,
        atRisk: alerts.atRisk,
        lowAttendance: alerts.lowAttendance,
        evolution: alerts.evolution,
        currentLowGradeCount: alerts.currentLowGradeCount,
        previousLowGradeCount: alerts.previousLowGradeCount,
        reasons: council.term === 4 ? [] : alerts.reasons,
        subjectDetails: council.term === 4 ? [] : alerts.subjectDetails
          .filter(({ offPace, missingGradeCount }) => offPace || missingGradeCount > 0)
          .map(({ subjectName, offPace, missingGradeCount }) => ({ subjectName, offPace, missingGradeCount })),
      },
      finalEvaluation: finalEvaluation && {
        status: finalEvaluation.status,
        gradeLevel: finalEvaluation.gradeLevel,
        certainty: finalEvaluation.certainty,
        hasHardFinal: finalEvaluation.hasHardFinal,
        isManualOverride: finalEvaluation.isManualOverride,
        reasonLabel: finalEvaluation.reasonLabel,
        approvedWithAdjustment: finalEvaluation.approvedWithAdjustment,
        countsAsFailed: finalEvaluation.countsAsFailed,
        needsDeliberation: finalEvaluation.needsDeliberation,
        adjustmentSubjects: finalEvaluation.adjustmentSubjects.map(({ subjectId }) => ({ subjectId })),
        pendingSubjects: finalEvaluation.pendingSubjects.map(({ subjectName }) => ({ subjectName })),
        noResultSubjects: finalEvaluation.noResultSubjects.map(({ subjectName }) => ({ subjectName })),
        finalExamSubjects: finalEvaluation.finalExamSubjects.map(({ subjectId, subjectName, requiredFinalExamGrade }) => ({ subjectId, subjectName, requiredFinalExamGrade })),
      },
    })),
    interventionDetails: interventionDetails.map(({ id, status, description, responsible_name, due_date, className, studentName }) => ({
      id, status, description, responsible_name, due_date, className, studentName,
    })),
  };
}

export type CouncilPageData = Awaited<ReturnType<typeof getCouncilPage>>;

export async function archiveCouncil(councilId: string, actorId: string) {
  const archivedAt = new Date().toISOString();
  const { data, error } = await supabaseAdmin
    .from("class_councils")
    .update({ status: "archived", archived_at: archivedAt, updated_by: actorId })
    .eq("id", councilId)
    .is("archived_at", null)
    .select("id, status, archived_at")
    .maybeSingle();
  assertNoError(error);
  if (!data) throw new CouncilDomainError("Conselho não encontrado ou já excluído.", 404, "not_found");

  const { error: auditError } = await supabaseAdmin.from("class_council_audit_log").insert({
    council_id: councilId,
    actor_id: actorId,
    event_type: "council_archived",
    entity_type: "council",
    entity_id: councilId,
  });
  assertNoError(auditError);
  return data;
}

type ClassFlowCounts = { eligible: number; flowApproved: number; noResult: number };

function computeClassFlowCounts({
  classes,
  activeEnrollments,
  snapshots,
  subjects,
  resultRows,
  adjustmentRows,
  considerFormativeItineraries,
  criteria,
  closingCouncil = false,
}: {
  classes: Array<{ id: string; grade_level: number | null }>;
  activeEnrollments: CouncilEnrollmentRow[];
  snapshots: CouncilSnapshotRow[];
  subjects: Array<{ id: string; display_name: string }>;
  resultRows: AcademicResult[];
  adjustmentRows: Array<{ enrollment_id: string; subject_id: string; adjustment_type: string; inherited_from_fourth_term?: boolean | null }>;
  considerFormativeItineraries: boolean;
  criteria: CouncilCriteria;
  closingCouncil?: boolean;
}) {
  const gradeLevelByClassId = new Map(classes.map((item) => [item.id, item.grade_level as 1 | 2 | 3 | null]));
  const enrollmentIdSet = new Set(activeEnrollments.map((item) => item.id));
  const snapshotByEnrollment = new Map(snapshots.map((item) => [item.enrollment_id, item]));
  const subjectNameById = new Map(subjects.map((item) => [item.id, item.display_name]));
  const resultsByEnrollment = new Map<string, AcademicResult[]>();
  for (const row of resultRows) {
    if (!enrollmentIdSet.has(row.enrollment_id)) continue;
    const list = resultsByEnrollment.get(row.enrollment_id) ?? [];
    list.push(row);
    resultsByEnrollment.set(row.enrollment_id, list);
  }
  const { approveByEnrollment, allowFinalByEnrollment, failedByEnrollment, inheritedByEnrollment } = groupGradeAdjustments(adjustmentRows);

  const totals = new Map<string, ClassFlowCounts>();
  for (const enrollment of activeEnrollments) {
    const snapshot = snapshotByEnrollment.get(enrollment.id);
    const input = {
      gradeLevel: gradeLevelByClassId.get(enrollment.council_class_id) ?? null,
      attendanceRate: snapshot?.attendance_rate === null || snapshot?.attendance_rate === undefined ? null : Number(snapshot.attendance_rate),
      enrollmentStatus: snapshot?.enrollment_status ?? null,
      attendanceSituation: enrollment.students.current_situation as AttendanceSituation,
      finalResultOverride: enrollment.final_result_override as FinalResultOverride | null,
      manualAdjustmentSubjectIds: approveByEnrollment.get(enrollment.id) ?? [],
      manualAllowFinalExamSubjectIds: allowFinalByEnrollment.get(enrollment.id) ?? [],
      failedSubjectIds: failedByEnrollment.get(enrollment.id) ?? [],
      inheritedAdjustmentSubjectIds: inheritedByEnrollment.get(enrollment.id) ?? [],
      results: (resultsByEnrollment.get(enrollment.id) ?? []).map((item) => ({
        subjectId: item.subject_id,
        subjectName: subjectNameById.get(item.subject_id) ?? "Disciplina",
        term: item.term,
        grade: item.grade === null ? null : Number(item.grade),
        gradeMarker: item.grade_marker,
      })),
    };
    const options = { considerFormativeItineraries, criteria };
    const closingEvaluation = closingCouncil ? evaluateClosingStudent(input, options) : null;
    const evaluation = closingEvaluation
      ? {
          countsInFlowDenominator: closingEvaluation.countsInFlowDenominator,
          countsAsFlowApproved: closingEvaluation.countsAsFlowApproved,
          status: closingEvaluation.status === "pending_decision" || closingEvaluation.status === "conditional_approval" ? "no_result" : closingEvaluation.status,
        }
      : evaluateFinalStudent(input, options);
    const classId = enrollment.council_class_id;
    const count = totals.get(classId) ?? { eligible: 0, flowApproved: 0, noResult: 0 };
    count.eligible += Number(evaluation.countsInFlowDenominator);
    count.flowApproved += Number(evaluation.countsAsFlowApproved);
    count.noResult += Number(evaluation.status === "no_result");
    totals.set(classId, count);
  }
  return Object.fromEntries(totals);
}

async function readCouncilFlowCounts(councilId: string, importId: string) {
  const input = await readCouncilAcademicInputs(councilId, importId);
  const { data: kindRow, error: kindError } = await supabaseAdmin.from("class_councils").select("council_kind").eq("id", councilId).maybeSingle();
  assertNoError(kindError);
  const closingCouncil = isClosingCouncil(kindRow ?? {});

  if (input) return computeClassFlowCounts({
    classes: input.classes, activeEnrollments: input.enrollments, snapshots: input.snapshotRows,
    subjects: input.subjects, resultRows: input.resultRows, adjustmentRows: input.adjustments,
    considerFormativeItineraries: input.council.consider_formative_itineraries,
    criteria: resolveCouncilCriteria(input.council.criteria),
    closingCouncil,
  });

  const [council, classes] = await Promise.all([
    supabaseAdmin.from("class_councils").select("criteria, consider_formative_itineraries").eq("id", councilId).is("archived_at", null).maybeSingle(),
    supabaseAdmin.from("class_council_classes").select("id, grade_level").eq("council_id", councilId),
  ]);
  assertNoError(council.error);
  assertNoError(classes.error);
  if (!council.data) throw new CouncilDomainError("Conselho não encontrado.", 404, "not_found");
  const classRows = classes.data ?? [];
  if (!classRows.length) return {};
  const inputLegacy = await loadLegacyOverviewAcademics(classRows.map(({ id }) => id), importId, 4, false);
  return computeClassFlowCounts({
    ...inputLegacy, classes: classRows, snapshots: inputLegacy.snapshotRows,
    considerFormativeItineraries: council.data.consider_formative_itineraries,
    criteria: resolveCouncilCriteria(council.data.criteria),
    closingCouncil,
  });
}

const readCachedCouncilFlowCounts = unstable_cache(
  (councilId: string, importId: string, _revision: string) => readCouncilFlowCounts(councilId, importId),
  ["class-council-final-flow-counts"],
  { revalidate: 300 },
);

async function getOtherClassesFlowBaseline(councilId: string, importId: string, ownClassId: string) {
  const { data, error } = await supabaseAdmin.rpc("read_dashboard_overview_context");
  type FlowRevisionContext = { periods: Array<{ councilId: string; importId: string }>; revision: string | null };
  if (!isMissingRpc(error)) assertNoError(error);
  const context = data as unknown as FlowRevisionContext | null;
  const revision = context?.periods.some((period) => period.councilId === councilId && period.importId === importId) ? context.revision : null;
  const totals = revision ? await readCachedCouncilFlowCounts(councilId, importId, revision) : await readCouncilFlowCounts(councilId, importId);
  const baseline = { otherEligible: 0, otherFlowApproved: 0, otherNoResult: 0 };
  for (const [classId, count] of Object.entries(totals)) {
    if (classId === ownClassId) continue;
    baseline.otherEligible += count.eligible;
    baseline.otherFlowApproved += count.flowApproved;
    baseline.otherNoResult += count.noResult;
  }
  return baseline;
}

export async function getClassWorkspace(councilId: string, classId: string) {
  const [councilResponse, classResponse, enrollmentResponse, classNavigationResponse] = await Promise.all([
    supabaseAdmin.from("class_councils").select("id, term, council_kind, closing_inheritance_completed_at, status, current_import_id, school_year, meeting_date, offering, criteria, consider_formative_itineraries, flow_target_rate").eq("id", councilId).is("archived_at", null).maybeSingle(),
    supabaseAdmin.from("class_council_classes").select("*").eq("id", classId).eq("council_id", councilId).maybeSingle(),
    supabaseAdmin.from("class_council_enrollments").select("id, student_id, discussed, activities_status, attendance_situation, pedagogical_observation, positive_notes, final_result_override, next_year_notes, students(id, enrollment_number, canonical_name, current_situation)").eq("council_class_id", classId),
    supabaseAdmin.from("class_council_classes").select("id, display_name, status, grade_level").eq("council_id", councilId).order("display_name"),
  ]);
  assertNoError(councilResponse.error);
  assertNoError(classResponse.error);
  assertNoError(enrollmentResponse.error);
  assertNoError(classNavigationResponse.error);

  const councilRow = councilResponse.data;
  if (!councilRow?.current_import_id) throw new CouncilDomainError("O conselho ainda não possui importação confirmada.", 409, "import_required");
  const currentImportId = councilRow.current_import_id;
  if (isClosingCouncil(councilRow) && !councilRow.closing_inheritance_completed_at) {
    const { error: inheritanceError } = await supabaseAdmin.rpc("copy_fourth_term_decisions_to_closing_council", { p_council_id: councilId });
    if (inheritanceError) console.error("Falha ao copiar decisões do 4º bimestre para o conselho final:", inheritanceError.message);
    await applyAssignmentsAfterPerformanceImport(councilId);
    const { data: refreshed } = await supabaseAdmin.from("class_councils").select("consider_formative_itineraries, flow_target_rate").eq("id", councilId).maybeSingle();
    if (refreshed) {
      councilRow.consider_formative_itineraries = refreshed.consider_formative_itineraries;
      councilRow.flow_target_rate = refreshed.flow_target_rate;
    }
  }
  const council = {
    ...councilRow,
    current_import_id: currentImportId,
    flow_target_rate: councilRow.flow_target_rate === null ? null : Number(councilRow.flow_target_rate),
  };
  let councilClass = classResponse.data;
  if (!councilClass) throw new CouncilDomainError("Turma não encontrada.", 404, "not_found");
  let enrollmentRows = enrollmentResponse.data ?? [];
  if (isClosingCouncil(councilRow) && !councilRow.closing_inheritance_completed_at) {
    const [refreshedClass, refreshedEnrollments] = await Promise.all([
      supabaseAdmin.from("class_council_classes").select("*").eq("id", classId).eq("council_id", councilId).maybeSingle(),
      supabaseAdmin.from("class_council_enrollments").select("id, student_id, discussed, activities_status, attendance_situation, pedagogical_observation, positive_notes, final_result_override, next_year_notes, students(id, enrollment_number, canonical_name, current_situation)").eq("council_class_id", classId),
    ]);
    if (refreshedClass.data) councilClass = refreshedClass.data;
    if (refreshedEnrollments.data) enrollmentRows = refreshedEnrollments.data;
  }

  const enrollmentIds = enrollmentRows.map((item) => item.id);
  const isFinalTerm = council.term === 4;

  const [
    snapshotResponse,
    resultRows,
    subjectResponse,
    participantResponse,
    behaviorResponse,
    interventionResponse,
    activeClasses,
    classGradeAdjustmentRows,
    schoolFlowBaseline,
  ] = await Promise.all([
    supabaseAdmin.from("class_council_student_snapshots").select("enrollment_id, imported_name, attendance_rate, enrollment_status, race_color, pcd_status, report_position").eq("import_id", council.current_import_id).in("enrollment_id", enrollmentIds),
    listImportResults(council.current_import_id, enrollmentIds, council.term),
    supabaseAdmin.from("class_council_subjects").select("id, display_name, normalized_name, teacher_name").eq("council_class_id", classId).order("display_name"),
    supabaseAdmin.from("class_council_participants").select("id, name, role_or_subject, position").eq("council_class_id", classId).order("position"),
    supabaseAdmin.from("class_council_behaviors").select("id, enrollment_id, category, description").in("enrollment_id", enrollmentIds),
    supabaseAdmin.from("class_council_interventions").select("id, origin_enrollment_id, target_type, description, responsible_name, due_date, status, outcome, cancellation_reason").eq("origin_class_id", classId).order("created_at"),
    listImportClassOptions(councilId, currentImportId),
    isFinalTerm ? listCouncilGradeAdjustments(enrollmentIds) : [],
    isFinalTerm ? getOtherClassesFlowBaseline(councilId, currentImportId, classId) : null,
  ]);
  for (const response of [snapshotResponse, subjectResponse, participantResponse, behaviorResponse, interventionResponse]) {
    assertNoError(response.error);
  }

  const activeClassIds = new Set(activeClasses.map(({ id }) => id));
  if (!activeClassIds.has(classId)) throw new CouncilDomainError("Esta turma não pertence à versão ativa do relatório.", 404, "class_not_in_current_import");

  const {
    approveByEnrollment: classAdjustmentsByEnrollment,
    allowFinalByEnrollment: classAllowFinalByEnrollment,
    failedByEnrollment: classFailedByEnrollment,
    inheritedByEnrollment: classInheritedByEnrollment,
  } = groupGradeAdjustments(classGradeAdjustmentRows);
  const closingCouncil = isClosingCouncil(council);
  const reportPositions = (snapshotResponse.data ?? []).some((snapshot) => snapshot.report_position === null)
    ? await getReportStudentPositions(councilId, council.current_import_id, council.school_year, council.term, councilClass.official_code)
    : new Map<string, number>();

  const snapshots = new Map((snapshotResponse.data ?? []).map((item) => [item.enrollment_id, item]));
  const resultsByEnrollment = new Map<string, CouncilResultRow[]>();
  for (const result of resultRows) {
    const list = resultsByEnrollment.get(result.enrollment_id) ?? [];
    list.push(result);
    resultsByEnrollment.set(result.enrollment_id, list);
  }
  const behaviorsByEnrollment = new Map<string, typeof behaviorResponse.data>();
  for (const behavior of behaviorResponse.data ?? []) {
    const list = behaviorsByEnrollment.get(behavior.enrollment_id) ?? [];
    list.push(behavior);
    behaviorsByEnrollment.set(behavior.enrollment_id, list);
  }
  const interventionsByEnrollment = new Map<string, typeof interventionResponse.data>();
  for (const intervention of interventionResponse.data ?? []) {
    if (!intervention.origin_enrollment_id) continue;
    const list = interventionsByEnrollment.get(intervention.origin_enrollment_id) ?? [];
    list.push(intervention);
    interventionsByEnrollment.set(intervention.origin_enrollment_id, list);
  }
  const subjectMap = new Map((subjectResponse.data ?? []).map((item) => [item.id, item]));
  const activeSubjectIds = new Set(resultRows.map((item) => item.subject_id));
  const activeClassEnrollments = filterActiveEnrollments(enrollmentRows, snapshotResponse.data ?? []);
  const criteria = resolveCouncilCriteria(council.criteria);
  const students = activeClassEnrollments.map((enrollment) => {
    const snapshot = snapshots.get(enrollment.id);
    const results = (resultsByEnrollment.get(enrollment.id) ?? []).map((result) => ({
      ...result,
      grade: result.grade === null ? null : Number(result.grade),
      subjectId: result.subject_id,
      subjectName: subjectMap.get(result.subject_id)?.display_name ?? "Disciplina",
    }));
    const name = snapshot?.imported_name ?? enrollment.students.canonical_name;
    const alerts = calculateStudentAlerts({ name, attendanceRate: snapshot?.attendance_rate === null || snapshot?.attendance_rate === undefined ? null : Number(snapshot.attendance_rate), gradeLevel: councilClass.grade_level as 1 | 2 | 3 | null, results }, council.term, criteria);
    const gradeAdjustmentSubjectIds = classAdjustmentsByEnrollment.get(enrollment.id) ?? [];
    const allowFinalExamSubjectIds = classAllowFinalByEnrollment.get(enrollment.id) ?? [];
    return {
      enrollmentId: enrollment.id,
      studentId: enrollment.student_id,
      enrollmentNumber: enrollment.students.enrollment_number,
      reportPosition: snapshot?.report_position ?? reportPositions.get(enrollment.students.enrollment_number) ?? null,
      name,
      isPcd: isPcdStatus(snapshot?.pcd_status),
      raceColor: snapshot?.race_color ?? null,
      attendanceRate: snapshot?.attendance_rate === null || snapshot?.attendance_rate === undefined ? null : Number(snapshot.attendance_rate),
      enrollmentStatus: snapshot?.enrollment_status ?? null,
      discussed: enrollment.discussed,
      activitiesStatus: enrollment.activities_status,
      attendanceSituation: enrollment.students.current_situation as AttendanceSituation,
      pedagogicalObservation: enrollment.pedagogical_observation,
      positiveNotes: enrollment.positive_notes,
      finalResultOverride: enrollment.final_result_override as FinalResultOverride | null,
      nextYearNotes: enrollment.next_year_notes,
      gradeAdjustmentSubjectIds,
      allowFinalExamSubjectIds,
      failedSubjectIds: classFailedByEnrollment.get(enrollment.id) ?? [],
      inheritedAdjustmentSubjectIds: classInheritedByEnrollment.get(enrollment.id) ?? [],
      alerts,
      results,
      behaviors: behaviorsByEnrollment.get(enrollment.id) ?? [],
      interventions: interventionsByEnrollment.get(enrollment.id) ?? [],
    };
  });
  if (closingCouncil) {
    const evaluations = new Map(students.map((student) => [student.enrollmentId, evaluateClosingStudent(closingEvaluationInput(student, councilClass.grade_level as 1 | 2 | 3 | null), {
      considerFormativeItineraries: council.consider_formative_itineraries,
      criteria,
    })]));
    students.sort((a, b) => compareClosingStudentPriority(
      { name: a.name, evaluation: evaluations.get(a.enrollmentId)! },
      { name: b.name, evaluation: evaluations.get(b.enrollmentId)! },
    ));
  } else if (isFinalTerm) {
    const evaluations = new Map(students.map((student) => [student.enrollmentId, evaluateFinalStudent({
      gradeLevel: councilClass.grade_level as 1 | 2 | 3 | null,
      attendanceRate: student.attendanceRate,
      enrollmentStatus: student.enrollmentStatus,
      attendanceSituation: student.attendanceSituation,
      finalResultOverride: student.finalResultOverride,
      manualAdjustmentSubjectIds: student.gradeAdjustmentSubjectIds,
      manualAllowFinalExamSubjectIds: student.allowFinalExamSubjectIds,
      results: student.results,
    }, { considerFormativeItineraries: council.consider_formative_itineraries, criteria })]));
    students.sort((a, b) => compareFinalStudentPriority(
      { name: a.name, finalEvaluation: evaluations.get(a.enrollmentId)! },
      { name: b.name, finalEvaluation: evaluations.get(b.enrollmentId)! },
    ));
  } else {
    students.sort(compareStudentPriority);
  }

  const currentTermLowCounts = students.map((student) => student.alerts.currentLowGradeCount);
  return {
    council,
    class: councilClass,
    nextClass: findNextOpenClass((classNavigationResponse.data ?? []).filter((item) => activeClassIds.has(item.id)), classId),
    readOnly: councilClass.status === "completed" || council.status === "completed",
    subjects: (subjectResponse.data ?? []).filter((item) => activeSubjectIds.has(item.id)),
    participants: participantResponse.data ?? [],
    classInterventions: (interventionResponse.data ?? []).filter((item) => item.target_type === "class"),
    students,
    schoolFlowBaseline,
    visualizations: {
      distribution: [...new Set(currentTermLowCounts)].sort((a, b) => a - b).map((count) => ({ count, students: currentTermLowCounts.filter((value) => value === count).length })),
      evolution: {
        improved: students.filter((item) => item.alerts.evolution === "improved").length,
        stable: students.filter((item) => item.alerts.evolution === "stable").length,
        worsened: students.filter((item) => item.alerts.evolution === "worsened").length,
        unavailable: students.filter((item) => item.alerts.evolution === "unavailable").length,
      },
    },
  };
}

async function requireEditableClass(councilId: string, classId: string) {
  const { data, error } = await supabaseAdmin.from("class_council_classes").select("id, status, council_id, grade_level, class_councils!inner(archived_at, council_kind)").eq("id", classId).eq("council_id", councilId).is("class_councils.archived_at", null).maybeSingle();
  assertNoError(error);
  if (!data) throw new CouncilDomainError("Turma não encontrada.", 404, "not_found");
  if (data.status === "completed") throw new CouncilDomainError("A turma concluída está disponível somente para leitura.", 409, "class_read_only");
  return data;
}

export async function updateClassNotes(councilId: string, classId: string, input: Record<string, unknown>, actorId: string) {
  await requireEditableClass(councilId, classId);
  const allowed = ["class_strengths", "general_difficulties", "behavior_and_coexistence", "learning_aspects", "collective_strategies", "final_summary", "next_year_observations"] as const;
  const updates = Object.fromEntries(allowed.filter((field) => field in input).map((field) => [field, optionalText(input[field])])) as Record<string, string | null>;
  const { data, error } = await supabaseAdmin.from("class_council_classes").update({ ...updates, status: "in_progress", updated_by: actorId }).eq("id", classId).select("*").single();
  assertNoError(error);
  await markCouncilInProgress(councilId, actorId);
  return data;
}

export async function replaceParticipants(councilId: string, classId: string, participants: Array<{ name: string; roleOrSubject?: string | null }>, actorId: string) {
  await requireEditableClass(councilId, classId);
  const normalized = participants.map((item, position) => ({ name: optionalText(item.name, 200), role_or_subject: optionalText(item.roleOrSubject, 200), position }));
  if (normalized.some((item) => !item.name)) throw new CouncilDomainError("O nome de cada participante é obrigatório.");
  const { error } = await supabaseAdmin.rpc("replace_class_council_participants", {
    p_council_id: councilId,
    p_class_id: classId,
    p_participants: normalized as unknown as Json,
    p_actor_id: actorId,
  });
  assertNoError(error);
  return normalized;
}

export async function updateSubjectTeacher(councilId: string, classId: string, subjectId: string, teacherName: unknown, actorId: string) {
  await requireEditableClass(councilId, classId);
  const { data, error } = await supabaseAdmin.from("class_council_subjects").update({ teacher_name: optionalText(teacherName, 200), updated_by: actorId }).eq("id", subjectId).eq("council_class_id", classId).select("id, teacher_name").maybeSingle();
  assertNoError(error);
  if (!data) throw new CouncilDomainError("Disciplina não encontrada.", 404, "not_found");
  await supabaseAdmin.from("class_council_classes").update({ status: "in_progress", updated_by: actorId }).eq("id", classId);
  await markCouncilInProgress(councilId, actorId);
  return data;
}

export async function startClassWithTeachers(councilId: string, classId: string, teachers: Array<{ name: unknown; subjectId: string }>, actorId: string) {
  const councilClass = await requireEditableClass(councilId, classId);
  if (councilClass.status !== "not_started") throw new CouncilDomainError("Esta turma já foi iniciada.", 409, "class_already_started");
  if (!Array.isArray(teachers) || teachers.length < 1 || teachers.length > 50) throw new CouncilDomainError("Informe ao menos um professor presente.");

  const normalized = teachers.map((teacher) => ({
    name: optionalText(teacher.name, 200),
    subjectId: teacher.subjectId,
  }));
  if (normalized.some((teacher) => !teacher.name)) throw new CouncilDomainError("O nome de cada professor é obrigatório.");
  if (new Set(normalized.map((teacher) => teacher.subjectId)).size !== normalized.length) throw new CouncilDomainError("Cada disciplina pode ser informada apenas uma vez.");

  const { data: subjects, error: subjectsError } = await supabaseAdmin.from("class_council_subjects").select("id").eq("council_class_id", classId).in("id", normalized.map((teacher) => teacher.subjectId));
  assertNoError(subjectsError);
  if ((subjects ?? []).length !== normalized.length) throw new CouncilDomainError("Selecione apenas disciplinas válidas desta turma.");
  const { data: started, error: startError } = await supabaseAdmin.rpc("start_class_council_class", {
    p_council_id: councilId,
    p_class_id: classId,
    p_teachers: normalized.map((teacher) => ({ name: teacher.name!, subject_id: teacher.subjectId })) as unknown as Json,
    p_actor_id: actorId,
  });
  assertNoError(startError);
  if (!started) throw new CouncilDomainError("Esta turma já foi iniciada.", 409, "class_already_started");

  return { started: true, teacherCount: normalized.length };
}

export async function updateStudentRecord(
  councilId: string,
  classId: string,
  enrollmentId: string,
  input: {
    discussed?: boolean;
    activitiesStatus?: ActivitiesStatus;
    attendanceSituation?: AttendanceSituation;
    pedagogicalObservation?: unknown;
    positiveNotes?: unknown;
    finalResultOverride?: FinalResultOverride | null;
    nextYearNotes?: unknown;
    gradeAdjustmentSubjectIds?: string[];
    allowFinalExamSubjectIds?: string[];
    failedSubjectIds?: string[];
    behaviors?: Array<{ category: BehaviorCategory; description?: unknown }>;
  },
  actorId: string,
) {
  const councilClass = await requireEditableClass(councilId, classId);
  const councilRelation = councilClass.class_councils as { council_kind?: string | null } | Array<{ council_kind?: string | null }> | null;
  const closingCouncil = isClosingCouncil((Array.isArray(councilRelation) ? councilRelation[0] : councilRelation) ?? {});
  const { data: enrollment, error: enrollmentError } = await supabaseAdmin.from("class_council_enrollments").select("id, student_id").eq("id", enrollmentId).eq("council_class_id", classId).maybeSingle();
  assertNoError(enrollmentError);
  if (!enrollment) throw new CouncilDomainError("Estudante não encontrado nesta turma.", 404, "not_found");
  const validActivities = ["not_informed", "regular", "irregular", "does_not_do"];
  if (input.activitiesStatus && !validActivities.includes(input.activitiesStatus)) throw new CouncilDomainError("Situação das atividades inválida.");
  const validAttendanceSituations: AttendanceSituation[] = ["regular", "infrequent", "dropout", "transferred"];
  if (input.attendanceSituation && !validAttendanceSituations.includes(input.attendanceSituation)) throw new CouncilDomainError("Situação de frequência inválida.");
  const validOverrides: FinalResultOverride[] = ["approved", "partial_progression", "failed_grade", "failed_attendance"];
  if (closingCouncil) validOverrides.push("conditional_approval");
  if (input.finalResultOverride !== undefined && input.finalResultOverride !== null) {
    if (!validOverrides.includes(input.finalResultOverride)) throw new CouncilDomainError("Resultado final informado é inválido.");
    if (councilClass.grade_level === 3 && input.finalResultOverride === "partial_progression") {
      throw new CouncilDomainError("A 3ª série não possui Progressão Parcial.");
    }
  }
  const containsPedagogicalContent = hasPedagogicalContent({
    activitiesStatus: input.activitiesStatus,
    attendanceSituation: input.attendanceSituation,
    pedagogicalObservation: optionalText(input.pedagogicalObservation),
    positiveNotes: optionalText(input.positiveNotes),
    finalResultOverride: input.finalResultOverride,
    nextYearNotes: optionalText(input.nextYearNotes),
    gradeAdjustmentSubjectIds: input.gradeAdjustmentSubjectIds,
    allowFinalExamSubjectIds: input.allowFinalExamSubjectIds,
    failedSubjectIds: input.failedSubjectIds,
    behaviors: input.behaviors,
  });
  const update = {
    ...(typeof input.discussed === "boolean" ? { discussed: input.discussed } : containsPedagogicalContent ? { discussed: true } : {}),
    ...(input.activitiesStatus ? { activities_status: input.activitiesStatus } : {}),
    ...(input.attendanceSituation ? { attendance_situation: input.attendanceSituation } : {}),
    ...("pedagogicalObservation" in input ? { pedagogical_observation: optionalText(input.pedagogicalObservation) } : {}),
    ...("positiveNotes" in input ? { positive_notes: optionalText(input.positiveNotes) } : {}),
    ...("finalResultOverride" in input ? { final_result_override: input.finalResultOverride ?? null } : {}),
    ...("nextYearNotes" in input ? { next_year_notes: optionalText(input.nextYearNotes) } : {}),
    updated_by: actorId,
  };
  const { error } = await supabaseAdmin.from("class_council_enrollments").update(update).eq("id", enrollmentId);
  assertNoError(error);
  if (input.attendanceSituation) {
    const { error: situationError } = await supabaseAdmin.rpc("set_student_current_situation", { p_student_id: enrollment.student_id, p_situation: input.attendanceSituation, p_actor_id: actorId });
    assertNoError(situationError);
  }
  if (Array.isArray(input.failedSubjectIds) && !closingCouncil) {
    throw new CouncilDomainError("A decisão de reprovar uma disciplina está disponível apenas no conselho final.");
  }
  if (Array.isArray(input.gradeAdjustmentSubjectIds) || Array.isArray(input.allowFinalExamSubjectIds) || Array.isArray(input.failedSubjectIds)) {
    const { data: existingAdjustments, error: existingAdjError } = await supabaseAdmin
      .from("class_council_grade_adjustments")
      .select("subject_id, adjustment_type, created_by, inherited_from_fourth_term")
      .eq("enrollment_id", enrollmentId);
    assertNoError(existingAdjError);

    const cleanIds = (ids: string[]) => [...new Set(ids.filter((id): id is string => typeof id === "string" && id.trim().length > 0))];
    const approveIds = Array.isArray(input.gradeAdjustmentSubjectIds)
      ? cleanIds(input.gradeAdjustmentSubjectIds)
      : (existingAdjustments ?? []).filter((item) => item.adjustment_type === "approve").map((item) => item.subject_id);
    const approveSet = new Set(approveIds);
    const failedIds = (
      Array.isArray(input.failedSubjectIds)
        ? cleanIds(input.failedSubjectIds)
        : (existingAdjustments ?? []).filter((item) => item.adjustment_type === "fail").map((item) => item.subject_id)
    ).filter((id) => !approveSet.has(id));
    const failedSet = new Set(failedIds);
    const allowFinalIds = (
      Array.isArray(input.allowFinalExamSubjectIds)
        ? cleanIds(input.allowFinalExamSubjectIds)
        : (existingAdjustments ?? []).filter((item) => item.adjustment_type === "allow_final_exam").map((item) => item.subject_id)
    ).filter((id) => !approveSet.has(id) && !failedSet.has(id));

    const combinedSubjectIds = [...approveIds, ...allowFinalIds, ...failedIds];
    if (combinedSubjectIds.length) {
      const { data: validSubjects, error: subjectError } = await supabaseAdmin
        .from("class_council_subjects")
        .select("id")
        .eq("council_class_id", classId)
        .in("id", combinedSubjectIds);
      assertNoError(subjectError);
      if ((validSubjects ?? []).length !== combinedSubjectIds.length) {
        throw new CouncilDomainError("Uma ou mais disciplinas selecionadas para ajuste não pertencem a esta turma.");
      }
    }
    if (combinedSubjectIds.length) {
      const creators = new Map((existingAdjustments ?? []).map((item) => [item.subject_id, item.created_by]));
      const existingBySubject = new Map((existingAdjustments ?? []).map((item) => [item.subject_id, item]));
      const adjustmentRow = (subjectId: string, adjustmentType: "approve" | "allow_final_exam" | "fail") => {
        const existing = existingBySubject.get(subjectId);
        return {
          enrollment_id: enrollmentId,
          subject_id: subjectId,
          adjustment_type: adjustmentType,
          inherited_from_fourth_term: Boolean(existing?.inherited_from_fourth_term && existing.adjustment_type === adjustmentType),
          created_by: creators.get(subjectId) ?? actorId,
          updated_by: actorId,
        };
      };
      const rowsToUpsert = [
        ...approveIds.map((subjectId) => adjustmentRow(subjectId, "approve")),
        ...allowFinalIds.map((subjectId) => adjustmentRow(subjectId, "allow_final_exam")),
        ...failedIds.map((subjectId) => adjustmentRow(subjectId, "fail")),
      ];
      const { error: upsertAdjError } = await supabaseAdmin
        .from("class_council_grade_adjustments")
        .upsert(rowsToUpsert, { onConflict: "enrollment_id,subject_id" });
      assertNoError(upsertAdjError);
    }
    const requestedSet = new Set(combinedSubjectIds);
    const removedSubjectIds = (existingAdjustments ?? []).filter((item) => !requestedSet.has(item.subject_id)).map((item) => item.subject_id);
    if (removedSubjectIds.length) {
      const { error: deleteAdjError } = await supabaseAdmin
        .from("class_council_grade_adjustments")
        .delete()
        .eq("enrollment_id", enrollmentId)
        .in("subject_id", removedSubjectIds);
      assertNoError(deleteAdjError);
    }
  }
  if (input.behaviors) {
    const allowed: BehaviorCategory[] = ["excessive_talking", "inappropriate_phone_use", "peer_conflicts", "disrespect_or_coexistence_difficulty", "low_participation", "recurring_lateness", "sleeping_in_class", "frequently_out_of_class", "activities_not_completed", "other"];
    if (input.behaviors.some((item) => !allowed.includes(item.category))) throw new CouncilDomainError("Categoria de comportamento inválida.");
    const { data: existing, error: existingError } = await supabaseAdmin.from("class_council_behaviors").select("category, created_by").eq("enrollment_id", enrollmentId);
    assertNoError(existingError);
    if (input.behaviors.length) {
      const creators = new Map((existing ?? []).map((item) => [item.category, item.created_by]));
      const { error: behaviorError } = await supabaseAdmin.from("class_council_behaviors").upsert(input.behaviors.map((item) => ({ enrollment_id: enrollmentId, category: item.category, description: optionalText(item.description), created_by: creators.get(item.category) ?? actorId, updated_by: actorId })), { onConflict: "enrollment_id,category" });
      assertNoError(behaviorError);
    }
    const requested = new Set(input.behaviors.map((item) => item.category));
    const removed = (existing ?? []).filter((item) => !requested.has(item.category as BehaviorCategory)).map((item) => item.category);
    if (removed.length) {
      const { error: deleteError } = await supabaseAdmin.from("class_council_behaviors").delete().eq("enrollment_id", enrollmentId).in("category", removed);
      assertNoError(deleteError);
    }
  }
  await supabaseAdmin.from("class_council_classes").update({ status: "in_progress", updated_by: actorId }).eq("id", classId);
  await markCouncilInProgress(councilId, actorId);
  return { saved: true };
}

export async function autoApproveCloseGrades(
  councilId: string,
  classId: string,
  input: { maxMissingPoints?: unknown },
  actorId: string,
) {
  await requireEditableClass(councilId, classId);
  const rawMax = input.maxMissingPoints === undefined ? DEFAULT_AUTO_APPROVE_MAX_MISSING_POINTS : Number(input.maxMissingPoints);
  if (!Number.isFinite(rawMax) || rawMax <= 0 || rawMax > 4) {
    throw new CouncilDomainError("O limite de pontos faltantes deve estar entre 0,1 e 4,0.");
  }
  const maxMissingPoints = Math.round(rawMax * 100) / 100;

  const [councilResponse, classResponse] = await Promise.all([
    supabaseAdmin
      .from("class_councils")
      .select("id, term, council_kind, status, current_import_id, criteria, consider_formative_itineraries")
      .eq("id", councilId)
      .is("archived_at", null)
      .maybeSingle(),
    supabaseAdmin
      .from("class_council_classes")
      .select("id, grade_level")
      .eq("id", classId)
      .eq("council_id", councilId)
      .maybeSingle(),
  ]);
  assertNoError(councilResponse.error);
  assertNoError(classResponse.error);
  const council = councilResponse.data;
  const councilClass = classResponse.data;
  if (!council) throw new CouncilDomainError("Conselho não encontrado.", 404, "not_found");
  if (!councilClass) throw new CouncilDomainError("Turma não encontrada.", 404, "not_found");
  if (council.status === "completed") throw new CouncilDomainError("Este conselho está concluído e somente para leitura.", 409, "council_read_only");
  if (council.term !== 4 || isClosingCouncil(council)) throw new CouncilDomainError("A aprovação automática por proximidade está disponível apenas no 4º bimestre.", 409, "invalid_term");
  if (!council.current_import_id) throw new CouncilDomainError("O conselho ainda não possui importação confirmada.", 409, "import_required");

  const enrollments = await listCouncilEnrollments([classId]);
  const enrollmentIds = enrollments.map((item) => item.id);
  if (!enrollmentIds.length) {
    return { studentCount: 0, subjectCount: 0, maxMissingPoints };
  }

  const [snapshotResponse, resultRows, subjectResponse, gradeAdjustments] = await Promise.all([
    supabaseAdmin
      .from("class_council_student_snapshots")
      .select("enrollment_id, imported_name, attendance_rate, enrollment_status")
      .eq("import_id", council.current_import_id)
      .in("enrollment_id", enrollmentIds),
    listImportResults(council.current_import_id, enrollmentIds, council.term),
    supabaseAdmin
      .from("class_council_subjects")
      .select("id, display_name")
      .eq("council_class_id", classId),
    listCouncilGradeAdjustments(enrollmentIds),
  ]);
  assertNoError(snapshotResponse.error);
  assertNoError(subjectResponse.error);

  const snapshots = new Map((snapshotResponse.data ?? []).map((item) => [item.enrollment_id, item]));
  const activeEnrollments = filterActiveEnrollments(enrollments, snapshotResponse.data ?? []);
  const subjectNames = new Map((subjectResponse.data ?? []).map((item) => [item.id, item.display_name]));
  const resultsByEnrollment = new Map<string, CouncilResultRow[]>();
  for (const result of resultRows) {
    const list = resultsByEnrollment.get(result.enrollment_id) ?? [];
    list.push(result);
    resultsByEnrollment.set(result.enrollment_id, list);
  }
  const { approveByEnrollment: autoApproveExisting, allowFinalByEnrollment: autoAllowFinalExisting } = groupGradeAdjustments(gradeAdjustments);

  const criteria = resolveCouncilCriteria(council.criteria);
  const evaluatedStudents = activeEnrollments.map((enrollment) => {
    const snapshot = snapshots.get(enrollment.id);
    const name = snapshot?.imported_name ?? enrollment.students.canonical_name;
    const evaluation = evaluateFinalStudent(
      {
        gradeLevel: councilClass.grade_level as 1 | 2 | 3 | null,
        attendanceRate: snapshot?.attendance_rate === null || snapshot?.attendance_rate === undefined ? null : Number(snapshot.attendance_rate),
        enrollmentStatus: snapshot?.enrollment_status ?? null,
        attendanceSituation: enrollment.students.current_situation as AttendanceSituation,
        finalResultOverride: enrollment.final_result_override as FinalResultOverride | null,
        manualAdjustmentSubjectIds: autoApproveExisting.get(enrollment.id) ?? [],
        manualAllowFinalExamSubjectIds: autoAllowFinalExisting.get(enrollment.id) ?? [],
        results: (resultsByEnrollment.get(enrollment.id) ?? []).map((result) => ({
          subjectId: result.subject_id,
          subjectName: subjectNames.get(result.subject_id) ?? "Disciplina",
          term: result.term,
          grade: result.grade === null ? null : Number(result.grade),
          gradeMarker: result.grade_marker,
        })),
      },
      {
        considerFormativeItineraries: Boolean(council.consider_formative_itineraries),
        criteria,
      },
    );
    return { enrollmentId: enrollment.id, name, evaluation };
  });

  const candidates = findAutoApproveCloseGradeCandidates(evaluatedStudents, maxMissingPoints);
  const rowsToInsert = candidates.flatMap((student) => student.subjects.map((subject) => ({
    enrollment_id: student.enrollmentId,
    subject_id: subject.subjectId,
    adjustment_type: "approve",
    created_by: actorId,
    updated_by: actorId,
  })));

  if (!rowsToInsert.length) {
    return { studentCount: 0, subjectCount: 0, maxMissingPoints };
  }

  const { error: upsertError } = await supabaseAdmin
    .from("class_council_grade_adjustments")
    .upsert(rowsToInsert, { onConflict: "enrollment_id,subject_id" });
  assertNoError(upsertError);

  await supabaseAdmin.from("class_council_classes").update({ status: "in_progress", updated_by: actorId }).eq("id", classId);
  await markCouncilInProgress(councilId, actorId);

  try {
    await supabaseAdmin.from("class_council_audit_log").insert({
      council_id: councilId,
      council_class_id: classId,
      actor_id: actorId,
      event_type: "bulk_grade_adjustments_applied",
      entity_type: "class",
      entity_id: classId,
      metadata: {
        max_missing_points: maxMissingPoints,
        student_count: candidates.length,
        subject_count: rowsToInsert.length,
      } as unknown as Json,
    });
  } catch {
    // Falha secundária de auditoria não deve reverter os ajustes já aplicados.
  }

  return {
    studentCount: candidates.length,
    subjectCount: rowsToInsert.length,
    maxMissingPoints,
  };
}

export async function createIntervention(councilId: string, classId: string, input: { enrollmentId?: string; description: unknown; responsibleName?: unknown; dueDate?: unknown }, actorId: string) {
  await requireEditableClass(councilId, classId);
  const description = optionalText(input.description);
  if (!description) throw new CouncilDomainError("A descrição da intervenção é obrigatória.");
  const { data: councilClass, error: classError } = await supabaseAdmin.from("class_council_classes").select("display_name, official_code, council_id, class_councils(school_year)").eq("id", classId).eq("council_id", councilId).single();
  assertNoError(classError);
  if (!councilClass) throw new CouncilDomainError("Turma não encontrada.", 404, "not_found");
  let studentId: string | null = null;
  if (input.enrollmentId) {
    const { data, error } = await supabaseAdmin.from("class_council_enrollments").select("student_id").eq("id", input.enrollmentId).eq("council_class_id", classId).maybeSingle();
    assertNoError(error);
    if (!data) throw new CouncilDomainError("Estudante não encontrado.", 404, "not_found");
    studentId = data.student_id;
  }
  const targetType = input.enrollmentId ? "student" : "class";
  const { data, error } = await supabaseAdmin.from("class_council_interventions").insert({
    source_type: "class_council",
    target_type: targetType,
    origin_council_id: councilId,
    origin_class_id: classId,
    origin_enrollment_id: input.enrollmentId ?? null,
    target_student_id: studentId,
    target_class_official_code: councilClass.official_code,
    target_school_year: councilClass.class_councils.school_year,
    target_class_name: councilClass.display_name,
    description,
    responsible_name: optionalText(input.responsibleName, 200),
    due_date: optionalText(input.dueDate, 10),
    created_by: actorId,
    updated_by: actorId,
  }).select("*").single();
  assertNoError(error);
  await supabaseAdmin.from("class_council_classes").update({ status: "in_progress", updated_by: actorId }).eq("id", classId);
  await markCouncilInProgress(councilId, actorId);
  return data;
}

export async function updateIntervention(councilId: string, interventionId: string, input: { status?: InterventionStatus; outcome?: unknown; cancellationReason?: unknown; responsibleName?: unknown; dueDate?: unknown }, actorId: string) {
  const { count: activeCouncilCount, error: activeCouncilError } = await supabaseAdmin.from("class_councils").select("id", { count: "exact", head: true }).eq("id", councilId).is("archived_at", null);
  assertNoError(activeCouncilError);
  if (!activeCouncilCount) throw new CouncilDomainError("Conselho não encontrado.", 404, "not_found");
  const allowed: InterventionStatus[] = ["pending", "in_progress", "completed", "cancelled"];
  if (input.status && !allowed.includes(input.status)) throw new CouncilDomainError("Situação da intervenção inválida.");
  const updates = {
    ...(input.status ? { status: input.status } : {}),
    ...("outcome" in input ? { outcome: optionalText(input.outcome) } : {}),
    ...("cancellationReason" in input ? { cancellation_reason: optionalText(input.cancellationReason) } : {}),
    ...("responsibleName" in input ? { responsible_name: optionalText(input.responsibleName, 200) } : {}),
    ...("dueDate" in input ? { due_date: optionalText(input.dueDate, 10) } : {}),
    updated_by: actorId,
  };
  const { data, error } = await supabaseAdmin.from("class_council_interventions").update(updates).eq("id", interventionId).eq("origin_council_id", councilId).select("*").maybeSingle();
  assertNoError(error);
  if (!data) throw new CouncilDomainError("Intervenção não encontrada.", 404, "not_found");
  return data;
}

export async function completeClass(councilId: string, classId: string, actorId: string) {
  const { data, error } = await supabaseAdmin.rpc("complete_class_council_class", {
    p_council_id: councilId,
    p_class_id: classId,
    p_actor_id: actorId,
  }).single();
  if (error?.code === "PT404" && error.details === "not_found") {
    throw new CouncilDomainError(error.message, 404, error.details);
  }
  if (error?.code === "PT409" && (error.details === "class_read_only" || error.details === "participant_required")) {
    throw new CouncilDomainError(error.message, 409, error.details);
  }
  assertNoError(error);
  return data;
}

export async function completeInProgressClasses(councilId: string, actorId: string) {
  const { data: council, error: councilError } = await supabaseAdmin
    .from("class_councils")
    .select("id, status")
    .eq("id", councilId)
    .is("archived_at", null)
    .maybeSingle();
  assertNoError(councilError);
  if (!council) throw new CouncilDomainError("Conselho não encontrado.", 404, "not_found");
  if (council.status === "completed") {
    throw new CouncilDomainError("O conselho já está concluído.", 409, "invalid_transition");
  }

  const { data: inProgressClasses, error: classesError } = await supabaseAdmin
    .from("class_council_classes")
    .select("id, display_name")
    .eq("council_id", councilId)
    .eq("status", "in_progress")
    .order("display_name");
  assertNoError(classesError);

  if (!inProgressClasses || inProgressClasses.length === 0) {
    return { completedCount: 0, classIds: [] as string[], skippedWithoutParticipants: [] as Array<{ id: string; displayName: string }> };
  }

  const candidateIds = inProgressClasses.map((item) => item.id);
  const { data: participants, error: participantsError } = await supabaseAdmin
    .from("class_council_participants")
    .select("council_class_id")
    .in("council_class_id", candidateIds);
  assertNoError(participantsError);

  const classesWithParticipants = new Set((participants ?? []).map((item) => item.council_class_id));
  const eligibleIds = inProgressClasses
    .filter((item) => classesWithParticipants.has(item.id))
    .map((item) => item.id);
  const skippedWithoutParticipants = inProgressClasses
    .filter((item) => !classesWithParticipants.has(item.id))
    .map((item) => ({ id: item.id, displayName: item.display_name }));

  if (eligibleIds.length === 0) {
    throw new CouncilDomainError(
      "Nenhuma turma em andamento possui participantes registrados. Adicione pelo menos um participante antes de concluir.",
      409,
      "participant_required",
    );
  }

  const { data: completedClasses, error: updateError } = await supabaseAdmin
    .from("class_council_classes")
    .update({ status: "completed", completed_by: actorId, updated_by: actorId })
    .eq("council_id", councilId)
    .eq("status", "in_progress")
    .in("id", eligibleIds)
    .select("id");
  assertNoError(updateError);

  const classIds = (completedClasses ?? []).map((item) => item.id);
  if (classIds.length > 0) {
    const { error: auditError } = await supabaseAdmin.from("class_council_audit_log").insert(
      classIds.map((classId) => ({
        council_id: councilId,
        council_class_id: classId,
        actor_id: actorId,
        event_type: "class_completed",
        entity_type: "class",
        entity_id: classId,
      })),
    );
    assertNoError(auditError);
  }

  return { completedCount: classIds.length, classIds, skippedWithoutParticipants };
}

export async function reopenClass(councilId: string, classId: string, actorId: string) {
  const { data: reopened, error } = await supabaseAdmin.rpc("reopen_class_council_class", {
    p_council_id: councilId,
    p_class_id: classId,
    p_actor_id: actorId,
  });
  assertNoError(error);
  if (!reopened) throw new CouncilDomainError("A turma não está concluída, não foi encontrada ou o conselho já foi concluído.", 409, "invalid_transition");
  return { id: classId, status: "in_progress" as const };
}

export async function reopenAllClasses(councilId: string, actorId: string) {
  const { data: council, error: councilError } = await supabaseAdmin
    .from("class_councils")
    .select("id, status")
    .eq("id", councilId)
    .is("archived_at", null)
    .maybeSingle();
  assertNoError(councilError);
  if (!council) throw new CouncilDomainError("Conselho não encontrado.", 404, "not_found");
  if (council.status === "completed") {
    throw new CouncilDomainError("Reabra o conselho antes de reabrir as turmas.", 409, "invalid_transition");
  }

  const { data: reopenedClasses, error: updateError } = await supabaseAdmin
    .from("class_council_classes")
    .update({ status: "in_progress", updated_by: actorId })
    .eq("council_id", councilId)
    .eq("status", "completed")
    .select("id");
  assertNoError(updateError);

  const classIds = (reopenedClasses ?? []).map((item) => item.id);
  if (classIds.length > 0) {
    const { error: auditError } = await supabaseAdmin.from("class_council_audit_log").insert(
      classIds.map((classId) => ({
        council_id: councilId,
        council_class_id: classId,
        actor_id: actorId,
        event_type: "class_reopened",
        entity_type: "class",
        entity_id: classId,
      })),
    );
    assertNoError(auditError);
  }

  return { reopenedCount: classIds.length, classIds };
}

export async function completeCouncil(councilId: string, actorId: string) {
  const { data: council, error: councilError } = await supabaseAdmin.from("class_councils").select("current_import_id").eq("id", councilId).is("archived_at", null).maybeSingle();
  assertNoError(councilError);
  if (!council) throw new CouncilDomainError("Conselho não encontrado.", 404, "not_found");
  const { data: classes, error: classesError } = await supabaseAdmin.from("class_council_classes").select("id, status").eq("council_id", councilId);
  assertNoError(classesError);
  const classIds = (classes ?? []).map((item) => item.id);
  const [enrollments, snapshots] = council.current_import_id && classIds.length
    ? await Promise.all([listCouncilEnrollments(classIds), listImportSnapshots(council.current_import_id)])
    : [[], []];
  const activeEnrollmentIds = new Set(snapshots.map((snapshot) => snapshot.enrollment_id));
  const activeClassIds = new Set(enrollments.filter((enrollment) => activeEnrollmentIds.has(enrollment.id)).map((enrollment) => enrollment.council_class_id));
  const activeClassStatuses = (classes ?? []).filter((item) => activeClassIds.has(item.id)).map((item) => item.status);
  assertCouncilCanComplete({ hasCurrentImport: Boolean(council.current_import_id), classStatuses: activeClassStatuses });
  const { data, error } = await supabaseAdmin.from("class_councils").update({ status: "completed", completed_by: actorId, updated_by: actorId }).eq("id", councilId).not("current_import_id", "is", null).neq("status", "completed").select("id, status, completed_at").maybeSingle();
  assertNoError(error);
  if (!data) throw new CouncilDomainError("O conselho não pode ser concluído neste estado.", 409, "invalid_transition");
  await supabaseAdmin.from("class_council_audit_log").insert({ council_id: councilId, actor_id: actorId, event_type: "council_completed", entity_type: "council", entity_id: councilId });
  return data;
}

export async function reopenCouncil(councilId: string, actorId: string) {
  const { data: council, error: councilError } = await supabaseAdmin
    .from("class_councils")
    .select("id, status")
    .eq("id", councilId)
    .is("archived_at", null)
    .maybeSingle();
  assertNoError(councilError);
  if (!council) throw new CouncilDomainError("Conselho não encontrado.", 404, "not_found");
  assertCouncilCanReopen(council.status);

  const { data, error } = await supabaseAdmin
    .from("class_councils")
    .update({ status: "reopened", updated_by: actorId })
    .eq("id", councilId)
    .eq("status", "completed")
    .is("archived_at", null)
    .select("id, status, completed_at")
    .maybeSingle();
  assertNoError(error);
  if (!data) throw new CouncilDomainError("O conselho foi alterado por outro usuário. Atualize a página e tente novamente.", 409, "invalid_transition");
  return data;
}

async function markCouncilInProgress(councilId: string, actorId: string) {
  await supabaseAdmin.from("class_councils").update({ status: "in_progress", updated_by: actorId }).eq("id", councilId).in("status", ["draft", "preparation"]);
}
