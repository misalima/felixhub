import { parse, type DefaultTreeAdapterMap } from "parse5";
import { cleanText, normalizeTeacherValue } from "./names";
import { COMPONENT_STATUSES, type ComponentStatus, type ParseIssue, type TeacherAssignmentRow } from "./types";

type Node = DefaultTreeAdapterMap["node"];
type Element = DefaultTreeAdapterMap["element"];

export type HtmlParseResult = {
  schoolYear: number | null;
  schoolName: string | null;
  rows: TeacherAssignmentRow[];
  issues: ParseIssue[];
};

export function decodeSigeducHtml(buffer: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("iso-8859-1").decode(buffer);
  }
}

function isElement(node: Node): node is Element {
  return "tagName" in node;
}

function textOf(node: Node): string {
  if (node.nodeName === "#text" && "value" in node) return node.value;
  if ("childNodes" in node) return node.childNodes.map(textOf).join(" ");
  return "";
}

function elements(node: Node, tagName: string, output: Element[] = []): Element[] {
  if (isElement(node) && node.tagName === tagName) output.push(node);
  if ("childNodes" in node) for (const child of node.childNodes) elements(child, tagName, output);
  return output;
}

function cellsOf(row: Element): string[] {
  return row.childNodes
    .filter((child): child is Element => isElement(child) && (child.tagName === "td" || child.tagName === "th"))
    .map((cell) => cleanText(textOf(cell)));
}

export function looksLikeSigeducHtml(buffer: Buffer): boolean {
  const head = decodeSigeducHtml(buffer.subarray(0, 4000));
  return /<\s*(div|html|table)\b/i.test(head);
}

export function parseSigeducHtml(buffer: Buffer): HtmlParseResult {
  const document = parse(decodeSigeducHtml(buffer));
  const rows: TeacherAssignmentRow[] = [];
  const issues: ParseIssue[] = [];
  let schoolYear: number | null = null;
  let schoolName: string | null = null;
  let serie = "";
  let turma = "";
  let turno = "";
  let titleFound = false;

  const tableRows = elements(document, "tr");
  tableRows.forEach((row, index) => {
    const lineNumber = index + 1;
    const cells = cellsOf(row);
    if (!cells.length) return;

    if (cells.length === 2) {
      const label = cells[0].replace(/:\s*$/, "").trim();
      if (label === "Ano" && /^\d{4}$/.test(cells[1])) schoolYear = Number(cells[1]);
      if (label === "Escola") schoolName = cells[1] || null;
      return;
    }

    if (cells.length === 1) {
      const text = cells[0];
      const classMatch = text.match(/^(\S+)\s+Turno:\s*(\S+)/);
      if (classMatch) {
        turma = classMatch[1];
        turno = classMatch[2];
        return;
      }
      if (/^(ENSINO MÉDIO|EJA)\b/i.test(text)) {
        serie = text;
        turma = "";
        turno = "";
        return;
      }
      return;
    }

    if (cells[0] === "Componente Curricular") return;

    if (cells.length >= 5) {
      const status = cells[4].toLocaleUpperCase("pt-BR");
      if (!(COMPONENT_STATUSES as readonly string[]).includes(status)) {
        issues.push({
          severity: "error",
          code: "UNCLASSIFIED_LINE",
          message: `Linha ${lineNumber} da tabela tem situação não reconhecida: "${cells[4]}".`,
          line: lineNumber,
        });
        return;
      }
      if (!turma) {
        issues.push({
          severity: "error",
          code: "ROW_WITHOUT_CLASS",
          message: `Linha ${lineNumber} da tabela tem dados de lotação antes de qualquer turma.`,
          line: lineNumber,
        });
      }
      if (!cells[0]) {
        issues.push({ severity: "error", code: "COMPONENT_MISSING", message: `Linha ${lineNumber} da tabela ficou sem nome de componente.`, line: lineNumber });
      }
      const teacher = normalizeTeacherValue(cells[3]);
      const workload = cells[1] === "-" || cells[1] === "" ? null : Number(cells[1]);
      rows.push({
        serie,
        turma,
        turno,
        componente: cells[0],
        ch: workload !== null && Number.isFinite(workload) ? workload : null,
        professor: teacher.name,
        alocadoEm: teacher.allocatedOn,
        situacao: status as ComponentStatus,
        line: lineNumber,
      });
      return;
    }

    issues.push({
      severity: "error",
      code: "UNCLASSIFIED_LINE",
      message: `Linha ${lineNumber} da tabela não foi reconhecida.`,
      line: lineNumber,
    });
  });

  titleFound = /Relat[óo]rio de Professores por Turma/i.test(textOf(document));
  if (!titleFound) {
    issues.push({ severity: "error", code: "NOT_TEACHER_REPORT", message: "O arquivo não é o Relatório de Professores por Turma do SIGEduc." });
  }
  if (!rows.length) {
    issues.push({ severity: "error", code: "NO_ROWS", message: "Nenhuma linha de lotação foi encontrada no arquivo." });
  }

  return { schoolYear, schoolName, rows, issues };
}
