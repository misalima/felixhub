import { createHash } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { filterActiveEnrollments } from "@/lib/class-council/activeImport";
import { evaluateClosingStudent, isClosingCouncil } from "@/lib/class-council/closingCouncil";
import {
  compareClassWithSagealMap,
  type CouncilClassMonitoringStudentInput,
  type PersistedDivergenceState,
} from "@/lib/class-council/compareSagealResults";
import { resolveCouncilCriteria } from "@/lib/class-council/constants";
import { normalizeTechnicalText } from "@/lib/class-council/normalize";
import { collectSupabasePages, SUPABASE_READ_PAGE_SIZE } from "@/lib/class-council/pagination";
import { parseSagealGradeMap } from "@/lib/class-council/parseSagealGradeMap";
import { CouncilDomainError, parseUuid } from "@/lib/class-council/validation";
import type { AttendanceSituation, FinalResultOverride } from "@/types/class-council";
import type {
  ClosingMonitoringResponse,
  MonitoringClassDivergenceGroup,
  MonitoringClassHistoryEntry,
  MonitoringClassStatus,
  MonitoringDivergenceStatus,
  ParsedSagealGradeMap,
  SagealUploadBatchResponse,
  SagealUploadFileResult,
} from "@/types/closing-monitoring";
import type { Database, Json } from "@/types/database.types";

const MAX_SAGEAL_MAP_BYTES = 15 * 1024 * 1024;
const MAX_UPLOAD_FILES = 60;
const VALID_DIVERGENCE_STATUSES = new Set<MonitoringDivergenceStatus>([
  "pending_entry",
  "corrected",
  "review_decision",
]);

