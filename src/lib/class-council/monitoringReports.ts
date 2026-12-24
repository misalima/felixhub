import { normalizeTechnicalText } from "./normalize";
import { shortSubjectName } from "./presentation";
import type { ClosingCouncilStatus } from "@/types/class-council";
import type {
  ClosingMonitoringResponse,
  MonitoringClassDivergenceGroup,
  MonitoringDivergenceItem,
  MonitoringDivergenceStatus,
  MonitoringTeacherAction,
} from "@/types/closing-monitoring";

export const UNASSIGNED_TEACHER_KEY = "__UNASSIGNED__";
export const UNASSIGNED_TEACHER_LABEL = "Professor não informado";

export type MonitoringReportRow = {
  classId: string;
  classDisplayName: string;
  classOfficialCode: string;
  lastUploadedAt: string;
  enrollmentId: string | null;
  studentName: string;
  enrollmentNumber: string | null;
  councilStatus: ClosingCouncilStatus | null;
  councilStatusLabel: string;
  councilFailedSubjects: string[];
  systemStatusLabel: string;
  isCriticalApprovalMismatch: boolean;
  item: MonitoringDivergenceItem;
};

export type TeacherReportSubjectGroup = {
  subjectKey: string;
  subjectId: string | null;
  subjectName: string;
  shortName: string;
  studentCount: number;
  approveCount: number;
  failCount: number;
  reviewCount: number;
  rows: MonitoringReportRow[];
};

export type TeacherReportClassGroup = {
  classId: string;
  displayName: string;
  officialCode: string;
  lastUploadedAt: string;
  totalAdjustments: number;
  subjects: TeacherReportSubjectGroup[];
};

export type TeacherMonitoringGroup = {
  teacherKey: string;
  teacherName: string;
  isUnassigned: boolean;
  totalAdjustments: number;
  approveCount: number;
  failCount: number;
  reviewCount: number;
  classCount: number;
  classes: TeacherReportClassGroup[];
};

export type ClassReportSubjectGroup = {
  subjectKey: string;
  subjectId: string | null;
  subjectName: string;
  shortName: string;
  teacherKey: string;
  teacherName: string;
  isUnassignedTeacher: boolean;
  studentCount: number;
  approveCount: number;
  failCount: number;
  reviewCount: number;
  rows: MonitoringReportRow[];
};

export type ClassMonitoringReportGroup = {
  classId: string;
  displayName: string;
  officialCode: string;
  lastUploadedAt: string;
  originalFileName: string;
  totalAdjustments: number;
  approveCount: number;
  failCount: number;
  reviewCount: number;
  subjects: ClassReportSubjectGroup[];
};

export type MonitoringReportFilterOptions = {
  includeStatuses?: ReadonlySet<MonitoringDivergenceStatus>;
  classIds?: ReadonlySet<string> | null;
  teacherKey?: string | null;
  onlyCritical?: boolean;
  search?: string;
};

function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .trim();
}

export function teacherKeyFor(teacherName: string | null | undefined): {
  key: string;
  label: string;
  isUnassigned: boolean;
} {
  const cleaned = teacherName?.trim() ?? "";
  if (!cleaned) {
    return { key: UNASSIGNED_TEACHER_KEY, label: UNASSIGNED_TEACHER_LABEL, isUnassigned: true };
  }
  return {
    key: normalizeTechnicalText(cleaned),
    label: cleaned,
    isUnassigned: false,
  };
}

export function monitoringActionLabel(action: MonitoringTeacherAction): string {
  if (action === "approve") return "Aprovar";
  if (action === "fail") return "Reprovar";
  return "Prova pendente";
}

export function mergeMonitoringGroups(
  primary: readonly MonitoringClassDivergenceGroup[],
  secondary: readonly MonitoringClassDivergenceGroup[],
): MonitoringClassDivergenceGroup[] {
  if (!secondary.length) return [...primary];
  if (!primary.length) return [...secondary];

  const byClass = new Map<string, MonitoringClassDivergenceGroup>();
  const addGroup = (group: MonitoringClassDivergenceGroup) => {
    const existing = byClass.get(group.classId);
    if (!existing) {
      byClass.set(group.classId, {
        ...group,
        students: group.students.map((student) => ({ ...student, items: [...student.items] })),
      });
      return;
    }
    const byStudent = new Map(existing.students.map((student) => [student.studentKey, student]));
    for (const student of group.students) {
      const current = byStudent.get(student.studentKey);
      if (!current) {
        existing.students.push({ ...student, items: [...student.items] });
      } else {
        const seen = new Set(current.items.map((item) => item.divergenceKey));
        for (const item of student.items) {
          if (!seen.has(item.divergenceKey)) current.items.push(item);
        }
      }
    }
  };

  for (const group of primary) addGroup(group);
  for (const group of secondary) addGroup(group);

  return [...byClass.values()].sort((a, b) => a.displayName.localeCompare(b.displayName, "pt-BR"));
}

