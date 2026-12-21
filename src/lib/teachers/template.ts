import ExcelJS from "exceljs";
import { normalizeTechnicalText } from "@/lib/class-council/normalize";
import { cleanText } from "./names";
import type { ParseIssue, TemplateRow } from "./types";

export const TEMPLATE_HEADERS = ["Ano letivo", "Código da turma", "Turma", "Disciplina", "Professor"] as const;
export const TEMPLATE_SHEET = "Lotação";
export const REMOVE_MARKER = "REMOVER";

export type TemplateSourceRow = {
  schoolYear: number;
  classCode: string;
  className: string;
  subject: string;
  teacher: string;
};

function cellText(cell: ExcelJS.Cell): string {
  const value = cell.value;
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    if (value instanceof Date) return String(value.getFullYear());
    if ("result" in value) return cleanText(value.result);
    if ("richText" in value) return cleanText(value.richText.map((part) => part.text).join(""));
    if ("text" in value) return cleanText(value.text);
  }
  return cleanText(cell.text || value);
}

export async function buildTeacherTemplate(rows: TemplateSourceRow[], schoolYear: number): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "FélixHub";
  const sheet = workbook.addWorksheet(TEMPLATE_SHEET, { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = [
    { header: TEMPLATE_HEADERS[0], key: "year", width: 12 },
    { header: TEMPLATE_HEADERS[1], key: "code", width: 18 },
    { header: TEMPLATE_HEADERS[2], key: "name", width: 12 },
    { header: TEMPLATE_HEADERS[3], key: "subject", width: 52 },
    { header: TEMPLATE_HEADERS[4], key: "teacher", width: 36 },
  ];
  const header = sheet.getRow(1);
  header.font = { bold: true };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };

  for (const row of rows) {
    sheet.addRow({ year: row.schoolYear, code: row.classCode, name: row.className, subject: row.subject, teacher: row.teacher });
  }

  for (let index = 2; index <= Math.max(sheet.rowCount, 2); index += 1) {
    for (const column of [1, 2, 3, 4]) {
      sheet.getCell(index, column).protection = { locked: true };
    }
  }

  const instructions = workbook.addWorksheet("Instruções");
  instructions.columns = [{ width: 110 }];
  const lines = [
    `Planilha modelo de lotação de professores — ano letivo ${schoolYear}`,
    "",
    "Preencha a coluna Professor com o nome do professor de cada turma e disciplina.",
    "Professor em branco: mantém a lotação que já estiver cadastrada para aquela turma e disciplina.",
    `Para remover uma lotação, escreva ${REMOVE_MARKER} na coluna Professor. A remoção aparece na prévia e só é aplicada se for confirmada.`,
    "Não altere o ano letivo, o código da turma nem o nome da disciplina.",
    "Depois de preencher, envie este arquivo na página de professores para ver a prévia antes de confirmar.",
  ];
  if (!rows.length) {
    lines.push("", "Este ano ainda não tem turmas importadas nem lotação cadastrada. Acrescente uma linha para cada turma e disciplina, informando o ano letivo, o código da turma, a disciplina e o professor.");
  }
  lines.forEach((line, index) => {
    const row = instructions.addRow([line]);
    if (index === 0) row.font = { bold: true, size: 13 };
  });

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export type TemplateParseResult = {
  rows: TemplateRow[];
  issues: ParseIssue[];
};

export async function parseTeacherTemplate(buffer: Buffer, expectedYear: number): Promise<TemplateParseResult> {
  const issues: ParseIssue[] = [];
  const rows: TemplateRow[] = [];
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(Uint8Array.from(buffer).buffer);
  } catch {
    return { rows, issues: [{ severity: "error", code: "INVALID_XLSX", message: "Não foi possível ler o conteúdo da planilha modelo." }] };
  }

  const sheet = workbook.getWorksheet(TEMPLATE_SHEET) ?? workbook.worksheets.find((item) => item.name !== "Instruções");
  if (!sheet) {
    return { rows, issues: [{ severity: "error", code: "SHEET_NOT_FOUND", message: "A planilha modelo não tem a aba Lotação." }] };
  }

  const headerCells = TEMPLATE_HEADERS.map((_, index) => normalizeTechnicalText(cellText(sheet.getRow(1).getCell(index + 1))));
  const expected = TEMPLATE_HEADERS.map((header) => normalizeTechnicalText(header));
  if (headerCells.some((value, index) => value !== expected[index])) {
    issues.push({
      severity: "error",
      code: "TEMPLATE_HEADER_MISMATCH",
      message: `O cabeçalho da planilha deve ter as colunas: ${TEMPLATE_HEADERS.join(", ")}.`,
      line: 1,
    });
    return { rows, issues };
  }

  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber += 1) {
    const row = sheet.getRow(rowNumber);
    const yearText = cellText(row.getCell(1));
    const classCode = cellText(row.getCell(2)).toUpperCase();
    const className = cellText(row.getCell(3));
    const subject = cellText(row.getCell(4));
    const teacher = cellText(row.getCell(5));
    if (!yearText && !classCode && !subject && !teacher) continue;

    const schoolYear = /^\d{4}$/.test(yearText) ? Number(yearText) : null;
    if (schoolYear === null) {
      issues.push({ severity: "error", code: "TEMPLATE_YEAR_INVALID", message: `Linha ${rowNumber}: informe o ano letivo.`, line: rowNumber });
    } else if (schoolYear !== expectedYear) {
      issues.push({ severity: "error", code: "SCHOOL_YEAR_MISMATCH", message: `Linha ${rowNumber}: o ano letivo ${schoolYear} é diferente do ano escolhido (${expectedYear}).`, line: rowNumber });
    }
    if (!classCode) issues.push({ severity: "error", code: "TEMPLATE_CLASS_MISSING", message: `Linha ${rowNumber}: informe o código da turma.`, line: rowNumber });
    if (!subject) issues.push({ severity: "error", code: "TEMPLATE_SUBJECT_MISSING", message: `Linha ${rowNumber}: informe a disciplina.`, line: rowNumber });
    if (teacher.length > 200) issues.push({ severity: "error", code: "TEMPLATE_TEACHER_TOO_LONG", message: `Linha ${rowNumber}: o nome do professor ultrapassa 200 caracteres.`, line: rowNumber });

    const action = !teacher ? "blank" : normalizeTechnicalText(teacher) === REMOVE_MARKER ? "remove" : "assign";
    rows.push({ rowNumber, schoolYear, classCode, className, subject, teacher: action === "assign" ? teacher : "", action });
  }

  if (!rows.length) {
    issues.push({ severity: "error", code: "NO_ROWS", message: "A planilha modelo não tem linhas preenchidas." });
  }

  return { rows, issues };
}
