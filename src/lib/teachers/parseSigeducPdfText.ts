import { normalizeTechnicalText } from "@/lib/class-council/normalize";
import { cleanText, normalizeTeacherValue } from "./names";
import { COMPONENT_STATUSES, type ComponentStatus, type ParseIssue, type TeacherAssignmentRow } from "./types";

const DATA_RE = new RegExp(
  `^\\s*(?:(.*?)\\s+)?(\\d+|-)\\s+(\\S+\\s*\\/\\s*\\d+|-)\\s+(.+?)\\s+(${COMPONENT_STATUSES.join("|")})\\s*$`,
);
const TURMA_RE = /^(\S+)\s+Turno:\s+(\S+)/;
const SERIE_RE = /^(ENSINO MÉDIO - \dª SÉRIE|EJA - .+)$/;
const STATUS_AT_END_RE = new RegExp(`(${COMPONENT_STATUSES.join("|")})\\s*$`);

const SKIP_PREFIXES = [
  "SEDUC -",
  "SIGEduc",
  "Emitido em",
  "Relatório de Professores",
  "Ano:",
  "GEE:",
  "Município:",
  "Escola:",
  "Código SEDUC:",
  "Situação do Componente",
  "Componente Curricular",
];

export const KNOWN_COMPONENTS = [
  "ARTE",
  "ARTES",
  "BIOLOGIA",
  "DIÁRIO INDIVIDUAL DE BORDO- DIB",
  "EDUCAÇÃO FÍSICA",
  "FILOSOFIA",
  "FÍSICA",
  "GEOGRAFIA",
  "HISTÓRIA",
  "LÍNGUA ESTRANGEIRA MODERNA - INGLÊS",
  "LÍNGUA INGLESA",
  "LÍNGUA PORTUGUESA",
  "LÍNGUA PORTUGUESA E SUAS LITERATURAS",
  "MATEMÁTICA",
  "PROJETO COLETIVO DE INTERVENÇÃO NO TERRITÓRIO- PCIT",
  "PROJETO DE VIDA",
  "PRÁTICAS DE INTEGRAÇÃO COM O TERRITÓRIO (PIT)",
  "PRÁTICAS DE LGG E CHS NO TERRITÓRIO",
  "PRÁTICAS DE MAT E CNT NO TERRITÓRIO",
  "PRÁTICAS PROFISSIONAIS",
  "QUÍMICA",
  "ROTEIROS DE ESTUDOS",
  "SOCIOLOGIA",
  "TEMAS DE APROFUNDAMENTO CURRICULAR (TAC)",
  "TEMAS DE APROFUNDAMENTO LGG E CHS",
  "TEMAS DE APROFUNDAMENTO MAT E CNT",
  "ÊNFASE DA ÁREA NA FORMAÇÃO GERAL- CIÊNCIAS DA NATUREZA",
  "ÊNFASE DA ÁREA NA FORMAÇÃO GERAL- CIÊNCIAS HUMANAS",
  "ÊNFASE DA ÁREA NA FORMAÇÃO GERAL- LINGUAGENS",
  "ÊNFASE DA ÁREA NA FORMAÇÃO GERAL- MATEMÁTICA",
];

const KNOWN = new Set(KNOWN_COMPONENTS.map((name) => normalizeTechnicalText(name)));
const CONNECTOR_END_RE = /(\s(O|A|OS|AS|DE|DA|DO|DAS|DOS|COM|E|NO|NA|NOS|NAS|EM|PARA)|-)$/;

function isKnown(name: string): boolean {
  return KNOWN.has(normalizeTechnicalText(name));
}

export type PdfTextParseResult = {
  schoolYear: number | null;
  schoolName: string | null;
  rows: TeacherAssignmentRow[];
  issues: ParseIssue[];
};

type PendingLine = { text: string; line: number };

function isSkippable(text: string): boolean {
  if (SKIP_PREFIXES.some((prefix) => text.startsWith(prefix)) || text === "Curricular") return true;
  if (/^P[áa]gina\s+\d+(\s+de\s+\d+)?$/i.test(text)) return true;
  if (/^\d+\s*\/\s*\d+$/.test(text)) return true;
  return false;
}

/** Continuação de nome de componente: texto em caixa alta. */
function looksLikeComponentFragment(text: string): boolean {
  if (text.length > 120) return false;
  if (/\d{2}[/:]\d{2}/.test(text)) return false;
  const letters = text.replace(/[^A-Za-zÀ-ÿ]/g, "");
  if (!letters) return false;
  return letters === letters.toLocaleUpperCase("pt-BR");
}

