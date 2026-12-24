import { parse, type DefaultTreeAdapterMap } from "parse5";
import {
  deriveClassDisplayName,
  normalizeSubjectName,
  normalizeTechnicalText,
  normalizedPersonName,
} from "./normalize";
import type {
  ParsedSagealGradeMap,
  ParsedSagealStudent,
  ParsedSagealSubject,
  ParsedSagealSubjectGrade,
  SagealGradeCell,
} from "@/types/closing-monitoring";

type Node = DefaultTreeAdapterMap["node"];
type Element = DefaultTreeAdapterMap["element"];

type GridCell = {
  text: string;
  originRow: number;
  originCol: number;
  colspan: number;
  rowspan: number;
};

type SubColumnField = "b1" | "b2" | "b3" | "b4" | "ma" | "ef" | "mf";

type ComponentColumnMap = {
  subject: ParsedSagealSubject;
  columns: Partial<Record<SubColumnField, number>>;
};

export type ParseSagealGradeMapOptions = {
  knownClasses?: ReadonlyArray<{ officialCode: string; displayName: string }>;
};

const NON_STUDENT_ROW_PREFIXES = [
  "TOTAL",
  "MEDIA DA TURMA",
  "MEDIA GERAL",
  "LEGENDA",
  "OBSERVACAO",
  "OBSERVACOES",
  "ASSINATURA",
  "PROFESSOR",
  "COORDENACAO",
  "DIRECAO",
];

function isElement(node: Node): node is Element {
  return "tagName" in node;
}

function cleanCellText(value: string): string {
  return value
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function textOf(node: Node): string {
  if (node.nodeName === "#text" && "value" in node) return node.value;
  if (isElement(node)) {
    if (node.tagName === "br") return " ";
    if (node.tagName === "style" || node.tagName === "script") return "";
  }
  if ("childNodes" in node) {
    return node.childNodes.map(textOf).join(" ");
  }
  return "";
}

function attrOf(element: Element, name: string): string | null {
  const target = name.toLowerCase();
  const attr = element.attrs.find((item) => item.name.toLowerCase() === target);
  return attr ? attr.value : null;
}

function parseSpan(element: Element, name: "colspan" | "rowspan"): number {
  const raw = attrOf(element, name);
  if (!raw) return 1;
  const parsed = Number.parseInt(raw.trim(), 10);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 100 ? parsed : 1;
}

function collectTables(node: Node, output: Element[] = []): Element[] {
  if (isElement(node) && node.tagName === "table") output.push(node);
  if ("childNodes" in node) {
    for (const child of node.childNodes) collectTables(child, output);
  }
  return output;
}

function collectDirectTableRows(table: Element): Element[] {
  const rows: Element[] = [];
  const walk = (node: Node) => {
    if (!("childNodes" in node)) return;
    for (const child of node.childNodes) {
      if (!isElement(child)) continue;
      if (child.tagName === "table") continue;
      if (child.tagName === "tr") {
        rows.push(child);
      } else if (
        child.tagName === "thead"
        || child.tagName === "tbody"
        || child.tagName === "tfoot"
      ) {
        walk(child);
      }
    }
  };
  walk(table);
  return rows;
}

function directCellsOfRow(row: Element): Element[] {
  return row.childNodes.filter(
    (child): child is Element =>
      isElement(child) && (child.tagName === "td" || child.tagName === "th"),
  );
}

function buildTableGrid(rows: Element[]): GridCell[][] {
  const grid: Array<Array<GridCell | undefined>> = [];
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const rowCells = directCellsOfRow(rows[rowIndex]);
    if (!grid[rowIndex]) grid[rowIndex] = [];
    let colIndex = 0;

    for (const cellEl of rowCells) {
      while (grid[rowIndex][colIndex] !== undefined) colIndex += 1;
      const colspan = parseSpan(cellEl, "colspan");
      const rowspan = parseSpan(cellEl, "rowspan");
      const cell: GridCell = {
        text: cleanCellText(textOf(cellEl)),
        originRow: rowIndex,
        originCol: colIndex,
        colspan,
        rowspan,
      };
      for (let r = rowIndex; r < rowIndex + rowspan; r += 1) {
        if (!grid[r]) grid[r] = [];
        for (let c = colIndex; c < colIndex + colspan; c += 1) {
          grid[r][c] = cell;
        }
      }
      colIndex += colspan;
    }
  }

  const maxCols = grid.reduce((max, row) => Math.max(max, row?.length ?? 0), 0);
  const emptyCell = (r: number, c: number): GridCell => ({
    text: "",
    originRow: r,
    originCol: c,
    colspan: 1,
    rowspan: 1,
  });

  return grid.map((row, rowIndex) =>
    Array.from({ length: maxCols }, (_, colIndex) => row[colIndex] ?? emptyCell(rowIndex, colIndex)),
  );
}

