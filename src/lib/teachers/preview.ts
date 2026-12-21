import { normalizeTechnicalText } from "@/lib/class-council/normalize";
import {
  assignmentKey,
  classifyClassCode,
  cleanText,
  normalizePersonName,
  subjectKey,
  suggestDisplayNames,
} from "./names";
import type { ClassKind, ParseIssue, TeacherAssignmentRow, TemplateRow } from "./types";

export const OPEN_COUNCIL_STATUSES = ["draft", "preparation", "in_progress", "reopened"];

export type RegistryTeacher = {
  id: string;
  fullName: string;
  normalizedName: string;
  displayName: string;
};

export type RegistryAssignment = {
  id: string;
  classCode: string;
  subjectNormalizedName: string;
  subjectDisplayName: string;
  teacherId: string;
  source: "sigeduc" | "template" | "manual";
  componentStatus: string | null;
};

export type CouncilSubjectState = {
  subjectId: string;
  councilId: string;
  councilLabel: string;
  councilStatus: string;
  councilKind: string;
  councilOpen: boolean;
  councilCompleted: boolean;
  classCode: string;
  className: string;
  subjectNormalizedName: string;
  subjectDisplayName: string;
  teacherName: string | null;
  teacherSource: "manual" | "assignment" | null;
  teacherId: string | null;
};

export type RegistryState = {
  schoolYear: number;
  version: number;
  teachers: RegistryTeacher[];
  assignments: RegistryAssignment[];
  subjects: CouncilSubjectState[];
};

export type IncomingAssignment = {
  key: string;
  classCode: string;
  classKind: ClassKind;
  subject: string;
  subjectNormalizedName: string;
  teacherName: string | null;
  action: "assign" | "missing" | "remove" | "blank";
  componentStatus: string | null;
  workload: number | null;
  allocatedOn: string | null;
  line: number;
};

export type PreviewTeacher = {
  key: string;
  id: string | null;
  fullName: string;
  normalizedName: string;
  displayName: string;
  isNew: boolean;
};

export type AssignmentChangeKind = "new" | "same" | "changed" | "manual_conflict";

export type PreviewAssignment = {
  key: string;
  classCode: string;
  className: string;
  subject: string;
  subjectNormalizedName: string;
  kind: AssignmentChangeKind;
  currentTeacher: string | null;
  currentSource: string | null;
  teacherKey: string;
  teacherName: string;
  componentStatus: string | null;
  workload: number | null;
  allocatedOn: string | null;
  unmatchedSubject: boolean;
};

export type PreviewRemoval = {
  key: string;
  classCode: string;
  className: string;
  subject: string;
  subjectNormalizedName: string;
  currentTeacher: string;
  currentSource: string;
  reason: "missing" | "not_informed" | "excluded" | "template_remove";
};

export type PreviewDuplicate = {
  key: string;
  classCode: string;
  subject: string;
  options: Array<{ teacherKey: string; teacherName: string }>;
};

export type CouncilEffect = {
  subjectId: string;
  councilId: string;
  councilLabel: string;
  classCode: string;
  className: string;
  subject: string;
  currentTeacher: string | null;
  nextTeacher: string | null;
  nextTeacherKey: string | null;
  kind: "fill" | "update" | "manual_conflict" | "clear" | "clear_manual_conflict";
  assignmentKey: string;
};

export type TeacherImportPreview = {
  schoolYear: number;
  source: "sigeduc" | "template";
  fileFormat: "pdf" | "xls_html" | "xlsx";
  fileName: string;
  version: number;
  issues: ParseIssue[];
  blockingErrorCount: number;
  teachers: PreviewTeacher[];
  assignments: PreviewAssignment[];
  removals: PreviewRemoval[];
  duplicates: PreviewDuplicate[];
  unknownClasses: Array<{ classCode: string; rows: number }>;
  ignored: {
    partialProgression: number;
    eja: number;
    excluded: number;
    notInformed: number;
    blank: number;
  };
  reading: {
    rows: number;
    classes: number;
    byStatus: Record<string, number>;
    components: string[];
  };
  councilEffects: CouncilEffect[];
  completedCouncilEffects: CouncilEffect[];
  unmatchedSubjects: Array<{ classCode: string; subject: string }>;
  state: {
    teachers: RegistryTeacher[];
    assignments: RegistryAssignment[];
    subjects: CouncilSubjectState[];
  };
};