export function parseTeacherAssignmentReportText(text: string): PdfTextParseResult {
  const rows: TeacherAssignmentRow[] = [];
  const issues: ParseIssue[] = [];
  let serie = "";
  let turma = "";
  let turno = "";
  let schoolYear: number | null = null;
  let schoolName: string | null = null;
  let pending: PendingLine[] = [];
  let lastRowClass = "";

  const unclassified = (item: PendingLine) => {
    issues.push({
      severity: "error",
      code: "UNCLASSIFIED_LINE",
      message: `Linha ${item.line} não foi reconhecida: "${item.text}".`,
      line: item.line,
    });
  };

  const previousRow = () => (rows.length && lastRowClass === turma ? rows[rows.length - 1] : null);

  const appendToPrevious = (items: PendingLine[]) => {
    const last = previousRow();
    if (!last || !items.length) {
      items.forEach(unclassified);
      return;
    }
    const joined = cleanText(`${last.componente} ${items.map((item) => item.text).join(" ")}`);
    if (!isKnown(last.componente) || isKnown(joined) || !isKnown(items.map((item) => item.text).join(" "))) {
      last.componente = joined;
    } else {
      items.forEach(unclassified);
    }
  };

  const flushPendingIntoLast = () => {
    if (!pending.length) return;
    appendToPrevious(pending);
    pending = [];
  };

  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const lineNumber = index + 1;
    const line = lines[index].replace(/\f/g, "").replace(/\s+$/, "");
    const s = line.trim();
    if (!s) continue;

    if (schoolYear === null) {
      const yearMatch = s.match(/^Ano:\s*(\d{4})/);
      if (yearMatch) schoolYear = Number(yearMatch[1]);
    }
    if (schoolName === null) {
      const schoolMatch = s.match(/^Escola:\s*(.+)$/);
      if (schoolMatch) schoolName = cleanText(schoolMatch[1]);
    }

    if (isSkippable(s)) continue;

    const serieMatch = s.match(SERIE_RE);
    if (serieMatch) {
      flushPendingIntoLast();
      serie = serieMatch[1];
      turma = "";
      turno = "";
      continue;
    }

    const turmaMatch = s.match(TURMA_RE);
    if (turmaMatch) {
      flushPendingIntoLast();
      turma = turmaMatch[1];
      turno = turmaMatch[2];
      continue;
    }

    const dataMatch = line.match(DATA_RE);
    if (dataMatch) {
      const [, componentText, ch, , professorRaw, situacao] = dataMatch;
      let componente = cleanText(componentText ?? "");

      if (componente && pending.length) {
        const pendingText = pending.map((item) => item.text).join(" ");
        const asPrefix = cleanText(`${pendingText} ${componente}`);
        const last = previousRow();
        const asSuffix = last ? cleanText(`${last.componente} ${pendingText}`) : "";
        const prefixMatches = isKnown(asPrefix);
        const suffixMatches = Boolean(last) && isKnown(asSuffix) && !isKnown(last!.componente);

        if (prefixMatches && !suffixMatches) {
          componente = asPrefix;
        } else if (suffixMatches && !prefixMatches) {
          last!.componente = asSuffix;
        } else if (prefixMatches && suffixMatches) {
          pending.forEach((item) => issues.push({
            severity: "error",
            code: "UNCLASSIFIED_LINE",
            message: `Linha ${item.line} pode pertencer a dois componentes: "${item.text}".`,
            line: item.line,
          }));
        } else if (!isKnown(componente) && (CONNECTOR_END_RE.test(pendingText) || !isKnown(pendingText))) {
          // Nome ainda não conhecido: o trecho solto antes da linha completa o componente dela
          // quando termina em conectivo; caso contrário, completa o componente anterior.
          if (CONNECTOR_END_RE.test(pendingText) || (last && isKnown(last.componente))) componente = asPrefix;
          else appendToPrevious(pending);
        } else {
          appendToPrevious(pending);
        }
        pending = [];
      } else if (!componente && pending.length >= 2) {
        appendToPrevious(pending.slice(0, -1));
        componente = pending[pending.length - 1].text;
        pending = [];
      } else if (!componente && pending.length === 1) {
        componente = pending[0].text;
        pending = [];
      } else if (!componente) {
        issues.push({
          severity: "error",
          code: "COMPONENT_MISSING",
          message: `Linha ${lineNumber} tem dados de lotação sem nome de componente.`,
          line: lineNumber,
        });
      }

      if (!turma) {
        issues.push({
          severity: "error",
          code: "ROW_WITHOUT_CLASS",
          message: `Linha ${lineNumber} tem dados de lotação antes de qualquer turma.`,
          line: lineNumber,
        });
      }

      const teacher = normalizeTeacherValue(professorRaw);
      rows.push({
        serie,
        turma,
        turno,
        componente: cleanText(componente),
        ch: ch === "-" ? null : Number(ch),
        professor: teacher.name,
        alocadoEm: teacher.allocatedOn,
        situacao: situacao as ComponentStatus,
        line: lineNumber,
      });
      lastRowClass = turma;
      continue;
    }

    if (STATUS_AT_END_RE.test(s) || !looksLikeComponentFragment(s)) {
      unclassified({ text: s, line: lineNumber });
      continue;
    }

    pending.push({ text: s, line: lineNumber });
  }

  flushPendingIntoLast();

  for (const row of rows) {
    if (!row.componente) {
      issues.push({
        severity: "error",
        code: "COMPONENT_MISSING",
        message: `Linha ${row.line} ficou sem nome de componente.`,
        line: row.line,
      });
    }
  }

  if (!rows.length) {
    issues.push({ severity: "error", code: "NO_ROWS", message: "Nenhuma linha de lotação foi encontrada no arquivo." });
  }

  return { schoolYear, schoolName, rows, issues };
}