function collectFilteredSubjectRows(
  groups: readonly MonitoringClassDivergenceGroup[],
  options: MonitoringReportFilterOptions = {},
): MonitoringReportRow[] {
  const query = options.search ? normalizeSearch(options.search) : "";
  const rows: MonitoringReportRow[] = [];

  for (const group of groups) {
    if (options.classIds && !options.classIds.has(group.classId)) continue;
    for (const student of group.students) {
      if (options.onlyCritical && !student.isCriticalApprovalMismatch) continue;
      for (const item of student.items) {
        if (item.kind !== "subject") continue;
        if (options.includeStatuses && !options.includeStatuses.has(item.status)) continue;

        const teacher = teacherKeyFor(item.teacherName);
        if (options.teacherKey && options.teacherKey !== "all" && teacher.key !== options.teacherKey) {
          continue;
        }

        if (query) {
          const haystack = normalizeSearch(
            `${group.displayName} ${group.officialCode} ${teacher.label} ${item.subjectName} ${student.studentName} ${student.enrollmentNumber ?? ""} ${monitoringActionLabel(item.recommendedAction)}`,
          );
          if (!haystack.includes(query)) continue;
        }

        rows.push({
          classId: group.classId,
          classDisplayName: group.displayName,
          classOfficialCode: group.officialCode,
          lastUploadedAt: group.lastUploadedAt,
          enrollmentId: student.enrollmentId,
          studentName: student.studentName,
          enrollmentNumber: student.enrollmentNumber,
          councilStatus: student.councilStatus,
          councilStatusLabel: student.councilStatusLabel,
          councilFailedSubjects: student.councilFailedSubjects ?? [],
          systemStatusLabel: student.systemStatusLabel,
          isCriticalApprovalMismatch: student.isCriticalApprovalMismatch,
          item,
        });
      }
    }
  }

  return rows;
}

export function countNonSubjectDivergences(
  groups: readonly MonitoringClassDivergenceGroup[],
  includeStatuses?: ReadonlySet<MonitoringDivergenceStatus>,
): number {
  let count = 0;
  for (const group of groups) {
    for (const student of group.students) {
      for (const item of student.items) {
        if (item.kind === "subject") continue;
        if (includeStatuses && !includeStatuses.has(item.status)) continue;
        count += 1;
      }
    }
  }
  return count;
}

