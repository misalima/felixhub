import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { CouncilDomainError } from "@/lib/class-council/validation";
import { collectSupabasePages } from "@/lib/class-council/pagination";
import { normalizeTechnicalText } from "@/lib/class-council/normalize";
import type { Json } from "@/types/database.types";
import {
  assignmentKey,
  classifyClassCode,
  cleanText,
  normalizePersonName,
  subjectKey,
  suggestDisplayNames,
} from "@/lib/teachers/names";
import { parseSigeducTeacherReport } from "@/lib/teachers/parseSigeducReport";
import { buildTeacherTemplate, parseTeacherTemplate, type TemplateSourceRow } from "@/lib/teachers/template";
import {
  buildConfirmationOperations,
  buildTeacherImportPreview,
  computeCouncilEffects,
  councilLabel,
  incomingFromSigeduc,
  incomingFromTemplate,
  OPEN_COUNCIL_STATUSES,
  type CouncilEffect,
  type ImportChoices,
  type RegistryState,
  type TeacherImportPreview,
} from "@/lib/teachers/preview";
import type { ParseIssue } from "@/lib/teachers/types";

const MAX_FILE_BYTES = 25 * 1024 * 1024;

function assertNoError(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

export function parseSchoolYear(value: unknown): number {
  const year = Number(value);
  if (!Number.isInteger(year) || year < 2020 || year > 2100) {
    throw new CouncilDomainError("Informe um ano letivo válido.");
  }
  return year;
}

export async function loadRegistryState(schoolYear: number): Promise<RegistryState> {
  const [teachers, assignments, councils, versionResult] = await Promise.all([
    collectSupabasePages(async (from, to) => {
      const { data, error } = await supabaseAdmin
        .from("teachers")
        .select("id, full_name, normalized_name, display_name")
        .order("full_name")
        .range(from, to);
      assertNoError(error);
      return data ?? [];
    }),
    collectSupabasePages(async (from, to) => {
      const { data, error } = await supabaseAdmin
        .from("teacher_assignments")
        .select("id, class_official_code, subject_normalized_name, subject_display_name, teacher_id, source, component_status")
        .eq("school_year", schoolYear)
        .order("class_official_code")
        .order("subject_normalized_name")
        .range(from, to);
      assertNoError(error);
      return data ?? [];
    }),
    supabaseAdmin
      .from("class_councils")
      .select("id, school_year, term, council_kind, status, archived_at")
      .eq("school_year", schoolYear)
      .is("archived_at", null),
    supabaseAdmin.rpc("current_teacher_assignment_version", { p_school_year: schoolYear }),
  ]);
  assertNoError(councils.error);
  assertNoError(versionResult.error);

  const councilRows = councils.data ?? [];
  const councilById = new Map(councilRows.map((council) => [council.id, council]));
  const councilIds = councilRows.map((council) => council.id);

  const classes = councilIds.length
    ? await collectSupabasePages(async (from, to) => {
        const { data, error } = await supabaseAdmin
          .from("class_council_classes")
          .select("id, council_id, official_code, display_name")
          .in("council_id", councilIds)
          .order("id")
          .range(from, to);
        assertNoError(error);
        return data ?? [];
      })
    : [];
  const classById = new Map(classes.map((item) => [item.id, item]));
  const classIds = classes.map((item) => item.id);

  const subjects = classIds.length
    ? await collectSupabasePages(async (from, to) => {
        const { data, error } = await supabaseAdmin
          .from("class_council_subjects")
          .select("id, council_class_id, normalized_name, display_name, teacher_name, teacher_source, teacher_id")
          .in("council_class_id", classIds)
          .order("id")
          .range(from, to);
        assertNoError(error);
        return data ?? [];
      })
    : [];

  return {
    schoolYear,
    version: Number(versionResult.data ?? 1),
    teachers: teachers.map((teacher) => ({
      id: teacher.id,
      fullName: teacher.full_name,
      normalizedName: teacher.normalized_name,
      displayName: teacher.display_name,
    })),
    assignments: assignments.map((assignment) => ({
      id: assignment.id,
      classCode: assignment.class_official_code,
      subjectNormalizedName: assignment.subject_normalized_name,
      subjectDisplayName: assignment.subject_display_name,
      teacherId: assignment.teacher_id,
      source: assignment.source as "sigeduc" | "template" | "manual",
      componentStatus: assignment.component_status,
    })),
    subjects: subjects.flatMap((subject) => {
      const councilClass = classById.get(subject.council_class_id);
      const council = councilClass ? councilById.get(councilClass.council_id) : undefined;
      if (!councilClass || !council) return [];
      return [{
        subjectId: subject.id,
        councilId: council.id,
        councilLabel: councilLabel(council.term, council.council_kind),
        councilStatus: council.status,
        councilKind: council.council_kind,
        councilOpen: OPEN_COUNCIL_STATUSES.includes(council.status),
        councilCompleted: council.status === "completed",
        classCode: normalizeTechnicalText(councilClass.official_code),
        className: councilClass.display_name,
        subjectNormalizedName: subject.normalized_name,
        subjectDisplayName: subject.display_name,
        teacherName: subject.teacher_name,
        teacherSource: (subject.teacher_source as "manual" | "assignment" | null) ?? null,
        teacherId: subject.teacher_id,
      }];
    }),
  };
}

function publicPreview(preview: TeacherImportPreview, importId: string) {
  const { state, ...rest } = preview;
  void state;
  return { importId, ...rest };
}

export type TeacherImportPreviewResponse = ReturnType<typeof publicPreview>;

export async function createTeacherImportPreview(input: {
  schoolYear: number;
  source: "sigeduc" | "template";
  file: File;
  actorId: string;
}): Promise<TeacherImportPreviewResponse> {
  const { file, schoolYear, source } = input;
  if (file.size <= 0) throw new CouncilDomainError("O arquivo está vazio.");
  if (file.size > MAX_FILE_BYTES) throw new CouncilDomainError("O arquivo deve ter no máximo 25 MiB.", 413, "file_too_large");
  const buffer = Buffer.from(await file.arrayBuffer());
  const state = await loadRegistryState(schoolYear);

  let preview: TeacherImportPreview;
  if (source === "sigeduc") {
    const report = await parseSigeducTeacherReport(buffer, schoolYear);
    preview = buildTeacherImportPreview({
      state,
      source,
      fileFormat: report.format,
      fileName: file.name,
      incoming: incomingFromSigeduc(report.rows),
      issues: report.issues,
      readingRows: report.rows,
    });
  } else {
    if (buffer[0] !== 0x50 || buffer[1] !== 0x4b || !file.name.toLocaleLowerCase("pt-BR").endsWith(".xlsx")) {
      throw new CouncilDomainError("Envie a planilha modelo no formato .xlsx.", 415, "invalid_extension");
    }
    const template = await parseTeacherTemplate(buffer, schoolYear);
    preview = buildTeacherImportPreview({
      state,
      source,
      fileFormat: "xlsx",
      fileName: file.name,
      incoming: incomingFromTemplate(template.rows),
      issues: template.issues,
      readingRows: [],
    });
  }

  const { data, error } = await supabaseAdmin
    .from("teacher_assignment_imports")
    .insert({
      school_year: schoolYear,
      source,
      file_format: preview.fileFormat,
      original_file_name: file.name.slice(0, 255),
      status: "preview",
      base_version: state.version,
      blocking_error_count: preview.blockingErrorCount,
      summary: {
        assignments: preview.assignments.length,
        removals: preview.removals.length,
        ignored: preview.ignored,
        reading: { rows: preview.reading.rows, classes: preview.reading.classes, byStatus: preview.reading.byStatus },
      } as unknown as Json,
      preview: preview as unknown as Json,
      created_by: input.actorId,
    })
    .select("id")
    .single();
  assertNoError(error);
  if (!data) throw new Error("Não foi possível salvar a prévia.");
  return publicPreview(preview, data.id);
}

function mapRpcError(error: { message: string }) {
  const message = error.message;
  if (message.includes("STALE_PREVIEW")) {
    return new CouncilDomainError("Os dados da lotação ou dos professores dos conselhos mudaram depois desta prévia. Gere uma nova prévia antes de confirmar.", 409, "stale_import_preview");
  }
  if (message.includes("IMPORT_ALREADY_CONFIRMED")) {
    return new CouncilDomainError("Esta importação já foi confirmada.", 409, "import_already_confirmed");
  }
  if (message.includes("IMPORT_NOT_FOUND")) return new CouncilDomainError("Prévia não encontrada.", 404, "not_found");
  if (message.includes("IMPORT_HAS_BLOCKING_ERRORS")) return new CouncilDomainError("A confirmação foi bloqueada porque o arquivo contém erros.", 409, "blocking_import_errors");
  if (message.includes("IMPORT_NOT_PENDING")) return new CouncilDomainError("Esta prévia não está mais disponível.", 409, "invalid_import_state");
  return new Error(message);
}

export async function confirmTeacherImport(importId: string, choices: ImportChoices, actorId: string) {
  const { data: record, error } = await supabaseAdmin
    .from("teacher_assignment_imports")
    .select("id, status, blocking_error_count, preview, school_year")
    .eq("id", importId)
    .maybeSingle();
  assertNoError(error);
  if (!record) throw new CouncilDomainError("Prévia não encontrada.", 404, "not_found");
  if (record.status === "confirmed") throw new CouncilDomainError("Esta importação já foi confirmada.", 409, "import_already_confirmed");
  if (record.blocking_error_count > 0) throw new CouncilDomainError("A confirmação foi bloqueada porque o arquivo contém erros.", 409, "blocking_import_errors");

  const preview = record.preview as unknown as TeacherImportPreview;
  const { operations, errors } = buildConfirmationOperations(preview, choices ?? {});
  if (errors.length) throw new CouncilDomainError(errors[0], 400, "invalid_choices");

  const { data, error: rpcError } = await supabaseAdmin.rpc("confirm_teacher_assignment_import", {
    p_import_id: importId,
    p_actor_id: actorId,
    p_operations: operations as unknown as Json,
  });
  if (rpcError) throw mapRpcError(rpcError);
  return { confirmed: true, schoolYear: record.school_year, result: data };
}

export async function getTeacherImportPreview(importId: string) {
  const { data, error } = await supabaseAdmin
    .from("teacher_assignment_imports")
    .select("id, status, preview")
    .eq("id", importId)
    .maybeSingle();
  assertNoError(error);
  if (!data) throw new CouncilDomainError("Prévia não encontrada.", 404, "not_found");
  return { status: data.status, ...publicPreview(data.preview as unknown as TeacherImportPreview, data.id) };
}

export async function discardTeacherImport(importId: string) {
  const { error } = await supabaseAdmin
    .from("teacher_assignment_imports")
    .update({ status: "discarded" })
    .eq("id", importId)
    .eq("status", "preview");
  assertNoError(error);
  return { discarded: true };
}

export async function getTeacherRegistry(schoolYear: number) {
  const state = await loadRegistryState(schoolYear);
  const teacherById = new Map(state.teachers.map((teacher) => [teacher.id, teacher]));

  const rows = new Map<string, {
    key: string;
    classCode: string;
    className: string;
    subject: string;
    subjectNormalizedName: string;
    teacherId: string | null;
    teacherName: string | null;
    source: string | null;
    inCouncils: boolean;
    manualCouncilTeachers: Array<{ councilLabel: string; teacherName: string }>;
  }>();

  for (const subject of state.subjects) {
    if (classifyClassCode(subject.classCode) !== "regular") continue;
    const key = assignmentKey(subject.classCode, subject.subjectNormalizedName);
    if (!rows.has(key)) {
      rows.set(key, {
        key,
        classCode: subject.classCode,
        className: subject.className,
        subject: subject.subjectDisplayName,
        subjectNormalizedName: subject.subjectNormalizedName,
        teacherId: null,
        teacherName: null,
        source: null,
        inCouncils: true,
        manualCouncilTeachers: [],
      });
    }
  }
  for (const assignment of state.assignments) {
    const key = assignmentKey(assignment.classCode, assignment.subjectNormalizedName);
    const row = rows.get(key) ?? {
      key,
      classCode: assignment.classCode,
      className: state.subjects.find((subject) => subject.classCode === assignment.classCode)?.className ?? assignment.classCode,
      subject: assignment.subjectDisplayName,
      subjectNormalizedName: assignment.subjectNormalizedName,
      teacherId: null,
      teacherName: null,
      source: null,
      inCouncils: false,
      manualCouncilTeachers: [],
    };
    row.teacherId = assignment.teacherId;
    row.teacherName = teacherById.get(assignment.teacherId)?.displayName ?? null;
    row.source = assignment.source;
    rows.set(key, row);
  }

  for (const subject of state.subjects) {
    if (!subject.councilOpen || classifyClassCode(subject.classCode) !== "regular") continue;
    const current = subject.teacherName?.trim();
    if (!current || subject.teacherSource === "assignment") continue;
    const row = rows.get(assignmentKey(subject.classCode, subject.subjectNormalizedName));
    if (!row) continue;
    if (row.manualCouncilTeachers.some((item) => item.councilLabel === subject.councilLabel && item.teacherName === current)) continue;
    row.manualCouncilTeachers.push({ councilLabel: subject.councilLabel, teacherName: current });
  }

  const { data: imports, error } = await supabaseAdmin
    .from("teacher_assignment_imports")
    .select("id, source, file_format, original_file_name, status, created_at, confirmed_at")
    .eq("school_year", schoolYear)
    .order("created_at", { ascending: false })
    .limit(10);
  assertNoError(error);

  const { data: years } = await supabaseAdmin.from("class_councils").select("school_year");
  const { data: assignmentYears } = await supabaseAdmin.from("teacher_assignments").select("school_year");
  const availableYears = [...new Set([
    schoolYear,
    new Date().getFullYear(),
    ...(years ?? []).map((item) => item.school_year),
    ...(assignmentYears ?? []).map((item) => item.school_year),
  ])].sort((a, b) => b - a);

  const completedEffects = completedCouncilDifferences(state);

  return {
    schoolYear,
    version: state.version,
    availableYears,
    teachers: state.teachers.map((teacher) => ({
      ...teacher,
      assignmentCount: state.assignments.filter((assignment) => assignment.teacherId === teacher.id).length,
    })),
    assignments: [...rows.values()].sort((a, b) => a.classCode.localeCompare(b.classCode) || a.subject.localeCompare(b.subject, "pt-BR")),
    imports: imports ?? [],
    completedCouncils: completedEffects,
    councilTeacherDifferences: councilDifferences(state),
  };
}

function centralPreviewLike(state: RegistryState) {
  return {
    state: { teachers: state.teachers, assignments: state.assignments, subjects: state.subjects },
    assignments: [],
    removals: [],
    duplicates: [],
    unknownClasses: [],
    teachers: state.teachers.map((teacher) => ({
      key: teacher.id,
      id: teacher.id,
      fullName: teacher.fullName,
      normalizedName: teacher.normalizedName,
      displayName: teacher.displayName,
      isNew: false,
    })),
    source: "sigeduc" as const,
  };
}

function completedCouncilDifferences(state: RegistryState) {
  const effects = computeCouncilEffects(centralPreviewLike(state), {}).completed;
  const councils = new Map<string, { councilId: string; councilLabel: string; effects: CouncilEffect[] }>();
  for (const effect of effects) {
    const entry = councils.get(effect.councilId) ?? { councilId: effect.councilId, councilLabel: effect.councilLabel, effects: [] };
    entry.effects.push(effect);
    councils.set(effect.councilId, entry);
  }
  return [...councils.values()];
}

function councilDifferences(state: RegistryState) {
  return computeCouncilEffects(centralPreviewLike(state), {}).open.length;
}

export async function generateTeacherTemplate(schoolYear: number): Promise<Buffer> {
  const state = await loadRegistryState(schoolYear);
  const registry = await getTeacherRegistry(schoolYear);
  const rows: TemplateSourceRow[] = registry.assignments
    .filter((row) => row.inCouncils || row.teacherId)
    .map((row) => ({
      schoolYear,
      classCode: row.classCode,
      className: row.className,
      subject: row.subject,
      teacher: row.teacherName ?? "",
    }));
  void state;
  return buildTeacherTemplate(rows, schoolYear);
}

async function applyChanges(schoolYear: number, expectedVersion: number | null, actorId: string, operations: unknown) {
  const { data, error } = await supabaseAdmin.rpc("apply_teacher_registry_changes", {
    p_school_year: schoolYear,
    p_expected_version: expectedVersion as number,
    p_actor_id: actorId,
    p_operations: operations as Json,
  });
  if (error) throw mapRpcError(error);
  return data;
}

export async function updateTeacherDisplayName(teacherId: string, displayName: unknown, schoolYear: number, expectedVersion: number | null, actorId: string) {
  const name = cleanText(displayName);
  if (!name) throw new CouncilDomainError("Informe o nome de exibição.");
  if (name.length > 200) throw new CouncilDomainError("O nome de exibição ultrapassa 200 caracteres.");
  return applyChanges(schoolYear, expectedVersion, actorId, {
    teachers: [{ key: teacherId, id: teacherId, displayName: name }],
  });
}

export async function updateManualAssignment(input: {
  schoolYear: number;
  classCode: string;
  subjectNormalizedName: string;
  subjectDisplayName: string;
  teacherName: unknown;
  remove?: boolean;
  expectedVersion: number | null;
  overwriteManual: boolean;
  actorId: string;
}) {
  const state = await loadRegistryState(input.schoolYear);
  const classCode = normalizeTechnicalText(input.classCode);
  const subjectNormalizedName = subjectKey(input.subjectNormalizedName);
  const key = assignmentKey(classCode, subjectNormalizedName);
  const teacherName = cleanText(input.teacherName);

  const operations: {
    teachers: Array<Record<string, unknown>>;
    assignments: Array<Record<string, unknown>>;
    subjectUpdates: Array<Record<string, unknown>>;
  } = { teachers: [], assignments: [], subjectUpdates: [] };

  let teacherKey: string | null = null;
  let displayName: string | null = null;

  if (input.remove || !teacherName) {
    operations.assignments.push({ classCode, subjectNormalizedName, remove: true });
  } else {
    const normalized = normalizePersonName(teacherName);
    const existing = state.teachers.find((teacher) => normalizePersonName(teacher.displayName) === normalized)
      ?? state.teachers.find((teacher) => teacher.normalizedName === normalized);
    if (existing) {
      teacherKey = existing.id;
      displayName = existing.displayName;
    } else {
      teacherKey = `new:${normalized}`;
      displayName = suggestDisplayNames([teacherName], state.teachers.map((teacher) => teacher.displayName)).get(normalized) ?? teacherName;
      operations.teachers.push({ key: teacherKey, id: null, fullName: teacherName, normalizedName: normalized, displayName });
    }
    operations.assignments.push({
      classCode,
      subjectNormalizedName,
      subjectDisplayName: input.subjectDisplayName || subjectNormalizedName,
      teacherKey,
      source: "manual",
    });
  }

  for (const subject of state.subjects) {
    if (!subject.councilOpen) continue;
    if (assignmentKey(subject.classCode, subject.subjectNormalizedName) !== key) continue;
    const current = subject.teacherName?.trim() || null;
    const manual = Boolean(current) && subject.teacherSource !== "assignment";
    if (manual && (!input.overwriteManual || (displayName && normalizePersonName(current) === normalizePersonName(displayName)))) continue;
    if (!displayName) {
      if (!current) continue;
      operations.subjectUpdates.push({ subjectId: subject.subjectId, teacherName: null, teacherKey: null, source: null, allowCompleted: false });
      continue;
    }
    if (current && normalizePersonName(current) === normalizePersonName(displayName) && subject.teacherSource === "assignment") continue;
    operations.subjectUpdates.push({
      subjectId: subject.subjectId,
      teacherName: displayName,
      teacherKey,
      source: "assignment",
      allowCompleted: false,
    });
  }

  return applyChanges(input.schoolYear, input.expectedVersion, input.actorId, operations);
}

export async function applyToCompletedCouncils(input: {
  schoolYear: number;
  councilIds: string[];
  overwriteManualSubjectIds: string[];
  expectedVersion: number | null;
  actorId: string;
}) {
  const state = await loadRegistryState(input.schoolYear);
  const selected = new Set(input.councilIds);
  const overwrite = new Set(input.overwriteManualSubjectIds);
  const effects = computeCouncilEffects(centralPreviewLike(state), {}).completed.filter((effect) => selected.has(effect.councilId));
  const subjectUpdates = effects
    .filter((effect) => (effect.kind !== "manual_conflict" && effect.kind !== "clear_manual_conflict") || overwrite.has(effect.subjectId))
    .map((effect) => ({
      subjectId: effect.subjectId,
      teacherName: effect.nextTeacher,
      teacherKey: effect.nextTeacherKey,
      source: effect.nextTeacher ? "assignment" : null,
      allowCompleted: true,
    }));
  if (!subjectUpdates.length) return { changed: 0 };
  return applyChanges(input.schoolYear, input.expectedVersion, input.actorId, { subjectUpdates });
}

export async function listTeacherDisplayNames(): Promise<string[]> {
  const { data, error } = await supabaseAdmin
    .from("teachers")
    .select("display_name")
    .eq("is_active", true)
    .order("display_name");
  assertNoError(error);
  return [...new Set((data ?? []).map((teacher) => teacher.display_name))];
}

export async function applyAssignmentsAfterPerformanceImport(councilId: string) {
  const { error } = await supabaseAdmin.rpc("apply_teacher_assignments_to_council", { p_council_id: councilId });
  if (error) console.error("Falha ao aplicar a lotação de professores ao conselho:", error.message);
}

export type { ParseIssue };
