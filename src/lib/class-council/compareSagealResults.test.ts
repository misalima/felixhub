import { describe, expect, it } from "vitest";
import { evaluateClosingStudent } from "./closingCouncil";
import { compareClassWithSagealMap, type CouncilClassMonitoringStudentInput } from "./compareSagealResults";
import type { ParsedSagealGradeMap, ParsedSagealSubjectGrade } from "@/types/closing-monitoring";

function cell(value: number | null, raw?: string | null) {
  return { value, raw: raw !== undefined ? raw : value === null ? "-" : value.toFixed(1).replace(".", ",") };
}

function sagealGrade(
  subjectKey: string,
  subjectName: string,
  values: { b1?: number | null; b2?: number | null; b3?: number | null; b4?: number | null; ma?: number | null; ef?: number | null; mf?: number | null; rawMf?: string | null },
): ParsedSagealSubjectGrade {
  return {
    subjectKey,
    subjectName,
    b1: cell(values.b1 !== undefined ? values.b1 : 6),
    b2: cell(values.b2 !== undefined ? values.b2 : 6),
    b3: cell(values.b3 !== undefined ? values.b3 : 6),
    b4: cell(values.b4 !== undefined ? values.b4 : 6),
    ma: cell(values.ma !== undefined ? values.ma : 6),
    ef: cell(values.ef !== undefined ? values.ef : null),
    mf: cell(values.mf !== undefined ? values.mf : 6, values.rawMf),
  };
}

function buildCouncilStudent(params: {
  id: string;
  name: string;
  gradeLevel: 1 | 2 | 3;
  subjects: Array<{ id: string; name: string; grades: [number | null, number | null, number | null, number | null] }>;
  approvedIds?: string[];
  failedIds?: string[];
  pendingIds?: string[];
  override?: "approved" | "partial_progression" | "failed_grade" | "failed_attendance" | "conditional_approval" | null;
  attendanceRate?: number | null;
  attendanceSituation?: "regular" | "infrequent" | "dropout" | "transferred";
}): CouncilClassMonitoringStudentInput {
  const results = params.subjects.flatMap((subject) =>
    subject.grades.map((grade, idx) => ({
      subjectId: subject.id,
      subjectName: subject.name,
      term: idx + 1,
      grade,
      gradeMarker: null,
    })),
  );
  const evaluation = evaluateClosingStudent({
    gradeLevel: params.gradeLevel,
    attendanceRate: params.attendanceRate ?? 95,
    enrollmentStatus: "MATRICULADO",
    attendanceSituation: params.attendanceSituation ?? "regular",
    finalResultOverride: params.override ?? null,
    manualAdjustmentSubjectIds: params.approvedIds ?? [],
    failedSubjectIds: params.failedIds ?? [],
    manualAllowFinalExamSubjectIds: params.pendingIds ?? [],
    results,
  });

  return {
    enrollmentId: `enr-${params.id}`,
    studentId: `stu-${params.id}`,
    enrollmentNumber: `202600${params.id}`,
    name: params.name,
    evaluation,
  };
}