export type ImportChoices = {
  displayNames?: Record<string, string>;
  overwriteCentralManual?: string[];
  overwriteCouncilManual?: string[];
  removals?: string[];
  duplicateChoices?: Record<string, string>;
  includeUnknownClasses?: string[];
};

function sameName(a: string | null | undefined, b: string | null | undefined) {
  return normalizePersonName(a) === normalizePersonName(b);
}

export function councilLabel(term: number, kind: string) {
  return kind === "final" ? "Conselho final" : `${term}º bimestre`;
}

export function incomingFromSigeduc(rows: TeacherAssignmentRow[]): IncomingAssignment[] {
  return rows.map((row) => {
    const excluded = row.situacao === "EXCLUÍDA";
    return {
      key: assignmentKey(row.turma, row.componente),
      classCode: normalizeTechnicalText(row.turma),
      classKind: classifyClassCode(row.turma),
      subject: row.componente,
      subjectNormalizedName: subjectKey(row.componente),
      teacherName: excluded ? null : row.professor,
      action: excluded || !row.professor ? "missing" : "assign",
      componentStatus: excluded ? null : row.situacao,
      workload: row.ch,
      allocatedOn: row.alocadoEm,
      line: row.line,
      excluded,
    } as IncomingAssignment & { excluded: boolean };
  });
}

export function incomingFromTemplate(rows: TemplateRow[]): IncomingAssignment[] {
  return rows.map((row) => ({
    key: assignmentKey(row.classCode, row.subject),
    classCode: normalizeTechnicalText(row.classCode),
    classKind: classifyClassCode(row.classCode),
    subject: row.subject,
    subjectNormalizedName: subjectKey(row.subject),
    teacherName: row.action === "assign" ? row.teacher : null,
    action: row.action === "assign" ? "assign" : row.action === "remove" ? "remove" : "blank",
    componentStatus: null,
    workload: null,
    allocatedOn: null,
    line: row.rowNumber,
  }));
}

function classNameFor(state: RegistryState, classCode: string) {
  return state.subjects.find((subject) => subject.classCode === classCode)?.className ?? classCode;
}