function isBinarySpreadsheet(buffer: Buffer): boolean {
  if (buffer.length >= 4) {
    // OLE2 Compound File Binary Format (.xls binário)
    if (buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0) {
      return true;
    }
    // ZIP container (.xlsx / .ods)
    if (buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
      return true;
    }
  }
  return false;
}

export function decodeSagealHtml(buffer: Buffer): string {
  // Se houver BOM UTF-8 explícito, decodifica como UTF-8.
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(buffer);
  }
  // Inspeciona os primeiros bytes ASCII para verificar declaração explícita de charset UTF-8.
  const asciiHead = buffer.subarray(0, Math.min(buffer.length, 2048)).toString("latin1");
  if (/charset\s*=\s*["']?\s*utf-?8\b/i.test(asciiHead)) {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    } catch {
      return new TextDecoder("iso-8859-1").decode(buffer);
    }
  }
  // Padrão do SAGEAL: HTML em ISO-8859-1.
  return new TextDecoder("iso-8859-1").decode(buffer);
}

function parseSubColumnField(rawLabel: string): SubColumnField | null {
  const normalized = normalizeTechnicalText(rawLabel)
    .replace(/[º°]/g, "O")
    .replace(/\./g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return null;

  if (/^1\s*O?(?:\s*(?:BIM|BIMESTRE|B|UNI|UNIDADE))?$/.test(normalized)) return "b1";
  if (/^2\s*O?(?:\s*(?:BIM|BIMESTRE|B|UNI|UNIDADE))?$/.test(normalized)) return "b2";
  if (/^3\s*O?(?:\s*(?:BIM|BIMESTRE|B|UNI|UNIDADE))?$/.test(normalized)) return "b3";
  if (/^4\s*O?(?:\s*(?:BIM|BIMESTRE|B|UNI|UNIDADE))?$/.test(normalized)) return "b4";
  if (normalized === "MA" || normalized === "M A" || normalized === "MEDIA ANUAL" || normalized === "MED ANUAL") return "ma";
  if (
    normalized === "EF"
    || normalized === "E F"
    || normalized === "RF"
    || normalized === "R F"
    || normalized === "EXAME FINAL"
    || normalized === "REC FINAL"
    || normalized === "RECUPERACAO FINAL"
    || normalized === "PROVA FINAL"
  ) {
    return "ef";
  }
  if (normalized === "MF" || normalized === "M F" || normalized === "MEDIA FINAL" || normalized === "MED FINAL") return "mf";
  return null;
}

function isStudentNameHeader(label: string): boolean {
  const normalized = normalizeTechnicalText(label);
  return (
    normalized === "ESTUDANTE"
    || normalized === "ESTUDANTES"
    || normalized === "ALUNO"
    || normalized === "ALUNOS"
    || normalized === "DISCENTE"
    || normalized === "NOME"
    || normalized === "NOME DO ESTUDANTE"
    || normalized === "NOME DO ALUNO"
  );
}

function isRowNumberHeader(label: string): boolean {
  const normalized = normalizeTechnicalText(label).replace(/[º°\.]/g, "");
  return normalized === "N" || normalized === "NO" || normalized === "NUM" || normalized === "ORD" || normalized === "ORDEM";
}

function isEnrollmentHeader(label: string): boolean {
  const normalized = normalizeTechnicalText(label);
  return normalized === "MATRICULA" || normalized === "MAT" || normalized === "MAT.";
}

function isSituationHeader(label: string): boolean {
  const normalized = normalizeTechnicalText(label);
  return (
    normalized === "SITUACAO"
    || normalized === "RESULTADO"
    || normalized === "RESULTADO FINAL"
    || normalized === "SITUACAO FINAL"
  );
}

export function parseGradeCell(rawText: string): SagealGradeCell {
  const cleaned = cleanCellText(rawText);
  if (!cleaned) return { value: null, raw: null };
  if (/^[-–—*]+$/.test(cleaned)) return { value: null, raw: cleaned };

  const numericCandidate = cleaned.replace(",", ".");
  if (/^-?\d+(?:\.\d+)?$/.test(numericCandidate)) {
    const parsed = Number(numericCandidate);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 10) {
      return { value: Math.round(parsed * 100) / 100, raw: cleaned };
    }
  }

  return { value: null, raw: cleaned };
}

