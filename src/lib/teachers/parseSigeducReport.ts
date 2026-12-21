import { extractPdfTextWithLayout } from "./extractPdfText";
import { normalizeSchoolName, SCHOOL_NAME } from "./names";
import { looksLikeSigeducHtml, parseSigeducHtml } from "./parseSigeducHtml";
import { parseTeacherAssignmentReportText } from "./parseSigeducPdfText";
import type { ParsedTeacherReport, ParseIssue } from "./types";

export function detectSigeducFormat(buffer: Buffer): "pdf" | "xls_html" | null {
  if (buffer.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (looksLikeSigeducHtml(buffer)) return "xls_html";
  return null;
}

export function validateReportHeader(
  report: { schoolYear: number | null; schoolName: string | null },
  expectedYear: number,
): ParseIssue[] {
  const issues: ParseIssue[] = [];
  if (report.schoolYear === null) {
    issues.push({ severity: "error", code: "SCHOOL_YEAR_MISSING", message: "O ano do relatório não foi encontrado no cabeçalho." });
  } else if (report.schoolYear !== expectedYear) {
    issues.push({
      severity: "error",
      code: "SCHOOL_YEAR_MISMATCH",
      message: `O relatório é do ano ${report.schoolYear}, mas o ano letivo escolhido é ${expectedYear}.`,
    });
  }
  if (!report.schoolName) {
    issues.push({ severity: "error", code: "SCHOOL_MISSING", message: "A escola do relatório não foi encontrada no cabeçalho." });
  } else if (normalizeSchoolName(report.schoolName) !== normalizeSchoolName(SCHOOL_NAME)) {
    issues.push({
      severity: "error",
      code: "SCHOOL_MISMATCH",
      message: `O relatório é da escola "${report.schoolName}", diferente de ${SCHOOL_NAME}.`,
    });
  }
  return issues;
}

export async function parseSigeducTeacherReport(buffer: Buffer, expectedYear: number): Promise<ParsedTeacherReport> {
  const format = detectSigeducFormat(buffer);
  if (!format) {
    return {
      format: "pdf",
      schoolYear: null,
      schoolName: null,
      rows: [],
      classCodes: [],
      issues: [{ severity: "error", code: "UNSUPPORTED_FORMAT", message: "Envie o relatório do SIGEduc em PDF ou no arquivo .xls gerado pelo SIGEduc." }],
    };
  }

  let parsed: { schoolYear: number | null; schoolName: string | null; rows: ParsedTeacherReport["rows"]; issues: ParseIssue[] };
  if (format === "pdf") {
    let text: string;
    try {
      text = await extractPdfTextWithLayout(buffer);
    } catch {
      return {
        format,
        schoolYear: null,
        schoolName: null,
        rows: [],
        classCodes: [],
        issues: [{ severity: "error", code: "INVALID_PDF", message: "Não foi possível ler o conteúdo do PDF." }],
      };
    }
    parsed = parseTeacherAssignmentReportText(text);
    if (!/Relat[óo]rio de Professores por Turma/i.test(text)) {
      parsed.issues.unshift({ severity: "error", code: "NOT_TEACHER_REPORT", message: "O arquivo não é o Relatório de Professores por Turma do SIGEduc." });
    }
  } else {
    parsed = parseSigeducHtml(buffer);
  }

  return {
    format,
    schoolYear: parsed.schoolYear,
    schoolName: parsed.schoolName,
    rows: parsed.rows,
    classCodes: [...new Set(parsed.rows.map((row) => row.turma).filter(Boolean))],
    issues: [...validateReportHeader(parsed, expectedYear), ...parsed.issues],
  };
}