describe("compareClassWithSagealMap", () => {
  it("detecta o caso crítico: aluno aprovado direto no conselho mas com progressão parcial no sistema", () => {
    const student = buildCouncilStudent({
      id: "1",
      name: "JOÃO PEDRO",
      gradeLevel: 1,
      subjects: [
        { id: "mat", name: "MATEMÁTICA", grades: [5, 5, 5, 5] },
        { id: "por", name: "LÍNGUA PORTUGUESA E SUAS LITERATURAS", grades: [7, 7, 7, 7] },
      ],
      approvedIds: ["mat"], // Aprovado pelo conselho em Matemática -> resultado final: Aprovado
    });

    const map: ParsedSagealGradeMap = {
      classCode: "EMMAT1A",
      classDisplayName: "1MA",
      sourceGeneratedAt: null,
      schoolYear: 2026,
      subjects: [
        { key: "matematica", name: "MATEMÁTICA" },
        { key: "lingua portuguesa", name: "LÍNGUA PORTUGUESA" },
      ],
      students: [
        {
          rowNumber: 1,
          enrollmentNumber: null,
          name: "JOÃO PEDRO",
          normalizedName: "JOAO PEDRO",
          systemSituationText: null,
          grades: [
            sagealGrade("matematica", "MATEMÁTICA", { b1: 5, b2: 5, b3: 5, b4: 5, ma: 5, ef: null, mf: 5 }),
            sagealGrade("lingua portuguesa", "LÍNGUA PORTUGUESA", { b1: 7, b2: 7, b3: 7, b4: 7, ma: 7, ef: null, mf: 7 }),
          ],
        },
      ],
      warnings: [],
      errors: [],
    };

    const result = compareClassWithSagealMap([student], map, { gradeLevel: 1 });
    expect(result.matchedStudents).toBe(0);
    expect(result.divergentStudents).toBe(1);
    expect(result.criticalStudents).toBe(1);
    expect(result.students[0].isCriticalApprovalMismatch).toBe(true);
    expect(result.students[0].councilStatus).toBe("approved");
    expect(result.students[0].systemStatus).toBe("partial_progression");
    expect(result.students[0].items).toHaveLength(1);
    expect(result.students[0].items[0].subjectName).toBe("MATEMÁTICA");
    expect(result.students[0].items[0].mf).toBe(5);
  });

  it("marca como conferido e igual quando todas as notas e recuperação final batem com o conselho", () => {
    const approvedStudent = buildCouncilStudent({
      id: "1",
      name: "ANA SILVA",
      gradeLevel: 1,
      subjects: [
        { id: "mat", name: "MATEMÁTICA", grades: [5, 5, 5, 5] },
        { id: "por", name: "LÍNGUA PORTUGUESA", grades: [8, 8, 8, 8] },
      ],
      approvedIds: ["mat"],
    });
    const ppStudent = buildCouncilStudent({
      id: "2",
      name: "BRUNO LIMA",
      gradeLevel: 1,
      subjects: [
        { id: "mat", name: "MATEMÁTICA", grades: [2, 2, 2, 2] },
        { id: "por", name: "LÍNGUA PORTUGUESA", grades: [7, 7, 7, 7] },
      ],
    });

    const map: ParsedSagealGradeMap = {
      classCode: "EMMAT1A",
      classDisplayName: "1MA",
      sourceGeneratedAt: null,
      schoolYear: 2026,
      subjects: [
        { key: "matematica", name: "MATEMÁTICA" },
        { key: "lingua portuguesa", name: "LÍNGUA PORTUGUESA" },
      ],
      students: [
        {
          rowNumber: 1,
          enrollmentNumber: null,
          name: "ANA SILVA",
          normalizedName: "ANA SILVA",
          systemSituationText: null,
          grades: [
            // Aprovada via EF no SAGEAL -> MF = 6.1 >= 6.0
            sagealGrade("matematica", "MATEMÁTICA", { b1: 5, b2: 5, b3: 5, b4: 5, ma: 5, ef: 7.5, mf: 6.1 }),
            sagealGrade("lingua portuguesa", "LÍNGUA PORTUGUESA", { ma: 8, mf: 8 }),
          ],
        },
        {
          rowNumber: 2,
          enrollmentNumber: null,
          name: "BRUNO LIMA",
          normalizedName: "BRUNO LIMA",
          systemSituationText: null,
          grades: [
            sagealGrade("matematica", "MATEMÁTICA", { b1: 2, b2: 2, b3: 2, b4: 2, ma: 2, ef: null, mf: 2 }),
            sagealGrade("lingua portuguesa", "LÍNGUA PORTUGUESA", { ma: 7, mf: 7 }),
          ],
        },
      ],
      warnings: [],
      errors: [],
    };

    const result = compareClassWithSagealMap([approvedStudent, ppStudent], map, { gradeLevel: 1 });
    expect(result.checkedStudents).toBe(2);
    expect(result.matchedStudents).toBe(2);
    expect(result.divergentStudents).toBe(0);
    expect(result.students).toEqual([]);
  });

  it("ignora disciplina que o professor já aprovou no SAGEAL mesmo se estava para reprovar no Conselho, mas mantém divergência na que precisa aprovar", () => {
    const student = buildCouncilStudent({
      id: "3",
      name: "CARLOS SOUZA",
      gradeLevel: 2,
      subjects: [
        { id: "fis", name: "FÍSICA", grades: [4, 4, 4, 4] },
        { id: "qui", name: "QUÍMICA", grades: [4, 4, 4, 4] },
      ],
      approvedIds: ["qui"],
      failedIds: ["fis"],
    });

    const map: ParsedSagealGradeMap = {
      classCode: "EMMAT2A",
      classDisplayName: "2MA",
      sourceGeneratedAt: null,
      schoolYear: 2026,
      subjects: [
        { key: "fisica", name: "FÍSICA" },
        { key: "quimica", name: "QUÍMICA" },
      ],
      students: [
        {
          rowNumber: 1,
          enrollmentNumber: null,
          name: "CARLOS SOUZA",
          normalizedName: "CARLOS SOUZA",
          systemSituationText: null,
          grades: [
            // Física já foi aprovada pelo professor -> ignorada (não reverte aprovação)
            // Química foi aprovada pelo Conselho mas está reprovada no SAGEAL -> precisa aparecer
            sagealGrade("fisica", "FÍSICA", { b1: 4, b2: 4, b3: 4, b4: 4, ma: 4, ef: 9, mf: 6.1 }),
            sagealGrade("quimica", "QUÍMICA", { b1: 4, b2: 4, b3: 4, b4: 4, ma: 4, ef: 4, mf: 4 }),
          ],
        },
      ],
      warnings: [],
      errors: [],
    };

    const result = compareClassWithSagealMap([student], map, { gradeLevel: 2 });
    expect(result.divergentStudents).toBe(1);
    expect(result.students[0].councilStatus).toBe("partial_progression");
    expect(result.students[0].councilFailedSubjects).toEqual(["FÍSICA"]);
    expect(result.students[0].systemStatus).toBe("partial_progression");
    expect(result.students[0].items.map((item) => item.subjectName)).toEqual(["QUÍMICA"]);
  });

  it("não gera falso positivo para transferidos e preserva estado marcado + alerta se corrigido antes de novo mapa", () => {
    const transferred = buildCouncilStudent({
      id: "4",
      name: "DANIELA TRANSFERIDA",
      gradeLevel: 1,
      attendanceSituation: "transferred",
      subjects: [{ id: "mat", name: "MATEMÁTICA", grades: [2, null, null, null] }],
    });
    const active = buildCouncilStudent({
      id: "5",
      name: "EDUARDO ALVES",
      gradeLevel: 3,
      subjects: [{ id: "mat", name: "MATEMÁTICA", grades: [5, 5, 5, 5] }],
      approvedIds: ["mat"],
    });

    const map: ParsedSagealGradeMap = {
      classCode: "EMMAT3A",
      classDisplayName: "3MA",
      sourceGeneratedAt: null,
      schoolYear: 2026,
      subjects: [{ key: "matematica", name: "MATEMÁTICA" }],
      students: [
        {
          rowNumber: 1,
          enrollmentNumber: null,
          name: "EDUARDO ALVES",
          normalizedName: "EDUARDO ALVES",
          systemSituationText: null,
          grades: [sagealGrade("matematica", "MATEMÁTICA", { ma: 5, ef: null, mf: 5 })],
        },
      ],
      warnings: [],
      errors: [],
    };

    const persisted = new Map([
      [
        "enrollment:enr-5:subject:mat",
        { status: "corrected" as const, updatedAt: "2026-12-24T09:00:00Z", updatedByName: "Coordenação" },
      ],
    ]);

    const result = compareClassWithSagealMap([transferred, active], map, {
      gradeLevel: 3,
      lastUploadedAt: "2026-12-24T10:00:00Z",
      persistedStates: persisted,
    });
    expect(result.matchedStudents).toBe(1); // transferida não gera divergência
    expect(result.divergentStudents).toBe(1);
    expect(result.students[0].systemStatus).toBe("failed_grade"); // 3ª série não tem PP
    expect(result.students[0].items[0].status).toBe("corrected");
    expect(result.students[0].items[0].staleCorrected).toBe(true);
  });

  it("trata Projeto de Vida sem notas bimestrais (MA/EF/MF 0,0) como não avaliado e detecta EF=0,0 / MF=0,0 com MA 5,9", () => {
    const beatriz = buildCouncilStudent({
      id: "1",
      name: "BEATRIZ GABRIELA DA SILVA",
      gradeLevel: 1,
      subjects: [
        { id: "art", name: "ARTES", grades: [8.2, 8.4, 8.6, 9.0] },
        { id: "pv", name: "PROJETO DE VIDA", grades: [null, null, null, null] },
        { id: "soc", name: "SOCIOLOGIA", grades: [8.1, 8.1, 9.3, 8.5] },
      ],
    });
    const mariaElayne = buildCouncilStudent({
      id: "43",
      name: "MARIA ELAYNE FARIAS DA SILVA",
      gradeLevel: 1,
      subjects: [
        { id: "art", name: "ARTES", grades: [6.0, 6.0, 6.0, 6.0] },
        { id: "pv", name: "PROJETO DE VIDA", grades: [null, null, null, null] },
        { id: "soc", name: "SOCIOLOGIA", grades: [7.7, 7.7, 0.0, 8.0] },
      ],
      approvedIds: ["soc"], // Conselho aprovou direto em Sociologia
    });

    const map: ParsedSagealGradeMap = {
      classCode: "EMMAT1A",
      classDisplayName: "1MA",
      sourceGeneratedAt: null,
      schoolYear: 2026,
      subjects: [
        { key: "artes", name: "ARTES" },
        { key: "projeto de vida", name: "PROJETO DE VIDA" },
        { key: "sociologia", name: "SOCIOLOGIA" },
      ],
      students: [
        {
          rowNumber: 1,
          enrollmentNumber: null,
          name: "BEATRIZ GABRIELA DA SILVA",
          normalizedName: "BEATRIZ GABRIELA DA SILVA",
          systemSituationText: null,
          grades: [
            sagealGrade("artes", "ARTES", { b1: 8.2, b2: 8.4, b3: 8.6, b4: 9.0, ma: 8.6, ef: 0, mf: 8.6 }),
            sagealGrade("projeto de vida", "PROJETO DE VIDA", { b1: null, b2: null, b3: null, b4: null, ma: 0, ef: 0, mf: 0 }),
            sagealGrade("sociologia", "SOCIOLOGIA", { b1: 8.1, b2: 8.1, b3: 9.3, b4: 8.5, ma: 8.5, ef: 0, mf: 8.5 }),
          ],
        },
        {
          rowNumber: 43,
          enrollmentNumber: null,
          name: "MARIA ELAYNE FARIAS DA SILVA",
          normalizedName: "MARIA ELAYNE FARIAS DA SILVA",
          systemSituationText: null,
          grades: [
            sagealGrade("artes", "ARTES", { b1: 6.0, b2: 6.0, b3: 6.0, b4: 6.0, ma: 6.0, ef: 0, mf: 6.0 }),
            sagealGrade("projeto de vida", "PROJETO DE VIDA", { b1: null, b2: null, b3: null, b4: null, ma: 0, ef: 0, mf: 0 }),
            sagealGrade("sociologia", "SOCIOLOGIA", { b1: 7.7, b2: 7.7, b3: 0.0, b4: 8.0, ma: 5.9, ef: 0, mf: 0 }),
          ],
        },
      ],
      warnings: [],
      errors: [],
    };

    const result = compareClassWithSagealMap([beatriz, mariaElayne], map, { gradeLevel: 1 });
    expect(result.matchedStudents).toBe(1); // Beatriz conferida e igual (sem falso positivo em Projeto de Vida!)
    expect(result.divergentStudents).toBe(1); // Apenas Maria Elayne
    expect(result.criticalStudents).toBe(1);
    expect(result.students[0].studentName).toBe("MARIA ELAYNE FARIAS DA SILVA");
    expect(result.students[0].councilStatus).toBe("approved");
    expect(result.students[0].systemStatus).toBe("partial_progression");
    expect(result.students[0].items).toHaveLength(1);
    expect(result.students[0].items[0].subjectName).toBe("SOCIOLOGIA");
    expect(result.students[0].items[0].systemSubjectLabel).toContain("Sem nota de rec. final");
  });

  it("ignora prova pendente como divergência quando o estudante já está reprovado no Conselho e no SAGEAL (5+ na 1ª/2ª ou 1+ na 3ª)", () => {
    const retainedFirstGrade = buildCouncilStudent({
      id: "10",
      name: "PEDRO RETIDO",
      gradeLevel: 1,
      subjects: [
        { id: "s1", name: "ARTES", grades: [1, 1, 1, 1] },
        { id: "s2", name: "BIOLOGIA", grades: [1, 1, 1, 1] },
        { id: "s3", name: "FILOSOFIA", grades: [1, 1, 1, 1] },
        { id: "s4", name: "FÍSICA", grades: [1, 1, 1, 1] },
        { id: "s5", name: "QUÍMICA", grades: [1, 1, 1, 1] },
        // Prova pendente no Conselho (MA 4.5, sem decisão): fica a critério do professor
        { id: "s6", name: "GEOGRAFIA", grades: [4, 5, 4, 5] },
      ],
    });

    const mapFirstGrade: ParsedSagealGradeMap = {
      classCode: "EMMAT1A",
      classDisplayName: "1MA",
      sourceGeneratedAt: null,
      schoolYear: 2026,
      subjects: [
        { key: "artes", name: "ARTES" },
        { key: "biologia", name: "BIOLOGIA" },
        { key: "filosofia", name: "FILOSOFIA" },
        { key: "fisica", name: "FÍSICA" },
        { key: "quimica", name: "QUÍMICA" },
        { key: "geografia", name: "GEOGRAFIA" },
      ],
      students: [
        {
          rowNumber: 1,
          enrollmentNumber: null,
          name: "PEDRO RETIDO",
          normalizedName: "PEDRO RETIDO",
          systemSituationText: null,
          grades: [
            sagealGrade("artes", "ARTES", { ma: 1, ef: 0, mf: 1 }),
            sagealGrade("biologia", "BIOLOGIA", { ma: 1, ef: 0, mf: 1 }),
            sagealGrade("filosofia", "FILOSOFIA", { ma: 1, ef: 0, mf: 1 }),
            sagealGrade("fisica", "FÍSICA", { ma: 1, ef: 0, mf: 1 }),
            sagealGrade("quimica", "QUÍMICA", { ma: 1, ef: 0, mf: 1 }),
            // Mesmo com professor aprovando Geografia na final, o aluno continua Reprovado no SAGEAL
            sagealGrade("geografia", "GEOGRAFIA", { b1: 4, b2: 5, b3: 4, b4: 5, ma: 4.5, ef: 8.5, mf: 6.2 }),
          ],
        },
      ],
      warnings: [],
      errors: [],
    };

    const res1 = compareClassWithSagealMap([retainedFirstGrade], mapFirstGrade, { gradeLevel: 1 });
    expect(res1.matchedStudents).toBe(1);
    expect(res1.divergentStudents).toBe(0);

    const retainedThirdGrade = buildCouncilStudent({
      id: "11",
      name: "SOFIA TERCEIRO",
      gradeLevel: 3,
      subjects: [
        { id: "s1", name: "FÍSICA", grades: [1, 1, 1, 1] },
        { id: "s2", name: "GEOGRAFIA", grades: [5, 5, 5, 5] }, // prova pendente
      ],
    });
    const mapThirdGrade: ParsedSagealGradeMap = {
      classCode: "EMMAT3A",
      classDisplayName: "3MA",
      sourceGeneratedAt: null,
      schoolYear: 2026,
      subjects: [
        { key: "fisica", name: "FÍSICA" },
        { key: "geografia", name: "GEOGRAFIA" },
      ],
      students: [
        {
          rowNumber: 1,
          enrollmentNumber: null,
          name: "SOFIA TERCEIRO",
          normalizedName: "SOFIA TERCEIRO",
          systemSituationText: null,
          grades: [
            sagealGrade("fisica", "FÍSICA", { ma: 1, ef: 0, mf: 1 }),
            sagealGrade("geografia", "GEOGRAFIA", { ma: 5, ef: 0, mf: 0 }),
          ],
        },
      ],
      warnings: [],
      errors: [],
    };
    const res3 = compareClassWithSagealMap([retainedThirdGrade], mapThirdGrade, { gradeLevel: 3 });
    expect(res3.matchedStudents).toBe(1);
    expect(res3.divergentStudents).toBe(0);
  });

  it("ignora prova pendente implícita em Progressão Parcial no SAGEAL, mas mantém a explícita", () => {
    const implicitPpStudent = buildCouncilStudent({
      id: "12",
      name: "LAURA IMPLÍCITA",
      gradeLevel: 1,
      subjects: [
        { id: "soc", name: "SOCIOLOGIA", grades: [2, 2, 2, 2] }, // reprovada direto
        { id: "fis", name: "FÍSICA", grades: [4, 4, 4, 4] }, // prova pendente implícita (sem clique manual)
      ],
    });
    const explicitPpStudent = buildCouncilStudent({
      id: "13",
      name: "RENILDO EXPLÍCITO",
      gradeLevel: 1,
      subjects: [
        { id: "soc", name: "SOCIOLOGIA", grades: [2, 2, 2, 2] }, // reprovada direto
        { id: "fis", name: "FÍSICA", grades: [4, 4, 4, 4] }, // prova pendente explícita
      ],
      pendingIds: ["fis"],
    });

    const map: ParsedSagealGradeMap = {
      classCode: "EMMAT1A",
      classDisplayName: "1MA",
      sourceGeneratedAt: null,
      schoolYear: 2026,
      subjects: [
        { key: "sociologia", name: "SOCIOLOGIA" },
        { key: "fisica", name: "FÍSICA" },
      ],
      students: [
        {
          rowNumber: 1,
          enrollmentNumber: null,
          name: "LAURA IMPLÍCITA",
          normalizedName: "LAURA IMPLICITA",
          systemSituationText: null,
          grades: [
            sagealGrade("sociologia", "SOCIOLOGIA", { ma: 2, ef: 0, mf: 2 }),
            sagealGrade("fisica", "FÍSICA", { ma: 4, ef: 0, mf: 0 }),
          ],
        },
        {
          rowNumber: 2,
          enrollmentNumber: null,
          name: "RENILDO EXPLÍCITO",
          normalizedName: "RENILDO EXPLICITO",
          systemSituationText: null,
          grades: [
            sagealGrade("sociologia", "SOCIOLOGIA", { ma: 2, ef: 0, mf: 2 }),
            sagealGrade("fisica", "FÍSICA", { ma: 4, ef: 0, mf: 0 }),
          ],
        },
      ],
      warnings: [],
      errors: [],
    };

    const result = compareClassWithSagealMap([implicitPpStudent, explicitPpStudent], map, { gradeLevel: 1 });
    expect(result.matchedStudents).toBe(1); // Laura ignorada
    expect(result.divergentStudents).toBe(1); // Renildo mantido (explícita)
    expect(result.students[0].studentName).toBe("RENILDO EXPLÍCITO");
    expect(result.students[0].councilFailedSubjects).toEqual(["SOCIOLOGIA"]);
  });

  it("ignora prova pendente quando aluno foi reprovado via seletor geral no Conselho e já está reprovado no SAGEAL", () => {
    const manualFailed = buildCouncilStudent({
      id: "14",
      name: "MARCOS REPROVADO",
      gradeLevel: 1,
      override: "failed_grade",
      subjects: [
        { id: "s1", name: "FILOSOFIA", grades: [2, 2, 2, 2] },
        { id: "s2", name: "FÍSICA", grades: [4, 4, 4, 4] },
        { id: "s3", name: "PORTUGUÊS", grades: [4, 4, 4, 4] },
        { id: "s4", name: "MATEMÁTICA", grades: [4, 4, 4, 4] },
        { id: "s5", name: "SOCIOLOGIA", grades: [5, 5, 5, 5] },
      ],
    });
    const map: ParsedSagealGradeMap = {
      classCode: "EMMAT1A",
      classDisplayName: "1MA",
      sourceGeneratedAt: null,
      schoolYear: 2026,
      subjects: [
        { key: "filosofia", name: "FILOSOFIA" },
        { key: "fisica", name: "FÍSICA" },
        { key: "portugues", name: "PORTUGUÊS" },
        { key: "matematica", name: "MATEMÁTICA" },
        { key: "sociologia", name: "SOCIOLOGIA" },
      ],
      students: [
        {
          rowNumber: 1,
          enrollmentNumber: null,
          name: "MARCOS REPROVADO",
          normalizedName: "MARCOS REPROVADO",
          systemSituationText: null,
          grades: [
            sagealGrade("filosofia", "FILOSOFIA", { ma: 2, ef: 0, mf: 2 }),
            sagealGrade("fisica", "FÍSICA", { ma: 4, ef: 0, mf: 0 }),
            sagealGrade("portugues", "PORTUGUÊS", { ma: 4, ef: 0, mf: 4 }),
            sagealGrade("matematica", "MATEMÁTICA", { ma: 4, ef: 0, mf: 4 }),
            sagealGrade("sociologia", "SOCIOLOGIA", { ma: 5, ef: 0, mf: 0 }),
          ],
        },
      ],
      warnings: [],
      errors: [],
    };
    const result = compareClassWithSagealMap([manualFailed], map, { gradeLevel: 1 });
    expect(result.matchedStudents).toBe(1);
    expect(result.divergentStudents).toBe(0);
  });

  it("classifica como observação (fora das divergências) disciplina aprovada no Conselho para aluno já retido no Conselho e no SAGEAL", () => {
    const retained1st = buildCouncilStudent({
      id: "20",
      name: "ALUNO RETIDO 1A",
      gradeLevel: 1,
      subjects: [
        { id: "s1", name: "ARTES", grades: [2, 2, 2, 2] },
        { id: "s2", name: "BIOLOGIA", grades: [2, 2, 2, 2] },
        { id: "s3", name: "FILOSOFIA", grades: [2, 2, 2, 2] },
        { id: "s4", name: "FÍSICA", grades: [2, 2, 2, 2] },
        { id: "s5", name: "QUÍMICA", grades: [2, 2, 2, 2] },
        { id: "s6", name: "HISTÓRIA", grades: [5, 5, 5, 5] },
      ],
      approvedIds: ["s6"], // Aprovado no conselho em História, mas já reprovado em 5 disciplinas
    });

    const map1st: ParsedSagealGradeMap = {
      classCode: "EMMAT1A",
      classDisplayName: "1MA",
      sourceGeneratedAt: null,
      schoolYear: 2026,
      subjects: [
        { key: "artes", name: "ARTES" },
        { key: "biologia", name: "BIOLOGIA" },
        { key: "filosofia", name: "FILOSOFIA" },
        { key: "fisica", name: "FÍSICA" },
        { key: "quimica", name: "QUÍMICA" },
        { key: "historia", name: "HISTÓRIA" },
      ],
      students: [
        {
          rowNumber: 1,
          enrollmentNumber: null,
          name: "ALUNO RETIDO 1A",
          normalizedName: "ALUNO RETIDO 1A",
          systemSituationText: null,
          grades: [
            sagealGrade("artes", "ARTES", { ma: 2, ef: 0, mf: 2 }),
            sagealGrade("biologia", "BIOLOGIA", { ma: 2, ef: 0, mf: 2 }),
            sagealGrade("filosofia", "FILOSOFIA", { ma: 2, ef: 0, mf: 2 }),
            sagealGrade("fisica", "FÍSICA", { ma: 2, ef: 0, mf: 2 }),
            sagealGrade("quimica", "QUÍMICA", { ma: 2, ef: 0, mf: 2 }),
            sagealGrade("historia", "HISTÓRIA", { ma: 5, ef: 0, mf: 5 }),
          ],
        },
      ],
      warnings: [],
      errors: [],
    };

    const res1 = compareClassWithSagealMap([retained1st], map1st, { gradeLevel: 1 });
    expect(res1.matchedStudents).toBe(1);
    expect(res1.divergentStudents).toBe(0);
    expect(res1.students).toEqual([]);
    expect(res1.observationStudents).toBe(1);
    expect(res1.observationItemsCount).toBe(1);
    expect(res1.observationStudentRows).toHaveLength(1);
    expect(res1.observationStudentRows[0].items[0].subjectName).toBe("HISTÓRIA");
    expect(res1.observationStudentRows[0].items[0].isObservationOnly).toBe(true);

    const retained3rd = buildCouncilStudent({
      id: "21",
      name: "ALUNO RETIDO 3A",
      gradeLevel: 3,
      subjects: [
        { id: "s1", name: "MATEMÁTICA", grades: [2, 2, 2, 2] }, // 1 reprovação já retém no 3º ano
        { id: "s2", name: "GEOGRAFIA", grades: [5, 5, 5, 5] },
      ],
      approvedIds: ["s2"],
    });
    const map3rd: ParsedSagealGradeMap = {
      classCode: "EMMAT3A",
      classDisplayName: "3MA",
      sourceGeneratedAt: null,
      schoolYear: 2026,
      subjects: [
        { key: "matematica", name: "MATEMÁTICA" },
        { key: "geografia", name: "GEOGRAFIA" },
      ],
      students: [
        {
          rowNumber: 1,
          enrollmentNumber: null,
          name: "ALUNO RETIDO 3A",
          normalizedName: "ALUNO RETIDO 3A",
          systemSituationText: null,
          grades: [
            sagealGrade("matematica", "MATEMÁTICA", { ma: 2, ef: 0, mf: 2 }),
            sagealGrade("geografia", "GEOGRAFIA", { ma: 5, ef: 0, mf: 0 }),
          ],
        },
      ],
      warnings: [],
      errors: [],
    };
    const res3 = compareClassWithSagealMap([retained3rd], map3rd, { gradeLevel: 3 });
    expect(res3.matchedStudents).toBe(1);
    expect(res3.divergentStudents).toBe(0);
    expect(res3.observationStudents).toBe(1);
    expect(res3.observationStudentRows[0].items[0].subjectName).toBe("GEOGRAFIA");
    expect(res3.observationStudentRows[0].items[0].isObservationOnly).toBe(true);
  });
});