function assertNoError(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

function isMissingRpc(error: { code: string } | null) {
  return error?.code === "PGRST202" || error?.code === "42883";
}

type CouncilEnrollmentRow = Pick<
  Database["public"]["Tables"]["class_council_enrollments"]["Row"],
  "id" | "council_class_id" | "student_id" | "activities_status" | "attendance_situation" | "final_result_override" | "next_year_notes"
> & {
  students: Pick<
    Database["public"]["Tables"]["students"]["Row"],
    "enrollment_number" | "canonical_name" | "current_situation"
  >;
};

type CouncilAcademicInputs = {
  council: Pick<
    Database["public"]["Tables"]["class_councils"]["Row"],
    "term" | "criteria" | "consider_formative_itineraries"
  > | null;
  classes: Array<{ id: string; grade_level: number | null }>;
  enrollments: Array<
    CouncilEnrollmentRow & {
      imported_name: string;
      attendance_rate: number | null;
      enrollment_status: string | null;
      report_position: number | null;
    }
  >;
  subjects: Array<
    Pick<
      Database["public"]["Tables"]["class_council_subjects"]["Row"],
      "id" | "council_class_id" | "display_name" | "teacher_name"
    >
  >;
  adjustments: Array<{
    enrollment_id: string;
    subject_id: string;
    adjustment_type: string;
    inherited_from_fourth_term: boolean | null;
  }>;
  results: Array<[string, string, number, number | null, string | null]>;
};

type LoadedClosingContext = {
  council: {
    id: string;
    school_year: number;
    term: number;
    council_kind: string;
    meeting_date: string;
    status: string;
    current_import_id: string | null;
    consider_formative_itineraries: boolean;
    criteria: Json;
  };
  classes: Array<{
    id: string;
    official_code: string;
    display_name: string;
    grade_level: 1 | 2 | 3 | null;
  }>;
  studentsByClassId: Map<string, CouncilClassMonitoringStudentInput[]>;
  teacherBySubjectId: Map<string, string | null>;
  passingGrade: number;
  partialProgressionLimit: number;
};

async function loadAcademicInputsFallback(classIds: string[], importId: string, term: number) {
  const [enrollments, snapshots, subjectsRes, results] = await Promise.all([
    collectSupabasePages(async (from, to) => {
      const { data, error } = await supabaseAdmin
        .from("class_council_enrollments")
        .select(
          "id, council_class_id, student_id, activities_status, attendance_situation, final_result_override, next_year_notes, students(enrollment_number, canonical_name, current_situation)",
        )
        .in("council_class_id", classIds)
        .order("id")
        .range(from, to);
      assertNoError(error);
      return (data ?? []) as CouncilEnrollmentRow[];
    }),
    collectSupabasePages(async (from, to) => {
      const { data, error } = await supabaseAdmin
        .from("class_council_student_snapshots")
        .select("enrollment_id, attendance_rate, imported_name, report_position, enrollment_status")
        .eq("import_id", importId)
        .order("id")
        .range(from, to);
      assertNoError(error);
      return data ?? [];
    }),
    supabaseAdmin
      .from("class_council_subjects")
      .select("id, council_class_id, display_name, teacher_name")
      .in("council_class_id", classIds),
    collectSupabasePages(async (from, to) => {
      const { data, error } = await supabaseAdmin
        .from("class_council_results")
        .select("enrollment_id, subject_id, term, grade, grade_marker")
        .eq("import_id", importId)
        .lte("term", term)
        .order("id")
        .range(from, to);
      assertNoError(error);
      return data ?? [];
    }),
  ]);
  assertNoError(subjectsRes.error);

  const activeEnrollments = filterActiveEnrollments(enrollments, snapshots);
  const snapshotByEnrollment = new Map(snapshots.map((item) => [item.enrollment_id, item]));
  const activeIds = activeEnrollments.map((item) => item.id);

  const adjustments: CouncilAcademicInputs["adjustments"] = [];
  const batchSize = 60;
  for (let i = 0; i < activeIds.length; i += batchSize) {
    const batch = activeIds.slice(i, i + batchSize);
    const { data, error } = await supabaseAdmin
      .from("class_council_grade_adjustments")
      .select("enrollment_id, subject_id, adjustment_type, inherited_from_fourth_term")
      .in("enrollment_id", batch);
    assertNoError(error);
    adjustments.push(...(data ?? []));
  }

  return {
    enrollments: activeEnrollments.map((enrollment) => {
      const snap = snapshotByEnrollment.get(enrollment.id);
      return {
        ...enrollment,
        imported_name: snap?.imported_name ?? enrollment.students.canonical_name,
        attendance_rate: snap?.attendance_rate === null || snap?.attendance_rate === undefined ? null : Number(snap.attendance_rate),
        enrollment_status: snap?.enrollment_status ?? null,
        report_position: snap?.report_position ?? null,
      };
    }),
    subjects: subjectsRes.data ?? [],
    adjustments,
    results: results.map((row) => [
      row.enrollment_id,
      row.subject_id,
      row.term,
      row.grade === null ? null : Number(row.grade),
      row.grade_marker,
    ] as [string, string, number, number | null, string | null]),
  };
}

async function loadClosingCouncilContext(councilId: string): Promise<LoadedClosingContext> {
  const [{ data: councilRow, error: councilError }, { data: classRows, error: classError }] = await Promise.all([
    supabaseAdmin
      .from("class_councils")
      .select("id, school_year, term, council_kind, meeting_date, status, current_import_id, consider_formative_itineraries, criteria")
      .eq("id", councilId)
      .is("archived_at", null)
      .maybeSingle(),
    supabaseAdmin
      .from("class_council_classes")
      .select("id, official_code, display_name, grade_level")
      .eq("council_id", councilId)
      .order("display_name"),
  ]);
  assertNoError(councilError);
  assertNoError(classError);

  if (!councilRow) throw new CouncilDomainError("Conselho não encontrado.", 404, "not_found");
  if (!isClosingCouncil(councilRow)) {
    throw new CouncilDomainError(
      "O monitoramento de resultados do SAGEAL está disponível apenas para o Conselho Final.",
      400,
      "invalid_council_kind",
    );
  }

  const criteria = resolveCouncilCriteria(councilRow.criteria);
  const allClasses = (classRows ?? []).map((item) => ({
    id: item.id,
    official_code: item.official_code,
    display_name: item.display_name,
    grade_level: (item.grade_level ?? null) as 1 | 2 | 3 | null,
  }));

  if (!councilRow.current_import_id || allClasses.length === 0) {
    return {
      council: councilRow,
      classes: [],
      studentsByClassId: new Map(),
      teacherBySubjectId: new Map(),
      passingGrade: criteria.termExpectedPoints,
      partialProgressionLimit: criteria.partialProgressionLimit,
    };
  }

  const classIds = allClasses.map((item) => item.id);
  const [{ data: rpcData, error: rpcError }, discussedRows] = await Promise.all([
    supabaseAdmin.rpc("read_council_academic_inputs", {
      p_council_id: councilId,
      p_import_id: councilRow.current_import_id,
    }),
    collectSupabasePages(async (from, to) => {
      const { data, error } = await supabaseAdmin
        .from("class_council_enrollments")
        .select("id, discussed")
        .in("council_class_id", classIds)
        .order("id")
        .range(from, to);
      assertNoError(error);
      return data ?? [];
    }),
  ]);

  let academic: Pick<CouncilAcademicInputs, "enrollments" | "subjects" | "adjustments" | "results">;
  if (!rpcError && rpcData) {
    const parsed = rpcData as unknown as CouncilAcademicInputs;
    academic = {
      enrollments: parsed.enrollments ?? [],
      subjects: parsed.subjects ?? [],
      adjustments: parsed.adjustments ?? [],
      results: parsed.results ?? [],
    };
  } else if (isMissingRpc(rpcError)) {
    academic = await loadAcademicInputsFallback(classIds, councilRow.current_import_id, councilRow.term);
  } else {
    assertNoError(rpcError);
    academic = { enrollments: [], subjects: [], adjustments: [], results: [] };
  }

  const discussedByEnrollment = new Map(discussedRows.map((row) => [row.id, Boolean(row.discussed)]));
  const classGradeLevels = new Map(allClasses.map((item) => [item.id, item.grade_level]));
  const subjectById = new Map(academic.subjects.map((item) => [item.id, item]));
  const teacherBySubjectId = new Map(
    academic.subjects.map((item) => [item.id, item.teacher_name?.trim() || null]),
  );

  const approveByEnrollment = new Map<string, string[]>();
  const allowFinalByEnrollment = new Map<string, string[]>();
  const failedByEnrollment = new Map<string, string[]>();
  const inheritedByEnrollment = new Map<string, string[]>();

  for (const row of academic.adjustments) {
    const target =
      row.adjustment_type === "allow_final_exam"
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

  const resultsByEnrollment = new Map<
    string,
    Array<{ subjectId: string; subjectName: string; term: number; grade: number | null; gradeMarker: string | null }>
  >();
  for (const [enrollmentId, subjectId, term, grade, gradeMarker] of academic.results) {
    const list = resultsByEnrollment.get(enrollmentId) ?? [];
    list.push({
      subjectId,
      subjectName: subjectById.get(subjectId)?.display_name ?? "Disciplina",
      term,
      grade: grade === null ? null : Number(grade),
      gradeMarker,
    });
    resultsByEnrollment.set(enrollmentId, list);
  }

  const studentsByClassId = new Map<string, CouncilClassMonitoringStudentInput[]>();
  for (const enrollment of academic.enrollments) {
    const gradeLevel = classGradeLevels.get(enrollment.council_class_id) ?? null;
    const attendanceRate =
      enrollment.attendance_rate === null || enrollment.attendance_rate === undefined
        ? null
        : Number(enrollment.attendance_rate);
    const evaluation = evaluateClosingStudent(
      {
        gradeLevel,
        attendanceRate,
        enrollmentStatus: enrollment.enrollment_status ?? null,
        attendanceSituation: enrollment.students.current_situation as AttendanceSituation,
        finalResultOverride: enrollment.final_result_override as FinalResultOverride | null,
        manualAdjustmentSubjectIds: approveByEnrollment.get(enrollment.id) ?? [],
        manualAllowFinalExamSubjectIds: allowFinalByEnrollment.get(enrollment.id) ?? [],
        failedSubjectIds: failedByEnrollment.get(enrollment.id) ?? [],
        inheritedAdjustmentSubjectIds: inheritedByEnrollment.get(enrollment.id) ?? [],
        discussed: discussedByEnrollment.get(enrollment.id) ?? false,
        results: resultsByEnrollment.get(enrollment.id) ?? [],
      },
      {
        considerFormativeItineraries: councilRow.consider_formative_itineraries,
        criteria,
      },
    );

    const list = studentsByClassId.get(enrollment.council_class_id) ?? [];
    list.push({
      enrollmentId: enrollment.id,
      studentId: enrollment.student_id,
      enrollmentNumber: enrollment.students.enrollment_number,
      name: enrollment.imported_name ?? enrollment.students.canonical_name,
      canonicalName: enrollment.students.canonical_name,
      evaluation,
    });
    studentsByClassId.set(enrollment.council_class_id, list);
  }

  const activeClasses = allClasses.filter((item) => (studentsByClassId.get(item.id)?.length ?? 0) > 0);

  return {
    council: councilRow,
    classes: activeClasses,
    studentsByClassId,
    teacherBySubjectId,
    passingGrade: criteria.termExpectedPoints,
    partialProgressionLimit: criteria.partialProgressionLimit,
  };
}

async function loadProfileNames(userIds: readonly string[]): Promise<Map<string, string>> {
  const uniqueIds = [...new Set(userIds.filter(Boolean))];
  if (!uniqueIds.length) return new Map();
  const { data, error } = await supabaseAdmin
    .from("profiles")
    .select("id, full_name, email")
    .in("id", uniqueIds);
  assertNoError(error);
  return new Map(
    (data ?? []).map((profile) => [
      profile.id,
      profile.full_name?.trim() || profile.email.split("@")[0] || "Usuário",
    ]),
  );
}

function asParsedMap(value: Json): ParsedSagealGradeMap | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as unknown as ParsedSagealGradeMap;
  if (!Array.isArray(candidate.students) || !Array.isArray(candidate.subjects)) return null;
  return candidate;
}

export async function getClosingMonitoring(councilId: string): Promise<ClosingMonitoringResponse> {
  const validCouncilId = parseUuid(councilId, "Conselho");
  const context = await loadClosingCouncilContext(validCouncilId);

  const [mapsRes, historyRows, divergenceRows] = await Promise.all([
    supabaseAdmin
      .from("class_council_sageal_maps")
      .select(
        "id, council_class_id, official_code, original_file_name, source_generated_at, student_count, subject_count, upload_count, parsed_data, uploaded_by, uploaded_at",
      )
      .eq("council_id", validCouncilId),
    collectSupabasePages(async (from, to) => {
      const { data, error } = await supabaseAdmin
        .from("class_council_sageal_map_history")
        .select(
          "id, council_class_id, version, original_file_name, source_generated_at, student_count, matched_student_count, divergent_student_count, resolved_divergence_count, uploaded_by, uploaded_at",
        )
        .eq("council_id", validCouncilId)
        .order("uploaded_at", { ascending: false })
        .range(from, to);
      assertNoError(error);
      return data ?? [];
    }),
    collectSupabasePages(async (from, to) => {
      const { data, error } = await supabaseAdmin
        .from("class_council_monitoring_divergences")
        .select("council_class_id, divergence_key, status, updated_at, updated_by")
        .eq("council_id", validCouncilId)
        .order("id")
        .range(from, to);
      assertNoError(error);
      return data ?? [];
    }),
  ]);
  assertNoError(mapsRes.error);

  const maps = mapsRes.data ?? [];
  const profileIds = [
    ...maps.map((item) => item.uploaded_by),
    ...historyRows.map((item) => item.uploaded_by),
    ...divergenceRows.map((item) => item.updated_by ?? ""),
  ];
  const profileNames = await loadProfileNames(profileIds);

  const mapByClassId = new Map(maps.map((item) => [item.council_class_id, item]));
  const historyByClassId = new Map<string, MonitoringClassHistoryEntry[]>();
  for (const row of historyRows) {
    const list = historyByClassId.get(row.council_class_id) ?? [];
    list.push({
      id: row.id,
      version: row.version,
      originalFileName: row.original_file_name,
      sourceGeneratedAt: row.source_generated_at,
      studentCount: row.student_count,
      matchedStudentCount: row.matched_student_count,
      divergentStudentCount: row.divergent_student_count,
      resolvedDivergenceCount: row.resolved_divergence_count,
      uploadedAt: row.uploaded_at,
      uploadedByName: profileNames.get(row.uploaded_by) ?? null,
    });
    historyByClassId.set(row.council_class_id, list);
  }

  const persistedByClassId = new Map<string, Map<string, PersistedDivergenceState>>();
  for (const row of divergenceRows) {
    const classStates = persistedByClassId.get(row.council_class_id) ?? new Map<string, PersistedDivergenceState>();
    const status = VALID_DIVERGENCE_STATUSES.has(row.status as MonitoringDivergenceStatus)
      ? (row.status as MonitoringDivergenceStatus)
      : "pending_entry";
    classStates.set(row.divergence_key, {
      status,
      updatedAt: row.updated_at,
      updatedByName: row.updated_by ? (profileNames.get(row.updated_by) ?? null) : null,
    });
    persistedByClassId.set(row.council_class_id, classStates);
  }

  const classes: MonitoringClassStatus[] = [];
  const divergencesByClass: MonitoringClassDivergenceGroup[] = [];
  const observationsByClass: MonitoringClassDivergenceGroup[] = [];

  let totalStudents = 0;
  let checkedStudents = 0;
  let matchedStudents = 0;
  let divergentStudents = 0;
  let criticalStudents = 0;
  let divergenceItemsCount = 0;
  let observationStudents = 0;
  let observationItemsCount = 0;
  let uploadedClassesCount = 0;
  const statusCounts: Record<MonitoringDivergenceStatus, number> = {
    pending_entry: 0,
    corrected: 0,
    review_decision: 0,
  };

  for (const councilClass of context.classes) {
    const students = context.studentsByClassId.get(councilClass.id) ?? [];
    totalStudents += students.length;

    const currentMapRow = mapByClassId.get(councilClass.id);
    const parsedMap = currentMapRow ? asParsedMap(currentMapRow.parsed_data) : null;
    const classHistory = historyByClassId.get(councilClass.id) ?? [];

    if (!currentMapRow || !parsedMap) {
      classes.push({
        classId: councilClass.id,
        officialCode: councilClass.official_code,
        displayName: councilClass.display_name,
        gradeLevel: councilClass.grade_level,
        councilStudentCount: students.length,
        hasMap: false,
        lastUpload: null,
        matchedStudents: 0,
        divergentStudents: 0,
        divergenceItemsCount: 0,
        observationStudents: 0,
        observationItemsCount: 0,
        history: classHistory,
      });
      continue;
    }

    uploadedClassesCount += 1;
    const comparison = compareClassWithSagealMap(students, parsedMap, {
      gradeLevel: councilClass.grade_level,
      considerFormativeItineraries: context.council.consider_formative_itineraries,
      passingGrade: context.passingGrade,
      partialProgressionLimit: context.partialProgressionLimit,
      lastUploadedAt: currentMapRow.uploaded_at,
      persistedStates: persistedByClassId.get(councilClass.id),
      teacherBySubjectId: context.teacherBySubjectId,
    });

    checkedStudents += comparison.checkedStudents;
    matchedStudents += comparison.matchedStudents;
    divergentStudents += comparison.divergentStudents;
    criticalStudents += comparison.criticalStudents;
    divergenceItemsCount += comparison.divergenceItemsCount;
    observationStudents += comparison.observationStudents;
    observationItemsCount += comparison.observationItemsCount;

    for (const student of comparison.students) {
      for (const item of student.items) {
        statusCounts[item.status] += 1;
      }
    }

    classes.push({
      classId: councilClass.id,
      officialCode: councilClass.official_code,
      displayName: councilClass.display_name,
      gradeLevel: councilClass.grade_level,
      councilStudentCount: students.length,
      hasMap: true,
      lastUpload: {
        originalFileName: currentMapRow.original_file_name,
        uploadedAt: currentMapRow.uploaded_at,
        uploadedByName: profileNames.get(currentMapRow.uploaded_by) ?? null,
        sourceGeneratedAt: currentMapRow.source_generated_at,
        uploadCount: currentMapRow.upload_count,
        mapStudentCount: currentMapRow.student_count,
        mapSubjectCount: currentMapRow.subject_count,
      },
      matchedStudents: comparison.matchedStudents,
      divergentStudents: comparison.divergentStudents,
      divergenceItemsCount: comparison.divergenceItemsCount,
      observationStudents: comparison.observationStudents,
      observationItemsCount: comparison.observationItemsCount,
      history: classHistory,
    });

    if (comparison.students.length > 0) {
      divergencesByClass.push({
        classId: councilClass.id,
        officialCode: councilClass.official_code,
        displayName: councilClass.display_name,
        gradeLevel: councilClass.grade_level,
        lastUploadedAt: currentMapRow.uploaded_at,
        originalFileName: currentMapRow.original_file_name,
        sourceGeneratedAt: currentMapRow.source_generated_at,
        uploadCount: currentMapRow.upload_count,
        matchedStudents: comparison.matchedStudents,
        totalStudents: students.length,
        students: comparison.students,
      });
    }

    if (comparison.observationStudentRows.length > 0) {
      observationsByClass.push({
        classId: councilClass.id,
        officialCode: councilClass.official_code,
        displayName: councilClass.display_name,
        gradeLevel: councilClass.grade_level,
        lastUploadedAt: currentMapRow.uploaded_at,
        originalFileName: currentMapRow.original_file_name,
        sourceGeneratedAt: currentMapRow.source_generated_at,
        uploadCount: currentMapRow.upload_count,
        matchedStudents: comparison.matchedStudents,
        totalStudents: students.length,
        students: comparison.observationStudentRows,
      });
    }
  }

  return {
    council: {
      id: context.council.id,
      schoolYear: context.council.school_year,
      meetingDate: context.council.meeting_date,
      status: context.council.status,
      considerFormativeItineraries: context.council.consider_formative_itineraries,
    },
    summary: {
      totalStudents,
      checkedStudents,
      matchedStudents,
      divergentStudents,
      criticalStudents,
      divergenceItemsCount,
      observationStudents,
      observationItemsCount,
      totalClasses: context.classes.length,
      uploadedClassesCount,
      pendingClassesCount: Math.max(0, context.classes.length - uploadedClassesCount),
      statusCounts,
    },
    classes,
    divergencesByClass,
    observationsByClass,
  };
}

export async function uploadSagealGradeMaps(
  councilId: string,
  files: readonly File[],
  actorId: string,
): Promise<SagealUploadBatchResponse> {
  const validCouncilId = parseUuid(councilId, "Conselho");
  if (!files.length) {
    throw new CouncilDomainError("Selecione ao menos um arquivo do Mapa Geral de Notas (.xls).");
  }
  if (files.length > MAX_UPLOAD_FILES) {
    throw new CouncilDomainError(`Envie no máximo ${MAX_UPLOAD_FILES} arquivos por vez.`);
  }

  const context = await loadClosingCouncilContext(validCouncilId);
  if (!context.council.current_import_id || context.classes.length === 0) {
    throw new CouncilDomainError(
      "Importe primeiro o relatório de desempenho no Conselho Final antes de enviar os mapas do SAGEAL.",
      409,
      "council_import_required",
    );
  }

  const knownClasses = context.classes.map((item) => ({
    officialCode: item.official_code,
    displayName: item.display_name,
  }));

  const classByCode = new Map(
    context.classes.map((item) => [normalizeTechnicalText(item.official_code), item]),
  );
  const classByDisplayName = new Map(
    context.classes.map((item) => [normalizeTechnicalText(item.display_name), item]),
  );

  const { data: existingMaps, error: existingMapsError } = await supabaseAdmin
    .from("class_council_sageal_maps")
    .select("council_class_id, upload_count, parsed_data")
    .eq("council_id", validCouncilId);
  assertNoError(existingMapsError);
  const existingMapByClassId = new Map(
    (existingMaps ?? []).map((item) => [item.council_class_id, item]),
  );

  const results: SagealUploadFileResult[] = [];
  let uploadedCount = 0;
  let failedCount = 0;
  let totalResolvedDivergences = 0;

  for (const file of files) {
    const fileName = file.name?.trim() || "mapa-sageal.xls";
    if (file.size <= 0) {
      failedCount += 1;
      results.push({ fileName, ok: false, error: "Arquivo vazio." });
      continue;
    }
    if (file.size > MAX_SAGEAL_MAP_BYTES) {
      failedCount += 1;
      results.push({ fileName, ok: false, error: "Arquivo excede o limite de 15 MiB." });
      continue;
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const parsed = parseSagealGradeMap(buffer, { knownClasses });
    if (parsed.errors.length > 0) {
      failedCount += 1;
      results.push({ fileName, ok: false, error: parsed.errors[0] });
      continue;
    }

    const codeToken = normalizeTechnicalText(parsed.classCode);
    const displayToken = normalizeTechnicalText(parsed.classDisplayName);
    const matchedClass = classByCode.get(codeToken) ?? classByDisplayName.get(displayToken);
    if (!matchedClass) {
      failedCount += 1;
      results.push({
        fileName,
        ok: false,
        classCode: parsed.classCode ?? undefined,
        error: `A turma "${parsed.classCode}" não foi encontrada neste Conselho Final.`,
      });
      continue;
    }

    const students = context.studentsByClassId.get(matchedClass.id) ?? [];
    const newComparison = compareClassWithSagealMap(students, parsed, {
      gradeLevel: matchedClass.grade_level,
      considerFormativeItineraries: context.council.consider_formative_itineraries,
      passingGrade: context.passingGrade,
      partialProgressionLimit: context.partialProgressionLimit,
    });
    const newActiveKeySet = new Set(newComparison.activeDivergenceKeys);

    // Calcula quantas divergências do mapa anterior desta turma foram resolvidas.
    const previousMapRow = existingMapByClassId.get(matchedClass.id);
    let resolvedDivergences = 0;
    if (previousMapRow) {
      const previousParsed = asParsedMap(previousMapRow.parsed_data);
      if (previousParsed) {
        const previousComparison = compareClassWithSagealMap(students, previousParsed, {
          gradeLevel: matchedClass.grade_level,
          considerFormativeItineraries: context.council.consider_formative_itineraries,
          passingGrade: context.passingGrade,
          partialProgressionLimit: context.partialProgressionLimit,
        });
        for (const oldKey of previousComparison.activeDivergenceKeys) {
          if (!newActiveKeySet.has(oldKey)) resolvedDivergences += 1;
        }
      }
    }

    const nextVersion = (previousMapRow?.upload_count ?? 0) + 1;
    const sha256 = createHash("sha256").update(buffer).digest("hex");
    const uploadedAt = new Date().toISOString();

    const { error: upsertMapError } = await supabaseAdmin
      .from("class_council_sageal_maps")
      .upsert(
        {
          council_id: validCouncilId,
          council_class_id: matchedClass.id,
          official_code: matchedClass.official_code,
          original_file_name: fileName,
          file_sha256: sha256,
          source_generated_at: parsed.sourceGeneratedAt,
          student_count: parsed.students.length,
          subject_count: parsed.subjects.length,
          upload_count: nextVersion,
          parsed_data: parsed as unknown as Json,
          uploaded_by: actorId,
          uploaded_at: uploadedAt,
        },
        { onConflict: "council_id,council_class_id" },
      );
    assertNoError(upsertMapError);

    // Atualiza cache local caso o mesmo lote traga dois arquivos para a mesma turma.
    existingMapByClassId.set(matchedClass.id, {
      council_class_id: matchedClass.id,
      upload_count: nextVersion,
      parsed_data: parsed as unknown as Json,
    });

    // Remove estados persistidos de divergências que já foram resolvidas no mapa novo.
    const existingDivs = await collectSupabasePages(async (from, to) => {
      const { data, error } = await supabaseAdmin
        .from("class_council_monitoring_divergences")
        .select("id, divergence_key")
        .eq("council_id", validCouncilId)
        .eq("council_class_id", matchedClass.id)
        .order("id")
        .range(from, to);
      assertNoError(error);
      return data ?? [];
    });

    const staleIds = existingDivs
      .filter((row) => !newActiveKeySet.has(row.divergence_key))
      .map((row) => row.id);

    for (let i = 0; i < staleIds.length; i += SUPABASE_READ_PAGE_SIZE) {
      const batch = staleIds.slice(i, i + SUPABASE_READ_PAGE_SIZE);
      const { error: deleteError } = await supabaseAdmin
        .from("class_council_monitoring_divergences")
        .delete()
        .in("id", batch);
      assertNoError(deleteError);
    }

    const { error: historyError } = await supabaseAdmin
      .from("class_council_sageal_map_history")
      .insert({
        council_id: validCouncilId,
        council_class_id: matchedClass.id,
        version: nextVersion,
        original_file_name: fileName,
        file_sha256: sha256,
        source_generated_at: parsed.sourceGeneratedAt,
        student_count: parsed.students.length,
        matched_student_count: newComparison.matchedStudents,
        divergent_student_count: newComparison.divergentStudents,
        resolved_divergence_count: resolvedDivergences,
        uploaded_by: actorId,
        uploaded_at: uploadedAt,
      });
    assertNoError(historyError);

    uploadedCount += 1;
    totalResolvedDivergences += resolvedDivergences;
    results.push({
      fileName,
      ok: true,
      classId: matchedClass.id,
      classCode: matchedClass.official_code,
      classDisplayName: matchedClass.display_name,
      version: nextVersion,
      studentCount: parsed.students.length,
      matchedStudents: newComparison.matchedStudents,
      divergentStudents: newComparison.divergentStudents,
      resolvedDivergences,
      warnings: parsed.warnings,
    });
  }

  return {
    uploadedCount,
    failedCount,
    resolvedDivergencesCount: totalResolvedDivergences,
    results,
  };
}

export async function updateMonitoringDivergenceStatus(
  councilId: string,
  input: {
    classId?: unknown;
    divergenceKey?: unknown;
    enrollmentId?: unknown;
    subjectId?: unknown;
    status?: unknown;
  },
  actorId: string,
) {
  const validCouncilId = parseUuid(councilId, "Conselho");
  const validClassId = parseUuid(typeof input.classId === "string" ? input.classId : "", "Turma");
  const divergenceKey = typeof input.divergenceKey === "string" ? input.divergenceKey.trim() : "";
  if (!divergenceKey || divergenceKey.length > 240) {
    throw new CouncilDomainError("Identificador da divergência inválido.");
  }

  const status = input.status as MonitoringDivergenceStatus;
  if (!VALID_DIVERGENCE_STATUSES.has(status)) {
    throw new CouncilDomainError("Estado de divergência inválido.");
  }

  const enrollmentId =
    input.enrollmentId === null || input.enrollmentId === undefined || input.enrollmentId === ""
      ? null
      : parseUuid(typeof input.enrollmentId === "string" ? input.enrollmentId : "", "Matrícula");
  const subjectId =
    input.subjectId === null || input.subjectId === undefined || input.subjectId === ""
      ? null
      : parseUuid(typeof input.subjectId === "string" ? input.subjectId : "", "Componente");

  const { data: councilClass, error: classError } = await supabaseAdmin
    .from("class_council_classes")
    .select("id")
    .eq("id", validClassId)
    .eq("council_id", validCouncilId)
    .maybeSingle();
  assertNoError(classError);
  if (!councilClass) {
    throw new CouncilDomainError("Turma não encontrada neste conselho.", 404, "not_found");
  }

  const now = new Date().toISOString();
  const { data, error } = await supabaseAdmin
    .from("class_council_monitoring_divergences")
    .upsert(
      {
        council_id: validCouncilId,
        council_class_id: validClassId,
        enrollment_id: enrollmentId,
        subject_id: subjectId,
        divergence_key: divergenceKey,
        status,
        updated_by: actorId,
        updated_at: now,
      },
      { onConflict: "council_id,council_class_id,divergence_key" },
    )
    .select("council_class_id, divergence_key, status, updated_at, updated_by")
    .single();
  assertNoError(error);
  if (!data) throw new Error("Não foi possível atualizar o estado da divergência.");

  const names = await loadProfileNames([actorId]);
  return {
    classId: data.council_class_id,
    divergenceKey: data.divergence_key,
    status: data.status as MonitoringDivergenceStatus,
    updatedAt: data.updated_at,
    updatedByName: names.get(actorId) ?? null,
  };
}