export function groupMonitoringByTeacher(
  groups: readonly MonitoringClassDivergenceGroup[],
  options: MonitoringReportFilterOptions = {},
): TeacherMonitoringGroup[] {
  const rows = collectFilteredSubjectRows(groups, options);
  const byTeacher = new Map<
    string,
    {
      teacherKey: string;
      teacherName: string;
      isUnassigned: boolean;
      byClass: Map<
        string,
        {
          classId: string;
          displayName: string;
          officialCode: string;
          lastUploadedAt: string;
          bySubject: Map<string, TeacherReportSubjectGroup>;
        }
      >;
    }
  >();

  for (const row of rows) {
    const teacher = teacherKeyFor(row.item.teacherName);
    let teacherEntry = byTeacher.get(teacher.key);
    if (!teacherEntry) {
      teacherEntry = {
        teacherKey: teacher.key,
        teacherName: teacher.label,
        isUnassigned: teacher.isUnassigned,
        byClass: new Map(),
      };
      byTeacher.set(teacher.key, teacherEntry);
    }

    let classEntry = teacherEntry.byClass.get(row.classId);
    if (!classEntry) {
      classEntry = {
        classId: row.classId,
        displayName: row.classDisplayName,
        officialCode: row.classOfficialCode,
        lastUploadedAt: row.lastUploadedAt,
        bySubject: new Map(),
      };
      teacherEntry.byClass.set(row.classId, classEntry);
    }

    const subjectKey = row.item.subjectId ?? normalizeTechnicalText(row.item.subjectName);
    let subjectEntry = classEntry.bySubject.get(subjectKey);
    if (!subjectEntry) {
      subjectEntry = {
        subjectKey,
        subjectId: row.item.subjectId,
        subjectName: row.item.subjectName,
        shortName: shortSubjectName(row.item.subjectName),
        studentCount: 0,
        approveCount: 0,
        failCount: 0,
        reviewCount: 0,
        rows: [],
      };
      classEntry.bySubject.set(subjectKey, subjectEntry);
    }

    subjectEntry.rows.push(row);
    subjectEntry.studentCount += 1;
    if (row.item.recommendedAction === "approve") subjectEntry.approveCount += 1;
    else if (row.item.recommendedAction === "fail") subjectEntry.failCount += 1;
    else subjectEntry.reviewCount += 1;
  }

  return [...byTeacher.values()]
    .map((teacherEntry) => {
      const classes: TeacherReportClassGroup[] = [...teacherEntry.byClass.values()]
        .map((classEntry) => {
          const subjects = [...classEntry.bySubject.values()]
            .map((subject) => ({
              ...subject,
              rows: [...subject.rows].sort(
                (a, b) =>
                  Number(b.isCriticalApprovalMismatch) - Number(a.isCriticalApprovalMismatch)
                  || a.studentName.localeCompare(b.studentName, "pt-BR"),
              ),
            }))
            .sort((a, b) => a.shortName.localeCompare(b.shortName, "pt-BR"));
          const totalAdjustments = subjects.reduce((sum, item) => sum + item.studentCount, 0);
          return {
            classId: classEntry.classId,
            displayName: classEntry.displayName,
            officialCode: classEntry.officialCode,
            lastUploadedAt: classEntry.lastUploadedAt,
            totalAdjustments,
            subjects,
          };
        })
        .sort((a, b) => a.displayName.localeCompare(b.displayName, "pt-BR"));

      const allSubjects = classes.flatMap((item) => item.subjects);
      return {
        teacherKey: teacherEntry.teacherKey,
        teacherName: teacherEntry.teacherName,
        isUnassigned: teacherEntry.isUnassigned,
        totalAdjustments: allSubjects.reduce((sum, item) => sum + item.studentCount, 0),
        approveCount: allSubjects.reduce((sum, item) => sum + item.approveCount, 0),
        failCount: allSubjects.reduce((sum, item) => sum + item.failCount, 0),
        reviewCount: allSubjects.reduce((sum, item) => sum + item.reviewCount, 0),
        classCount: classes.length,
        classes,
      };
    })
    .sort((a, b) => {
      if (a.isUnassigned !== b.isUnassigned) return Number(a.isUnassigned) - Number(b.isUnassigned);
      return a.teacherName.localeCompare(b.teacherName, "pt-BR");
    });
}

