export const COMPONENT_STATUSES = ["ABERTA", "CONSOLIDADA", "EXCLUÍDA"] as const;

export type ComponentStatus = (typeof COMPONENT_STATUSES)[number];

export type TeacherAssignmentRow = {
  serie: string;
  turma: string;
  turno: string;
  componente: string;
  ch: number | null;
  professor: string | null;
  alocadoEm: string | null;
  situacao: ComponentStatus;
  line: number;
};

export type ParseIssue = {
  severity: "error" | "warning";
  code: string;
  message: string;
  line?: number;
};

export type ParsedTeacherReport = {
  format: "pdf" | "xls_html";
  schoolYear: number | null;
  schoolName: string | null;
  rows: TeacherAssignmentRow[];
  issues: ParseIssue[];
  classCodes: string[];
};

export type ClassKind = "regular" | "partial_progression" | "eja" | "unknown_regular";

export type TemplateRow = {
  rowNumber: number;
  schoolYear: number | null;
  classCode: string;
  className: string;
  subject: string;
  teacher: string;
  action: "assign" | "blank" | "remove";
};
