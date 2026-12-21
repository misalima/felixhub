import { describe, expect, it } from "vitest";
import { parseTeacherAssignmentReportText } from "./parseSigeducPdfText";
import { validateReportHeader } from "./parseSigeducReport";

const HEADER = [
  "SEDUC - Secretaria de Estado da Educação",
  "SIGEduc",
  "Emitido em 11/12/2026 10:00",
  "Relatório de Professores por Turma/ Ano/Série/Outros",
  "Ano: 2026",
  "GEE: Gerência Regional de Educação - 5ª Região",
  "Município: SÃO SEBASTIÃO",
  "Escola: ESCOLA ESTADUAL PROFº JOSÉ FÉLIX DE CARVALHO ALVES",
  "Código SEDUC:",
].join("\n");

const COLUMNS = "Componente Curricular          CH    Matrícula        Professor                 Situação do Componente\n                                                                                          Curricular";

function report(...lines: string[]) {
  return [HEADER, ...lines].join("\n");
}

describe("leitura do texto do PDF de professores por turma", () => {
  it("lê linha simples de turma regular e descarta a matrícula", () => {
    const result = parseTeacherAssignmentReportText(report(
      "ENSINO MÉDIO - 1ª SÉRIE",
      COLUMNS,
      "EMMAT1A  Turno: MATUTINO  Saldo de Vagas: 6",
      "ARTES                    1    9999999 /1       PROFESSOR FICTICIO ALFA       ABERTA",
    ));
    expect(result.issues).toEqual([]);
    expect(result.schoolYear).toBe(2026);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      serie: "ENSINO MÉDIO - 1ª SÉRIE",
      turma: "EMMAT1A",
      turno: "MATUTINO",
      componente: "ARTES",
      ch: 1,
      professor: "PROFESSOR FICTICIO ALFA",
      situacao: "ABERTA",
    });
    expect(JSON.stringify(result)).not.toContain("9999999");
    expect(Object.keys(result.rows[0])).not.toContain("matricula");
  });

  it("recompõe componente quebrado antes da linha de dados", () => {
    const result = parseTeacherAssignmentReportText(report(
      "ENSINO MÉDIO - 1ª SÉRIE",
      "EMMAT1B Turno: MATUTINO Saldo de Vagas: 8",
      "ARTES 1 9999999 /1 PROFESSOR FICTICIO ALFA ABERTA",
      "PRÁTICAS DE INTEGRAÇÃO COM O",
      "TERRITÓRIO (PIT) 2 0 /59 PROFESSOR FICTICIO BETA ABERTA",
    ));
    expect(result.issues).toEqual([]);
    expect(result.rows.map((row) => row.componente)).toEqual(["ARTES", "PRÁTICAS DE INTEGRAÇÃO COM O TERRITÓRIO (PIT)"]);
  });

  it("recompõe componente quebrado dos dois lados da linha de dados", () => {
    const result = parseTeacherAssignmentReportText(report(
      "ENSINO MÉDIO - 1ª SÉRIE",
      "EM1PP2026.1 Turno: MATUTINO Saldo de Vagas: 50",
      "LÍNGUA ESTRANGEIRA MODERNA -",
      "                                   -    -                 Não Informado     ABERTA",
      "INGLÊS",
      "QUÍMICA - - Não Informado ABERTA",
    ));
    expect(result.issues).toEqual([]);
    expect(result.rows.map((row) => row.componente)).toEqual(["LÍNGUA ESTRANGEIRA MODERNA - INGLÊS", "QUÍMICA"]);
    expect(result.rows[0].professor).toBeNull();
    expect(result.rows[0].ch).toBeNull();
  });

  it("reconhece linha excluída entre linhas válidas sem alterar os vizinhos", () => {
    const result = parseTeacherAssignmentReportText(report(
      "ENSINO MÉDIO - 3ª SÉRIE",
      "EMMAT3A Turno: MATUTINO Saldo de Vagas: 6",
      "ARTES 1 9999999 /1 PROFESSOR FICTICIO ALFA ABERTA",
      "ARTE - - Não Informado EXCLUÍDA",
      "BIOLOGIA 2 9999999 /1 PROFESSOR FICTICIO BETA ABERTA",
    ));
    expect(result.issues).toEqual([]);
    expect(result.rows.map((row) => [row.componente, row.situacao])).toEqual([
      ["ARTES", "ABERTA"],
      ["ARTE", "EXCLUÍDA"],
      ["BIOLOGIA", "ABERTA"],
    ]);
  });

  it("trata professor não informado como ausente", () => {
    const result = parseTeacherAssignmentReportText(report(
      "ENSINO MÉDIO - 1ª SÉRIE",
      "EM1PP2026.1 Turno: MATUTINO Saldo de Vagas: 50",
      "BIOLOGIA - - Não Informado ABERTA",
    ));
    expect(result.rows[0].professor).toBeNull();
  });

  it("separa a data de alocação do nome do professor", () => {
    const result = parseTeacherAssignmentReportText(report(
      "ENSINO MÉDIO - 1ª SÉRIE",
      "EMMAT1A Turno: MATUTINO Saldo de Vagas: 6",
      "HISTÓRIA 2 9999999 /1 PROFESSOR FICTICIO GAMA (08/08/2026) CONSOLIDADA",
    ));
    expect(result.rows[0].professor).toBe("PROFESSOR FICTICIO GAMA");
    expect(result.rows[0].alocadoEm).toBe("2026-08-08");
    expect(result.rows[0].situacao).toBe("CONSOLIDADA");
  });

  it("acompanha troca de série e de turma", () => {
    const result = parseTeacherAssignmentReportText(report(
      "ENSINO MÉDIO - 3ª SÉRIE",
      "EMVES3C Turno: VESPERTINO Saldo de Vagas: 12",
      "FÍSICA 2 9999999 /1 PROFESSOR FICTICIO ALFA ABERTA",
      "EJA - MODULAR - ENSINO MEDIO - EJA ENSINO MÉDIO (1ª A 3ª SÉRIE)",
      "EJAMNOTEJAEA-LING Turno: NOTURNO Saldo de Vagas: 20",
      "QUÍMICA 2 9999999 /1 PROFESSOR FICTICIO BETA CONSOLIDADA",
    ));
    expect(result.rows.map((row) => [row.serie, row.turma, row.turno])).toEqual([
      ["ENSINO MÉDIO - 3ª SÉRIE", "EMVES3C", "VESPERTINO"],
      ["EJA - MODULAR - ENSINO MEDIO - EJA ENSINO MÉDIO (1ª A 3ª SÉRIE)", "EJAMNOTEJAEA-LING", "NOTURNO"],
    ]);
  });

  it("ignora cabeçalho repetido, linha Curricular e quebra de página", () => {
    const result = parseTeacherAssignmentReportText(report(
      "ENSINO MÉDIO - 1ª SÉRIE",
      COLUMNS,
      "EMMAT1A Turno: MATUTINO Saldo de Vagas: 6",
      "ARTES 1 9999999 /1 PROFESSOR FICTICIO ALFA ABERTA",
      "\fBIOLOGIA 2 9999999 /1 PROFESSOR FICTICIO BETA ABERTA",
      "ENSINO MÉDIO - 2ª SÉRIE",
      COLUMNS,
      "EMMAT2A Turno: MATUTINO Saldo de Vagas: 3",
      "QUÍMICA 2 9999999 /1 PROFESSOR FICTICIO ALFA ABERTA",
    ));
    expect(result.issues).toEqual([]);
    expect(result.rows.map((row) => row.componente)).toEqual(["ARTES", "BIOLOGIA", "QUÍMICA"]);
    expect(result.rows[2].turma).toBe("EMMAT2A");
  });

  it("bloqueia linha não classificada", () => {
    const result = parseTeacherAssignmentReportText(report(
      "ENSINO MÉDIO - 1ª SÉRIE",
      "EMMAT1A Turno: MATUTINO Saldo de Vagas: 6",
      "ARTES 1 9999999 /1 PROFESSOR FICTICIO ALFA ABERTA",
      "observação inesperada 123",
    ));
    expect(result.issues.some((issue) => issue.code === "UNCLASSIFIED_LINE" && issue.severity === "error" && issue.line)).toBe(true);
  });

  it("bloqueia ano ou escola diferentes", () => {
    const issues = validateReportHeader({ schoolYear: 2025, schoolName: "ESCOLA ESTADUAL OUTRA ESCOLA" }, 2026);
    expect(issues.map((issue) => issue.code)).toEqual(["SCHOOL_YEAR_MISMATCH", "SCHOOL_MISMATCH"]);
    expect(validateReportHeader({ schoolYear: 2026, schoolName: "Escola Estadual Prof. Jose Felix de Carvalho Alves" }, 2026)).toEqual([]);
  });
});