export function groupMonitoringByClassForReport(
  groups: readonly MonitoringClassDivergenceGroup[],
  options: MonitoringReportFilterOptions = {},
): ClassMonitoringReportGroup[] {
  const rows = collectFilteredSubjectRows(groups, options);
  const fileNameByClassId = new Map(groups.map((item) => [item.classId, item.originalFileName]));
  const byClass = new Map<
    string,
    {
      classId: string;
      displayName: string;
      officialCode: string;
      lastUploadedAt: string;
      originalFileName: string;
      bySubject: Map<string, ClassReportSubjectGroup>;
    }
  >();

  for (const row of rows) {
    let classEntry = byClass.get(row.classId);
    if (!classEntry) {
      classEntry = {
        classId: row.classId,
        displayName: row.classDisplayName,
        officialCode: row.classOfficialCode,
        lastUploadedAt: row.lastUploadedAt,
        originalFileName: fileNameByClassId.get(row.classId) ?? "",
        bySubject: new Map(),
      };
      byClass.set(row.classId, classEntry);
    }

    const subjectKey = row.item.subjectId ?? normalizeTechnicalText(row.item.subjectName);
    const teacher = teacherKeyFor(row.item.teacherName);
    let subjectEntry = classEntry.bySubject.get(subjectKey);
    if (!subjectEntry) {
      subjectEntry = {
        subjectKey,
        subjectId: row.item.subjectId,
        subjectName: row.item.subjectName,
        shortName: shortSubjectName(row.item.subjectName),
        teacherKey: teacher.key,
        teacherName: teacher.label,
        isUnassignedTeacher: teacher.isUnassigned,
        studentCount: 0,
        approveCount: 0,
        failCount: 0,
        reviewCount: 0,
        rows: [],
      };
      classEntry.bySubject.set(subjectKey, subjectEntry);
    }

    subjectEntry.rows.push(row);
    subjectEntry.studentCount += 1;
    if (row.item.recommendedAction === "approve") subjectEntry.approveCount += 1;
    else if (row.item.recommendedAction === "fail") subjectEntry.failCount += 1;
    else subjectEntry.reviewCount += 1;
  }

  return [...byClass.values()]
    .map((classEntry) => {
      const subjects = [...classEntry.bySubject.values()]
        .map((subject) => ({
          ...subject,
          rows: [...subject.rows].sort(
            (a, b) =>
              Number(b.isCriticalApprovalMismatch) - Number(a.isCriticalApprovalMismatch)
              || a.studentName.localeCompare(b.studentName, "pt-BR"),
          ),
        }))
        .sort((a, b) => a.shortName.localeCompare(b.shortName, "pt-BR"));
      return {
        classId: classEntry.classId,
        displayName: classEntry.displayName,
        officialCode: classEntry.officialCode,
        lastUploadedAt: classEntry.lastUploadedAt,
        originalFileName: classEntry.originalFileName,
        totalAdjustments: subjects.reduce((sum, item) => sum + item.studentCount, 0),
        approveCount: subjects.reduce((sum, item) => sum + item.approveCount, 0),
        failCount: subjects.reduce((sum, item) => sum + item.failCount, 0),
        reviewCount: subjects.reduce((sum, item) => sum + item.reviewCount, 0),
        subjects,
      };
    })
    .sort((a, b) => a.displayName.localeCompare(b.displayName, "pt-BR"));
}

function pluralStudents(count: number): string {
  return count === 1 ? "1 aluno" : `${count} alunos`;
}

export function formatMonitoringSummaryWhatsApp(
  data: Pick<ClosingMonitoringResponse, "council" | "summary" | "divergencesByClass">,
  options: MonitoringReportFilterOptions & { groupBy: "teacher" | "class" },
): string {
  const lines: string[] = [];
  lines.push(`*Pendências de lançamento no SAGEAL — Conselho Final ${data.council.schoolYear}*`);

  if (options.groupBy === "teacher") {
    const teachers = groupMonitoringByTeacher(data.divergencesByClass, options);
    if (!teachers.length) {
      lines.push("Nenhuma pendência de ajuste encontrada nos filtros selecionados.");
      return lines.join("\n");
    }
    lines.push("Resumo por professor (para conferência rápida):");
    lines.push("");

    for (const teacher of teachers) {
      lines.push(`*${teacher.teacherName}* (${pluralStudents(teacher.totalAdjustments)} a ajustar)`);
      for (const cls of teacher.classes) {
        const subjectsPart = cls.subjects
          .map((subject) => `${subject.shortName} (${pluralStudents(subject.studentCount)})`)
          .join(", ");
        lines.push(`• *${cls.displayName}*: ${subjectsPart}`);
      }
      lines.push("");
    }
  } else {
    const classes = groupMonitoringByClassForReport(data.divergencesByClass, options);
    if (!classes.length) {
      lines.push("Nenhuma pendência de ajuste encontrada nos filtros selecionados.");
      return lines.join("\n");
    }
    lines.push("Resumo por turma (para conferência rápida):");
    lines.push("");

    for (const cls of classes) {
      lines.push(`*${cls.displayName}* (${pluralStudents(cls.totalAdjustments)} a ajustar)`);
      for (const subject of cls.subjects) {
        const teacherSuffix = subject.isUnassignedTeacher ? "" : ` — ${subject.teacherName}`;
        lines.push(`• ${subject.shortName}${teacherSuffix}: ${pluralStudents(subject.studentCount)}`);
      }
      lines.push("");
    }
  }

  if (data.summary.pendingClassesCount > 0) {
    lines.push(
      `_Ainda faltam mapas de ${data.summary.pendingClassesCount} ${data.summary.pendingClassesCount === 1 ? "turma" : "turmas"}._`,
    );
  }

  return lines.join("\n").trim();
}