export function buildTeacherImportPreview(input: {
  state: RegistryState;
  source: "sigeduc" | "template";
  fileFormat: TeacherImportPreview["fileFormat"];
  fileName: string;
  incoming: IncomingAssignment[];
  issues: ParseIssue[];
  readingRows: TeacherAssignmentRow[];
}): TeacherImportPreview {
  const { state, source } = input;
  const issues = [...input.issues];
  const teacherById = new Map(state.teachers.map((teacher) => [teacher.id, teacher]));
  const previewTeachers = new Map<string, PreviewTeacher>();

  const resolveTeacher = (name: string): PreviewTeacher => {
    const normalized = normalizePersonName(name);
    const existing = source === "template"
      ? state.teachers.find((teacher) => normalizePersonName(teacher.displayName) === normalized)
        ?? state.teachers.find((teacher) => teacher.normalizedName === normalized)
      : state.teachers.find((teacher) => teacher.normalizedName === normalized);
    if (source === "template") {
      const displayMatches = state.teachers.filter((teacher) => normalizePersonName(teacher.displayName) === normalized);
      if (displayMatches.length > 1 && !state.teachers.some((teacher) => teacher.normalizedName === normalized)) {
        issues.push({ severity: "error", code: "AMBIGUOUS_TEACHER", message: `O nome "${name}" corresponde a mais de um professor cadastrado. Use o nome completo.` });
      }
    }
    const key = existing ? existing.id : `new:${normalized}`;
    const current = previewTeachers.get(key);
    if (current) return current;
    const teacher: PreviewTeacher = existing
      ? { key, id: existing.id, fullName: existing.fullName, normalizedName: existing.normalizedName, displayName: existing.displayName, isNew: false }
      : { key, id: null, fullName: cleanText(name), normalizedName: normalized, displayName: "", isNew: true };
    previewTeachers.set(key, teacher);
    return teacher;
  };

  const ignored = { partialProgression: 0, eja: 0, excluded: 0, notInformed: 0, blank: 0 };
  const unknown = new Map<string, number>();
  const scoped: IncomingAssignment[] = [];

  for (const row of input.incoming) {
    if (row.classKind === "partial_progression") {
      ignored.partialProgression += 1;
      continue;
    }
    if (row.classKind === "eja") {
      ignored.eja += 1;
      continue;
    }
    if (row.classKind === "unknown_regular") {
      unknown.set(row.classCode, (unknown.get(row.classCode) ?? 0) + 1);
    }
    if ((row as IncomingAssignment & { excluded?: boolean }).excluded) {
      ignored.excluded += 1;
    }
    if (row.action === "blank") ignored.blank += 1;
    scoped.push(row);
  }

  const existingByKey = new Map(state.assignments.map((assignment) => [assignmentKey(assignment.classCode, assignment.subjectNormalizedName), assignment]));
  const grouped = new Map<string, IncomingAssignment[]>();
  for (const row of scoped) {
    if (row.action === "blank") continue;
    grouped.set(row.key, [...(grouped.get(row.key) ?? []), row]);
  }

  const assignments: PreviewAssignment[] = [];
  const removals: PreviewRemoval[] = [];
  const duplicates: PreviewDuplicate[] = [];
  const seenKeys = new Set<string>();

  const subjectExists = (classCode: string, normalized: string) =>
    state.subjects.some((subject) => subject.classCode === classCode && subject.subjectNormalizedName === normalized);
  const classExists = (classCode: string) => state.subjects.some((subject) => subject.classCode === classCode);

  for (const [key, rows] of grouped) {
    seenKeys.add(key);
    const first = rows[0];
    const existing = existingByKey.get(key);
    const assigned = rows.filter((row) => row.action === "assign" && row.teacherName);
    const explicitRemoval = rows.some((row) => row.action === "remove");

    if (!assigned.length) {
      if (existing && (source === "sigeduc" || explicitRemoval)) {
        const teacher = teacherById.get(existing.teacherId);
        const excluded = rows.some((row) => (row as IncomingAssignment & { excluded?: boolean }).excluded);
        removals.push({
          key,
          classCode: first.classCode,
          className: classNameFor(state, first.classCode),
          subject: existing.subjectDisplayName,
          subjectNormalizedName: existing.subjectNormalizedName,
          currentTeacher: teacher?.displayName ?? "",
          currentSource: existing.source,
          reason: explicitRemoval ? "template_remove" : excluded ? "excluded" : "not_informed",
        });
      } else if (source === "sigeduc" && !rows.some((row) => (row as IncomingAssignment & { excluded?: boolean }).excluded)) {
        ignored.notInformed += rows.length;
      }
      continue;
    }

    const distinct = new Map<string, PreviewTeacher>();
    for (const row of assigned) {
      const teacher = resolveTeacher(row.teacherName!);
      distinct.set(teacher.key, teacher);
    }
    if (distinct.size > 1) {
      duplicates.push({
        key,
        classCode: first.classCode,
        subject: first.subject,
        options: [...distinct.values()].map((teacher) => ({ teacherKey: teacher.key, teacherName: teacher.fullName })),
      });
    }
    const chosen = [...distinct.values()][0];
    const row = assigned.find((item) => normalizePersonName(item.teacherName) === chosen.normalizedName || source === "template") ?? assigned[0];
    const currentTeacher = existing ? teacherById.get(existing.teacherId) : undefined;
    let kind: AssignmentChangeKind = "new";
    if (existing && currentTeacher) {
      if (currentTeacher.id === chosen.id) kind = "same";
      else if (existing.source === "manual") kind = "manual_conflict";
      else kind = "changed";
    }
    const unmatchedSubject = classExists(first.classCode) && !subjectExists(first.classCode, first.subjectNormalizedName);
    assignments.push({
      key,
      classCode: first.classCode,
      className: classNameFor(state, first.classCode),
      subject: first.subject,
      subjectNormalizedName: first.subjectNormalizedName,
      kind,
      currentTeacher: currentTeacher?.displayName ?? null,
      currentSource: existing?.source ?? null,
      teacherKey: chosen.key,
      teacherName: chosen.fullName,
      componentStatus: row.componentStatus,
      workload: row.workload,
      allocatedOn: row.allocatedOn,
      unmatchedSubject,
    });
  }

  if (source === "sigeduc") {
    for (const existing of state.assignments) {
      const key = assignmentKey(existing.classCode, existing.subjectNormalizedName);
      if (seenKeys.has(key)) continue;
      if (classifyClassCode(existing.classCode) !== "regular" && classifyClassCode(existing.classCode) !== "unknown_regular") continue;
      const teacher = teacherById.get(existing.teacherId);
      removals.push({
        key,
        classCode: existing.classCode,
        className: classNameFor(state, existing.classCode),
        subject: existing.subjectDisplayName,
        subjectNormalizedName: existing.subjectNormalizedName,
        currentTeacher: teacher?.displayName ?? "",
        currentSource: existing.source,
        reason: "missing",
      });
    }
  }

  if (source === "template") {
    for (const row of scoped) {
      if (row.classKind === "unknown_regular") continue;
      if (classExists(row.classCode) && !subjectExists(row.classCode, row.subjectNormalizedName)) {
        issues.push({
          severity: "error",
          code: "TEMPLATE_SUBJECT_UNKNOWN",
          message: `Linha ${row.line}: a disciplina "${row.subject}" não existe na turma ${row.classCode}.`,
          line: row.line,
        });
      }
      if (state.subjects.length && !classExists(row.classCode) && row.classKind === "regular") {
        issues.push({
          severity: "warning",
          code: "TEMPLATE_CLASS_UNKNOWN",
          message: `Linha ${row.line}: a turma ${row.classCode} não está nos conselhos de ${state.schoolYear}.`,
          line: row.line,
        });
      }
    }
    const templateKeys = new Map<string, Set<string>>();
    for (const row of scoped.filter((item) => item.action === "assign")) {
      const set = templateKeys.get(row.key) ?? new Set<string>();
      set.add(normalizePersonName(row.teacherName));
      templateKeys.set(row.key, set);
    }
    for (const [key, names] of templateKeys) {
      if (names.size > 1 && !duplicates.some((duplicate) => duplicate.key === key)) {
        issues.push({ severity: "error", code: "TEMPLATE_DUPLICATE", message: `A planilha repete ${key.replace("::", " / ")} com professores diferentes.` });
      }
    }
  }

  const newTeachers = [...previewTeachers.values()].filter((teacher) => teacher.isNew);
  const suggestions = suggestDisplayNames(
    [...newTeachers.map((teacher) => teacher.fullName), ...state.teachers.map((teacher) => teacher.fullName)],
    state.teachers.map((teacher) => teacher.displayName),
  );
  for (const teacher of newTeachers) {
    teacher.displayName = suggestions.get(teacher.normalizedName) ?? teacher.fullName;
  }

  const byStatus: Record<string, number> = {};
  for (const row of input.readingRows) byStatus[row.situacao] = (byStatus[row.situacao] ?? 0) + 1;

  const preview: TeacherImportPreview = {
    schoolYear: state.schoolYear,
    source,
    fileFormat: input.fileFormat,
    fileName: input.fileName,
    version: state.version,
    issues,
    blockingErrorCount: issues.filter((issue) => issue.severity === "error").length,
    teachers: [...previewTeachers.values()].sort((a, b) => a.fullName.localeCompare(b.fullName, "pt-BR")),
    assignments: assignments.sort(compareAssignment),
    removals: removals.sort(compareAssignment),
    duplicates,
    unknownClasses: [...unknown.entries()].map(([classCode, rows]) => ({ classCode, rows })),
    ignored,
    reading: {
      rows: source === "sigeduc" ? input.readingRows.length : input.incoming.length,
      classes: new Set((source === "sigeduc" ? input.readingRows.map((row) => row.turma) : input.incoming.map((row) => row.classCode))).size,
      byStatus,
      components: [...new Set((source === "sigeduc" ? input.readingRows.map((row) => row.componente) : input.incoming.map((row) => row.subject)))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    },
    councilEffects: [],
    completedCouncilEffects: [],
    unmatchedSubjects: assignments.filter((assignment) => assignment.unmatchedSubject).map((assignment) => ({ classCode: assignment.classCode, subject: assignment.subject })),
    state: { teachers: state.teachers, assignments: state.assignments, subjects: state.subjects },
  };

  const effects = computeCouncilEffects(preview, {});
  preview.councilEffects = effects.open;
  preview.completedCouncilEffects = effects.completed;
  return preview;
}

function compareAssignment(a: { classCode: string; subject: string }, b: { classCode: string; subject: string }) {
  return a.classCode.localeCompare(b.classCode) || a.subject.localeCompare(b.subject, "pt-BR");
}

export type FinalAssignment = {
  key: string;
  classCode: string;
  subjectNormalizedName: string;
  subjectDisplayName: string;
  teacherKey: string | null;
  source: "sigeduc" | "template" | "manual";
  componentStatus: string | null;
  workload: number | null;
  allocatedOn: string | null;
  removed: boolean;
};

/** Resultado da lotação central depois de aplicar as escolhas da prévia. */
export function resolveFinalAssignments(preview: TeacherImportPreview, choices: ImportChoices): {
  assignments: FinalAssignment[];
  teachers: PreviewTeacher[];
  errors: string[];
} {
  const errors: string[] = [];
  const overwriteCentral = new Set(choices.overwriteCentralManual ?? []);
  const includeUnknown = new Set((choices.includeUnknownClasses ?? []).map((code) => normalizeTechnicalText(code)));
  const unknownCodes = new Set(preview.unknownClasses.map((item) => item.classCode));
  const removalChoices = new Set(choices.removals ?? []);
  const teachers = preview.teachers.map((teacher) => {
    const chosen = choices.displayNames?.[teacher.key];
    if (chosen === undefined) return teacher;
    const displayName = cleanText(chosen);
    if (!displayName) errors.push(`Informe o nome de exibição de ${teacher.fullName}.`);
    if (displayName.length > 200) errors.push(`O nome de exibição de ${teacher.fullName} ultrapassa 200 caracteres.`);
    return { ...teacher, displayName: displayName || teacher.displayName };
  });

  const final = new Map<string, FinalAssignment>();
  for (const existing of preview.state.assignments) {
    final.set(assignmentKey(existing.classCode, existing.subjectNormalizedName), {
      key: assignmentKey(existing.classCode, existing.subjectNormalizedName),
      classCode: existing.classCode,
      subjectNormalizedName: existing.subjectNormalizedName,
      subjectDisplayName: existing.subjectDisplayName,
      teacherKey: existing.teacherId,
      source: existing.source,
      componentStatus: existing.componentStatus,
      workload: null,
      allocatedOn: null,
      removed: false,
    });
  }

  for (const assignment of preview.assignments) {
    if (unknownCodes.has(assignment.classCode) && !includeUnknown.has(assignment.classCode)) continue;
    let teacherKey = assignment.teacherKey;
    const duplicate = preview.duplicates.find((item) => item.key === assignment.key);
    if (duplicate) {
      const choice = choices.duplicateChoices?.[assignment.key];
      if (!choice || !duplicate.options.some((option) => option.teacherKey === choice)) {
        errors.push(`Escolha o professor de ${assignment.subject} na turma ${assignment.classCode}.`);
      } else {
        teacherKey = choice;
      }
    }
    const existing = final.get(assignment.key);
    if (assignment.kind === "manual_conflict" && !overwriteCentral.has(assignment.key)) continue;
    if (assignment.kind === "same" && existing) {
      existing.componentStatus = assignment.componentStatus ?? existing.componentStatus;
      existing.workload = assignment.workload;
      existing.allocatedOn = assignment.allocatedOn;
      continue;
    }
    final.set(assignment.key, {
      key: assignment.key,
      classCode: assignment.classCode,
      subjectNormalizedName: assignment.subjectNormalizedName,
      subjectDisplayName: assignment.subject,
      teacherKey,
      source: preview.source,
      componentStatus: assignment.componentStatus,
      workload: assignment.workload,
      allocatedOn: assignment.allocatedOn,
      removed: false,
    });
  }

  for (const removal of preview.removals) {
    if (unknownCodes.has(removal.classCode) && !includeUnknown.has(removal.classCode)) continue;
    if (!removalChoices.has(removal.key)) continue;
    const existing = final.get(removal.key);
    if (existing) existing.removed = true;
  }

  return { assignments: [...final.values()], teachers, errors };
}

function displayNameFor(teachers: PreviewTeacher[], state: RegistryTeacher[], key: string | null) {
  if (!key) return null;
  return teachers.find((teacher) => teacher.key === key)?.displayName
    ?? state.find((teacher) => teacher.id === key)?.displayName
    ?? null;
}

export function computeCouncilEffects(
  preview: Pick<TeacherImportPreview, "state" | "assignments" | "removals" | "duplicates" | "unknownClasses" | "teachers" | "source">,
  choices: ImportChoices,
  finalOverride?: FinalAssignment[],
): { open: CouncilEffect[]; completed: CouncilEffect[] } {
  const resolvedState = resolveFinalAssignments(preview as TeacherImportPreview, choices);
  const resolved = finalOverride ?? resolvedState.assignments;
  const finalByKey = new Map(resolved.map((assignment) => [assignment.key, assignment]));
  const previousByKey = new Map(preview.state.assignments.map((assignment) => [assignmentKey(assignment.classCode, assignment.subjectNormalizedName), assignment]));
  const open: CouncilEffect[] = [];
  const completed: CouncilEffect[] = [];

  for (const subject of preview.state.subjects) {
    const key = assignmentKey(subject.classCode, subject.subjectNormalizedName);
    const target = finalByKey.get(key);
    const previous = previousByKey.get(key);
    if (!target && !previous) continue;
    const current = subject.teacherName?.trim() || null;
    const isManual = Boolean(current) && subject.teacherSource !== "assignment";

    let nextTeacher: string | null;
    let nextTeacherKey: string | null;
    let kind: CouncilEffect["kind"];

    if (!target || target.removed) {
      if (!previous || !current) continue;
      nextTeacher = null;
      nextTeacherKey = null;
      kind = isManual ? "clear_manual_conflict" : "clear";
    } else {
      nextTeacher = displayNameFor(resolvedState.teachers, preview.state.teachers, target.teacherKey);
      nextTeacherKey = target.teacherKey;
      if (!nextTeacher) continue;
      if (current && sameName(current, nextTeacher)) continue;
      if (!current) kind = "fill";
      else if (isManual) kind = "manual_conflict";
      else kind = "update";
    }

    const effect: CouncilEffect = {
      subjectId: subject.subjectId,
      councilId: subject.councilId,
      councilLabel: subject.councilLabel,
      classCode: subject.classCode,
      className: subject.className,
      subject: subject.subjectDisplayName,
      currentTeacher: current,
      nextTeacher,
      nextTeacherKey,
      kind,
      assignmentKey: key,
    };
    if (subject.councilOpen) open.push(effect);
    else if (subject.councilCompleted) completed.push(effect);
  }
  return { open, completed };
}

export type ConfirmationOperations = {
  teachers: Array<{ key: string; id: string | null; fullName: string; normalizedName: string; displayName: string }>;
  assignments: Array<{
    classCode: string;
    subjectNormalizedName: string;
    subjectDisplayName: string;
    teacherKey: string;
    componentStatus: string | null;
    workload: number | null;
    allocatedOn: string | null;
    source: string;
  }>;
  removals: Array<{ classCode: string; subjectNormalizedName: string }>;
  subjectUpdates: Array<{ subjectId: string; teacherName: string | null; teacherKey: string | null; source: string | null; allowCompleted: boolean }>;
};

export type UnassignedTeacherPreview = {
  id: string;
  fullName: string;
  displayName: string;
  previousAssignments: number;
  /** A situação depende de remoções propostas que ainda não foram marcadas. */
  dependsOnProposedRemovals: boolean;
};

/** Professores que tinham lotação no ano e ficam sem nenhuma disciplina depois da importação. */
export function teachersLeftWithoutAssignments(
  preview: Pick<TeacherImportPreview, "state" | "assignments" | "removals" | "duplicates" | "unknownClasses" | "teachers" | "source">,
  choices: ImportChoices,
): UnassignedTeacherPreview[] {
  const assignedWith = (selected: ImportChoices) => new Set(
    resolveFinalAssignments(preview as TeacherImportPreview, selected).assignments
      .filter((assignment) => !assignment.removed && assignment.teacherKey)
      .map((assignment) => assignment.teacherKey as string),
  );

  const current = assignedWith(choices);
  const withProposedRemovals = assignedWith({
    ...choices,
    removals: [...new Set([...(choices.removals ?? []), ...preview.removals.map((removal) => removal.key)])],
  });
  const previousCount = new Map<string, number>();
  for (const assignment of preview.state.assignments) {
    previousCount.set(assignment.teacherId, (previousCount.get(assignment.teacherId) ?? 0) + 1);
  }

  return preview.state.teachers
    .filter((teacher) => (previousCount.get(teacher.id) ?? 0) > 0 && !current.has(teacher.id))
    .map((teacher) => ({
      id: teacher.id,
      fullName: teacher.fullName,
      displayName: teacher.displayName,
      previousAssignments: previousCount.get(teacher.id) ?? 0,
      dependsOnProposedRemovals: false,
    }))
    .concat(
      preview.state.teachers
        .filter((teacher) => (previousCount.get(teacher.id) ?? 0) > 0 && current.has(teacher.id) && !withProposedRemovals.has(teacher.id))
        .map((teacher) => ({
          id: teacher.id,
          fullName: teacher.fullName,
          displayName: teacher.displayName,
          previousAssignments: previousCount.get(teacher.id) ?? 0,
          dependsOnProposedRemovals: true,
        })),
    )
    .sort((a, b) => a.displayName.localeCompare(b.displayName, "pt-BR"));
}

export function buildConfirmationOperations(preview: TeacherImportPreview, choices: ImportChoices): { operations: ConfirmationOperations; errors: string[] } {
  const { assignments, teachers, errors } = resolveFinalAssignments(preview, choices);
  const overwriteCouncil = new Set(choices.overwriteCouncilManual ?? []);
  const previous = new Map(preview.state.assignments.map((assignment) => [assignmentKey(assignment.classCode, assignment.subjectNormalizedName), assignment]));
  const changedKeys = new Set<string>();

  const operations: ConfirmationOperations = { teachers: [], assignments: [], removals: [], subjectUpdates: [] };

  const usedTeacherKeys = new Set(assignments.filter((assignment) => !assignment.removed && assignment.teacherKey).map((assignment) => assignment.teacherKey!));
  for (const teacher of teachers) {
    if (!usedTeacherKeys.has(teacher.key) && !teacher.id) continue;
    if (teacher.isNew || choices.displayNames?.[teacher.key] !== undefined) {
      operations.teachers.push({
        key: teacher.key,
        id: teacher.id,
        fullName: teacher.fullName,
        normalizedName: teacher.normalizedName,
        displayName: teacher.displayName,
      });
    } else {
      operations.teachers.push({ key: teacher.key, id: teacher.id, fullName: teacher.fullName, normalizedName: teacher.normalizedName, displayName: teacher.displayName });
    }
  }

  const importedKeys = new Set(preview.assignments.map((assignment) => assignment.key));
  for (const assignment of assignments) {
    const before = previous.get(assignment.key);
    if (assignment.removed) {
      operations.removals.push({ classCode: assignment.classCode, subjectNormalizedName: assignment.subjectNormalizedName });
      changedKeys.add(assignment.key);
      continue;
    }
    if (!assignment.teacherKey) continue;
    if (!importedKeys.has(assignment.key)) continue;
    const imported = preview.assignments.find((item) => item.key === assignment.key);
    if (imported?.kind === "manual_conflict" && before && before.teacherId === assignment.teacherKey && before.source === assignment.source) continue;
    if (
      before
      && imported?.kind === "same"
      && before.teacherId === assignment.teacherKey
      && (before.componentStatus ?? null) === (assignment.componentStatus ?? null)
      && assignment.workload === null
      && assignment.allocatedOn === null
    ) continue;
    operations.assignments.push({
      classCode: assignment.classCode,
      subjectNormalizedName: assignment.subjectNormalizedName,
      subjectDisplayName: assignment.subjectDisplayName,
      teacherKey: assignment.teacherKey,
      componentStatus: assignment.componentStatus,
      workload: assignment.workload,
      allocatedOn: assignment.allocatedOn,
      source: assignment.source,
    });
    if (!before || before.teacherId !== assignment.teacherKey) changedKeys.add(assignment.key);
  }

  const effects = computeCouncilEffects(preview, choices, assignments);
  for (const effect of effects.open) {
    if ((effect.kind === "manual_conflict" || effect.kind === "clear_manual_conflict") && !overwriteCouncil.has(effect.subjectId)) continue;
    operations.subjectUpdates.push({
      subjectId: effect.subjectId,
      teacherName: effect.nextTeacher,
      teacherKey: effect.nextTeacherKey,
      source: effect.nextTeacher ? "assignment" : null,
      allowCompleted: false,
    });
  }

  return { operations, errors };
}