function extractClassCode(
  fullText: string,
  knownClasses?: ReadonlyArray<{ officialCode: string; displayName: string }>,
): { classCode: string | null; classDisplayName: string | null } {
  const normalized = normalizeTechnicalText(fullText);

  // 1. Padrão explícito de turma do SAGEAL/SIGEduc (ex.: "Turma: EMMAT1A" ou "da turma EMMAT1A.").
  const turmaExplicit =
    fullText.match(/TURMA\s*[:\-]\s*([A-Za-z0-9_-]+)/i)
    ?? fullText.match(/\bDA\s+TURMA\s+([A-Za-z0-9_-]+)/i);
  if (turmaExplicit) {
    const token = normalizeTechnicalText(turmaExplicit[1]);
    if (knownClasses?.length) {
      const exactKnown = knownClasses.find(
        (item) =>
          normalizeTechnicalText(item.officialCode) === token
          || normalizeTechnicalText(item.displayName) === token,
      );
      if (exactKnown) {
        return { classCode: exactKnown.officialCode, classDisplayName: exactKnown.displayName };
      }
    }
    if (/^EM(?:MAT|VES|NOT|INT)[1-3][A-Z0-9]*$/.test(token)) {
      return { classCode: token, classDisplayName: deriveClassDisplayName(token) ?? token };
    }
  }

  // 2. Código oficial do Ensino Médio em qualquer trecho do texto do arquivo.
  const codeMatch = normalized.match(/\b(EM(?:MAT|VES|NOT|INT)[1-3][A-Z0-9]*)\b/);
  if (codeMatch) {
    const code = codeMatch[1];
    if (knownClasses?.length) {
      const matched = knownClasses.find((item) => normalizeTechnicalText(item.officialCode) === code);
      if (matched) {
        return { classCode: matched.officialCode, classDisplayName: matched.displayName };
      }
    }
    return { classCode: code, classDisplayName: deriveClassDisplayName(code) ?? code };
  }

  // 3. Fallback usando as turmas conhecidas do conselho.
  if (knownClasses?.length) {
    for (const item of knownClasses) {
      const code = normalizeTechnicalText(item.officialCode);
      if (code && new RegExp(`\\b${code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(normalized)) {
        return { classCode: item.officialCode, classDisplayName: item.displayName };
      }
    }
  }

  // 4. Fallback para o rótulo após "Turma:" mesmo que fora do padrão EMMAT.
  if (turmaExplicit) {
    const token = normalizeTechnicalText(turmaExplicit[1]);
    if (token) {
      return { classCode: token, classDisplayName: deriveClassDisplayName(token) ?? token };
    }
  }

  return { classCode: null, classDisplayName: null };
}

function extractGeneratedAt(fullText: string): string | null {
  const match = fullText.match(
    /(?:GERADO|EMITIDO|DATA)\s*(?:EM)?\s*[:\-]?\s*(\d{2})\/(\d{2})\/(\d{4})(?:[\s\-àa]+(\d{2}):(\d{2})(?::(\d{2}))?)?/i,
  );
  if (!match) return null;
  const [, day, month, year, hour = "00", minute = "00", second = "00"] = match;
  return `${year}-${month}-${day}T${hour}:${minute}:${second}-03:00`;
}

function extractSchoolYear(fullText: string, sourceGeneratedAt: string | null): number | null {
  const explicit = fullText.match(/ANO(?:\s+LETIVO)?\s*[:\-]\s*(20\d{2})\b/i);
  if (explicit) return Number(explicit[1]);
  if (sourceGeneratedAt) return Number(sourceGeneratedAt.slice(0, 4));
  return null;
}

type DetectedMainTable = {
  grid: GridCell[][];
  headerRowIndex: number;
  subHeaderRowIndex: number;
  rowNumberCol: number;
  enrollmentCol: number;
  studentCol: number;
  situationCol: number;
  components: ComponentColumnMap[];
};

function detectMainTableFromGrid(grid: GridCell[][]): DetectedMainTable | null {
  if (grid.length < 3) return null;

  for (let headerRowIndex = 0; headerRowIndex < Math.min(grid.length - 1, 15); headerRowIndex += 1) {
    const subHeaderRowIndex = headerRowIndex + 1;
    const headerRow = grid[headerRowIndex];
    const subHeaderRow = grid[subHeaderRowIndex];
    if (!headerRow || !subHeaderRow) continue;

    // Identifica subcolunas (1º, 2º, 3º, 4º, MA, EF, MF) na segunda linha do cabeçalho.
    const subFields: Array<SubColumnField | null> = subHeaderRow.map((cell, colIndex) => {
      // Se a célula veio de rowspan da linha superior, não é subcabeçalho de componente.
      if (cell.originRow === headerRowIndex && cell.rowspan > 1) return null;
      // Também evita interpretar o nome do estudante como subcoluna.
      if (isStudentNameHeader(headerRow[colIndex]?.text ?? "")) return null;
      return parseSubColumnField(cell.text);
    });

    const mfCount = subFields.filter((field) => field === "mf").length;
    const maCount = subFields.filter((field) => field === "ma").length;
    const efCount = subFields.filter((field) => field === "ef").length;
    if (mfCount === 0 && maCount === 0 && efCount === 0) continue;

    let rowNumberCol = -1;
    let enrollmentCol = -1;
    let studentCol = -1;
    let situationCol = -1;

    for (let col = 0; col < headerRow.length; col += 1) {
      if (subFields[col] !== null) continue;
      const topText = headerRow[col]?.text ?? "";
      const bottomText = subHeaderRow[col]?.text ?? "";
      const label = topText || bottomText;
      if (studentCol < 0 && isStudentNameHeader(label)) {
        studentCol = col;
      } else if (rowNumberCol < 0 && isRowNumberHeader(label)) {
        rowNumberCol = col;
      } else if (enrollmentCol < 0 && isEnrollmentHeader(label)) {
        enrollmentCol = col;
      } else if (situationCol < 0 && isSituationHeader(label)) {
        situationCol = col;
      }
    }

    if (studentCol < 0) continue;

    // Agrupa subcolunas por componente.
    const components: ComponentColumnMap[] = [];
    const seenKeys = new Map<string, number>();

    let col = 0;
    while (col < subHeaderRow.length) {
      if (subFields[col] === null) {
        col += 1;
        continue;
      }

      const headerCell = headerRow[col];
      const groupColumns: Partial<Record<SubColumnField, number>> = {};
      let subjectName = headerCell?.text ?? "";

      if (headerCell && headerCell.colspan > 1 && headerCell.originRow === headerRowIndex) {
        const endCol = Math.min(subHeaderRow.length, headerCell.originCol + headerCell.colspan);
        for (let c = col; c < endCol; c += 1) {
          const field = subFields[c];
          if (field && groupColumns[field] === undefined) {
            groupColumns[field] = c;
          }
        }
        col = endCol;
      } else {
        // Fallback quando o HTML não usa colspan no cabeçalho do componente.
        while (col < subHeaderRow.length && subFields[col] !== null) {
          const field = subFields[col]!;
          if (groupColumns[field] !== undefined) break;
          if (!subjectName && headerRow[col]?.text) subjectName = headerRow[col].text;
          groupColumns[field] = col;
          col += 1;
          if (field === "mf") break;
        }
      }

      if (!subjectName) continue;
      if (groupColumns.mf === undefined && groupColumns.ma === undefined && groupColumns.ef === undefined) {
        continue;
      }

      const baseKey = normalizeSubjectName(subjectName);
      if (!baseKey) continue;
      const duplicateIndex = seenKeys.get(baseKey) ?? 0;
      seenKeys.set(baseKey, duplicateIndex + 1);
      const uniqueKey = duplicateIndex === 0 ? baseKey : `${baseKey}__${duplicateIndex + 1}`;

      components.push({
        subject: { key: uniqueKey, name: subjectName },
        columns: groupColumns,
      });
    }

    if (components.length > 0) {
      return {
        grid,
        headerRowIndex,
        subHeaderRowIndex,
        rowNumberCol,
        enrollmentCol,
        studentCol,
        situationCol,
        components,
      };
    }
  }

  return null;
}

function looksLikeNonStudentRow(name: string, hasRowNumber: boolean): boolean {
  const normalized = normalizeTechnicalText(name);
  if (!normalized) return true;
  if (/^\d+$/.test(normalized)) return true;
  if (isStudentNameHeader(name)) return true;
  if (hasRowNumber) return false;
  return NON_STUDENT_ROW_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix} `) || normalized.startsWith(`${prefix}:`),
  );
}

export function parseSagealGradeMap(
  buffer: Buffer,
  options: ParseSagealGradeMapOptions = {},
): ParsedSagealGradeMap {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!buffer || buffer.length === 0) {
    return {
      classCode: null,
      classDisplayName: null,
      sourceGeneratedAt: null,
      schoolYear: null,
      subjects: [],
      students: [],
      warnings,
      errors: ["O arquivo enviado está vazio."],
    };
  }

  if (isBinarySpreadsheet(buffer)) {
    return {
      classCode: null,
      classDisplayName: null,
      sourceGeneratedAt: null,
      schoolYear: null,
      subjects: [],
      students: [],
      warnings,
      errors: [
        "O arquivo está em formato binário de planilha (.xls/.xlsx). Envie o Mapa Geral de Notas exportado diretamente do SAGEAL (arquivo .xls em HTML).",
      ],
    };
  }

  const html = decodeSagealHtml(buffer);
  if (!/<\s*(table|tr|html|body|div)\b/i.test(html)) {
    return {
      classCode: null,
      classDisplayName: null,
      sourceGeneratedAt: null,
      schoolYear: null,
      subjects: [],
      students: [],
      warnings,
      errors: ["O conteúdo do arquivo não parece ser um HTML válido do Mapa Geral de Notas do SAGEAL."],
    };
  }

  const document = parse(html);
  const fullText = cleanCellText(textOf(document));
  const { classCode, classDisplayName } = extractClassCode(fullText, options.knownClasses);
  const sourceGeneratedAt = extractGeneratedAt(fullText);
  const schoolYear = extractSchoolYear(fullText, sourceGeneratedAt);

  if (!classCode) {
    errors.push("Não foi possível identificar o código da turma no texto do arquivo (ex.: EMMAT1A).");
  }

  const tables = collectTables(document);
  let bestTable: DetectedMainTable | null = null;
  let bestScore = -1;

  for (const table of tables) {
    const rows = collectDirectTableRows(table);
    if (rows.length < 3) continue;
    const grid = buildTableGrid(rows);
    const detected = detectMainTableFromGrid(grid);
    if (!detected) continue;
    const score = detected.components.length * 1000 + detected.grid.length;
    if (score > bestScore) {
      bestScore = score;
      bestTable = detected;
    }
  }

  if (!bestTable) {
    errors.push(
      "Não foi possível localizar a tabela principal do Mapa Geral de Notas com cabeçalho de Estudante e colunas 1º, 2º, 3º, 4º, MA, EF e MF.",
    );
    return {
      classCode,
      classDisplayName,
      sourceGeneratedAt,
      schoolYear,
      subjects: [],
      students: [],
      warnings,
      errors,
    };
  }

  const subjects = bestTable.components.map((item) => item.subject);
  const students: ParsedSagealStudent[] = [];

  for (let rowIndex = bestTable.subHeaderRowIndex + 1; rowIndex < bestTable.grid.length; rowIndex += 1) {
    const row = bestTable.grid[rowIndex];
    if (!row) continue;

    const rawRowNumber = bestTable.rowNumberCol >= 0 ? row[bestTable.rowNumberCol]?.text ?? "" : "";
    const parsedRowNumber = /^\d+$/.test(rawRowNumber) ? Number(rawRowNumber) : null;

    const studentName = row[bestTable.studentCol]?.text ?? "";
    if (!studentName || looksLikeNonStudentRow(studentName, parsedRowNumber !== null)) continue;

    // Ignora cabeçalhos repetidos no meio da tabela (quebra de página do SAGEAL).
    if (isStudentNameHeader(studentName)) continue;
    const enrollmentNumber = bestTable.enrollmentCol >= 0
      ? (row[bestTable.enrollmentCol]?.text ?? "").trim() || null
      : null;
    const systemSituationText = bestTable.situationCol >= 0
      ? (row[bestTable.situationCol]?.text ?? "").trim() || null
      : null;

    const grades: ParsedSagealSubjectGrade[] = bestTable.components.map((component) => {
      const readCell = (field: SubColumnField): SagealGradeCell => {
        const col = component.columns[field];
        if (col === undefined) return { value: null, raw: null };
        return parseGradeCell(row[col]?.text ?? "");
      };
      return {
        subjectKey: component.subject.key,
        subjectName: component.subject.name,
        b1: readCell("b1"),
        b2: readCell("b2"),
        b3: readCell("b3"),
        b4: readCell("b4"),
        ma: readCell("ma"),
        ef: readCell("ef"),
        mf: readCell("mf"),
      };
    });

    const normalizedName = normalizedPersonName(studentName);
    if (!normalizedName) continue;

    students.push({
      rowNumber: parsedRowNumber,
      enrollmentNumber,
      name: studentName,
      normalizedName,
      systemSituationText,
      grades,
    });
  }

  if (students.length === 0) {
    errors.push("Nenhum estudante foi encontrado na tabela principal do Mapa Geral de Notas.");
  }

  const missingEfOrMf = bestTable.components.filter(
    (item) => item.columns.ef === undefined || item.columns.mf === undefined,
  );
  if (missingEfOrMf.length > 0) {
    warnings.push(
      `Alguns componentes não trouxeram todas as colunas EF/MF: ${missingEfOrMf.map((item) => item.subject.name).join(", ")}.`,
    );
  }

  return {
    classCode,
    classDisplayName,
    sourceGeneratedAt,
    schoolYear,
    subjects,
    students,
    warnings,
    errors,
  };
}
