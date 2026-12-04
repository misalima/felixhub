import { describe, expect, it } from "vitest";
import {
  calculateRequiredFinalExamGrade,
  compareFinalStudentPriority,
  evaluateFinalStudent,
  finalStatusLabel,
  isFormativeItinerarySubject,
  summarizeFinalCouncil,
  type FinalStudentInput,
} from "./finalCouncil";

function subjectResults(
  subjectId: string,
  subjectName: string,
  grades: Array<number | null>,
  markers: Array<string | null> = [],
) {
  return grades.map((grade, index) => ({
    subjectId,
    subjectName,
    term: index + 1,
    grade,
    gradeMarker: markers[index] ?? null,
  }));
}

function makeStudent(overrides: Partial<FinalStudentInput> = {}): FinalStudentInput {
  return {
    gradeLevel: 1,
    attendanceRate: 90,
    enrollmentStatus: "MATRICULADO",
    attendanceSituation: "regular",
    results: [
      ...subjectResults("mat", "MATEMÁTICA", [6, 6, 6, 6]),
      ...subjectResults("por", "LÍNGUA PORTUGUESA E SUAS LITERATURAS", [7, 7, 7, 7]),
    ],
    ...overrides,
  };
}

describe("cálculo de recuperação final (SEDUC-AL)", () => {
  it("calcula a nota necessária pela fórmula (42 - soma) / 3 com arredondamento para cima em 1 casa", () => {
    expect(calculateRequiredFinalExamGrade(12)).toBe(10);
    expect(calculateRequiredFinalExamGrade(18)).toBe(8);
    expect(calculateRequiredFinalExamGrade(21)).toBe(7);
    expect(calculateRequiredFinalExamGrade(23.9)).toBe(6.1);
    expect(calculateRequiredFinalExamGrade(16.5)).toBe(8.5);
    expect(calculateRequiredFinalExamGrade(16.4)).toBe(8.6);
    expect(calculateRequiredFinalExamGrade(11.9)).toBeNull();
    expect(calculateRequiredFinalExamGrade(24)).toBe(0);
  });
});

describe("identificação de itinerários formativos", () => {
  it("reconhece disciplinas de aprofundamento, práticas, PIT, TAC e Projeto de Vida", () => {
    expect(isFormativeItinerarySubject("Temas de Aprofundamento MAT e CNT")).toBe(true);
    expect(isFormativeItinerarySubject("Práticas de LGG e CHS no Território")).toBe(true);
    expect(isFormativeItinerarySubject("Práticas de Integração com o Território (PIT)")).toBe(true);
    expect(isFormativeItinerarySubject("Temas de Aprofundamento Curricular (TAC)")).toBe(true);
    expect(isFormativeItinerarySubject("Projeto de Vida")).toBe(true);
    expect(isFormativeItinerarySubject("Eletiva de Robótica")).toBe(true);
    expect(isFormativeItinerarySubject("Matemática")).toBe(false);
    expect(isFormativeItinerarySubject("Língua Portuguesa e suas Literaturas")).toBe(false);
    expect(isFormativeItinerarySubject("Educação Física")).toBe(false);
  });
});

describe("avaliação final do estudante no 4º bimestre", () => {
  it("aprova disciplina mesmo sem nota do 4º bimestre se já somou 24 pontos", () => {
    const evaluation = evaluateFinalStudent(makeStudent({
      results: subjectResults("mat", "MATEMÁTICA", [8, 8, 8, null], [null, null, null, "*"]),
    }));
    expect(evaluation.subjects[0].rawStatus).toBe("approved");
    expect(evaluation.subjects[0].annualAverage).toBeNull();
    expect(evaluation.subjects[0].missingPoints).toBe(0);
    expect(evaluation.status).toBe("approved");
    expect(evaluation.certainty).toBe("defined");
  });

  it("classifica como sem resultado quando falta nota mas ainda pode ir para a final (>= 12), e como reprovado só quando impossível alcançar 12", () => {
    const evaluation = evaluateFinalStudent(makeStudent({
      results: [
        ...subjectResults("mat", "MATEMÁTICA", [5, 5, 5, null], [null, null, null, "*"]), // 15 + 10 = 25 >= 12 => no_result
        ...subjectResults("qui", "QUÍMICA", [4, 4, 5, null], [null, null, null, "*"]), // 13 + 10 = 23 >= 12 => no_result (ainda pode ir para final)
        ...subjectResults("fis", "FÍSICA", [0.5, 0.5, 0.5, null], [null, null, null, "*"]), // 1.5 + 10 = 11.5 < 12 => failed
      ],
    }));
    const mat = evaluation.subjects.find((item) => item.subjectId === "mat")!;
    const qui = evaluation.subjects.find((item) => item.subjectId === "qui")!;
    const fis = evaluation.subjects.find((item) => item.subjectId === "fis")!;
    expect(mat.rawStatus).toBe("no_result");
    expect(qui.rawStatus).toBe("no_result");
    expect(fis.rawStatus).toBe("failed");
    expect(evaluation.status).toBe("partial_progression");
    expect(evaluation.certainty).toBe("defined"); // já tem 1 reprovada sem chance => não pode virar aprovado
  });

  it("nunca reprova o estudante por disciplinas sem nota do 4º bimestre que ainda têm chance de passar", () => {
    // 6 disciplinas sem nota no 4º bimestre, todas ainda podendo chegar a 24
    const pendingGrades1st = evaluateFinalStudent(makeStudent({
      gradeLevel: 1,
      results: [
        ...subjectResults("s1", "MATEMÁTICA", [6, 6, 6, null], [null, null, null, "*"]),
        ...subjectResults("s2", "FÍSICA", [6, 6, 6, null], [null, null, null, "*"]),
        ...subjectResults("s3", "QUÍMICA", [6, 6, 6, null], [null, null, null, "*"]),
        ...subjectResults("s4", "BIOLOGIA", [6, 6, 6, null], [null, null, null, "*"]),
        ...subjectResults("s5", "HISTÓRIA", [6, 6, 6, null], [null, null, null, "*"]),
        ...subjectResults("s6", "GEOGRAFIA", [6, 6, 6, null], [null, null, null, "*"]),
      ],
    }));
    expect(pendingGrades1st.status).toBe("no_result");
    expect(pendingGrades1st.countsAsFailed).toBe(false);
    expect(pendingGrades1st.countsInFlowDenominator).toBe(false);
    expect(pendingGrades1st.certainty).toBe("undefined");

    // 2 disciplinas sem nota no 4º bimestre na 1ª série => mesmo no pior caso fica <= 4, então garante fluxo positivo
    const guaranteedFlow1st = evaluateFinalStudent(makeStudent({
      gradeLevel: 1,
      results: [
        ...subjectResults("s1", "MATEMÁTICA", [6, 6, 6, null], [null, null, null, "*"]),
        ...subjectResults("s2", "FÍSICA", [6, 6, 6, null], [null, null, null, "*"]),
      ],
    }));
    expect(guaranteedFlow1st.status).toBe("no_result");
    expect(guaranteedFlow1st.countsAsFailed).toBe(false);
    expect(guaranteedFlow1st.countsInFlowDenominator).toBe(true);
    expect(guaranteedFlow1st.countsAsFlowApproved).toBe(true);

    // 3ª série com 1 disciplina sem nota e 0 reprovadas => sem resultado (não reprova!)
    const pending3rd = evaluateFinalStudent(makeStudent({
      gradeLevel: 3,
      results: [
        ...subjectResults("s1", "MATEMÁTICA", [6, 6, 6, null], [null, null, null, "*"]),
      ],
    }));
    expect(pending3rd.status).toBe("no_result");
    expect(pending3rd.countsAsFailed).toBe(false);
    expect(pending3rd.countsInFlowDenominator).toBe(false);
  });

  it("ignora disciplinas s/n no cálculo de aprovação", () => {
    const evaluation = evaluateFinalStudent(makeStudent({
      results: [
        ...subjectResults("mat", "MATEMÁTICA", [6, 6, 6, 6]),
        ...subjectResults("pv", "PROJETO DE VIDA", [null, null, null, null], ["s/n", "s/n", "s/n", "s/n"]),
      ],
    }));
    expect(evaluation.subjects.find((item) => item.subjectId === "pv")?.rawStatus).toBe("not_assessed");
    expect(evaluation.status).toBe("approved");
    expect(evaluation.adjustmentSubjects).toHaveLength(0);
    expect(evaluation.needsDeliberation).toBe(false);
  });

  it("aplica o switch de itinerários formativos corretamente sem gerar ajuste para itinerário sem nota lançada", () => {
    const input = makeStudent({
      results: [
        ...subjectResults("mat", "MATEMÁTICA", [6, 6, 6, 6]),
        ...subjectResults("tac", "TEMAS DE APROFUNDAMENTO CURRICULAR (TAC)", [4, 4, 4, 4]),
        ...subjectResults("pv", "PROJETO DE VIDA", [5, 5, 5, 5]),
        ...subjectResults("pit", "PRÁTICAS DE INTEGRAÇÃO COM O TERRITÓRIO (PIT)", [6, 6, 6, null], [null, null, null, "*"]),
      ],
    });

    const ignoringItineraries = evaluateFinalStudent(input, { considerFormativeItineraries: false });
    expect(ignoringItineraries.status).toBe("approved");
    expect(ignoringItineraries.approvedWithAdjustment).toBe(true);
    expect(ignoringItineraries.adjustmentSubjects.map((item) => item.subjectId).sort()).toEqual(["pv", "tac"]);
    expect(ignoringItineraries.adjustmentSubjects.every((item) => item.adjustmentSource === "itinerary")).toBe(true);
    const pitIgnored = ignoringItineraries.subjects.find((item) => item.subjectId === "pit")!;
    expect(pitIgnored.rawStatus).toBe("no_result");
    expect(pitIgnored.needsAdjustment).toBe(false);
    expect(pitIgnored.countsAsPending).toBe(false);

    // Estudante aprovado na FGB com apenas um itinerário sem nota no 4º bimestre não precisa de ajuste nem deliberação
    const onlyItineraryNoResult = evaluateFinalStudent(makeStudent({
      results: [
        ...subjectResults("mat", "MATEMÁTICA", [6, 6, 6, 6]),
        ...subjectResults("pit", "PRÁTICAS DE INTEGRAÇÃO COM O TERRITÓRIO (PIT)", [6, 6, 6, null], [null, null, null, "*"]),
      ],
    }), { considerFormativeItineraries: false });
    expect(onlyItineraryNoResult.status).toBe("approved");
    expect(onlyItineraryNoResult.adjustmentSubjects).toHaveLength(0);
    expect(onlyItineraryNoResult.needsDeliberation).toBe(false);

    const consideringItineraries = evaluateFinalStudent(input, { considerFormativeItineraries: true });
    expect(consideringItineraries.status).toBe("partial_progression");
    expect(consideringItineraries.certainty).toBe("undefined");
    expect(consideringItineraries.adjustmentSubjects).toHaveLength(0);
  });

  it("permite marcar ajuste manual inclusive em disciplina abaixo de 12 pontos e na 3ª série", () => {
    const input = makeStudent({
      gradeLevel: 3,
      manualAdjustmentSubjectIds: ["fis"],
      results: [
        ...subjectResults("mat", "MATEMÁTICA", [6, 6, 6, 6]),
        ...subjectResults("fis", "FÍSICA", [2, 2, 3, 2]), // 9 pontos (< 12)
      ],
    });
    const evaluation = evaluateFinalStudent(input);
    const fis = evaluation.subjects.find((item) => item.subjectId === "fis")!;
    expect(fis.rawStatus).toBe("failed");
    expect(fis.needsAdjustment).toBe(true);
    expect(fis.adjustmentSource).toBe("manual");
    expect(evaluation.status).toBe("approved");
    expect(evaluation.approvedWithAdjustment).toBe(true);
    expect(evaluation.certainty).toBe("defined");
  });

  it("sinaliza final difícil (> 8,5) em casos indefinidos", () => {
    const easy = evaluateFinalStudent(makeStudent({
      results: [
        ...subjectResults("mat", "MATEMÁTICA", [5, 5, 5, 5]), // 20 pts => precisa 7.4
      ],
    }));
    expect(easy.status).toBe("partial_progression");
    expect(easy.certainty).toBe("undefined");
    expect(easy.hasHardFinal).toBe(false);

    const hard = evaluateFinalStudent(makeStudent({
      results: [
        ...subjectResults("mat", "MATEMÁTICA", [4, 4, 4, 4]), // 16 pts => precisa 8.7
      ],
    }));
    expect(hard.status).toBe("partial_progression");
    expect(hard.certainty).toBe("undefined");
    expect(hard.hasHardFinal).toBe(true);
  });

  it("diferencia Reprovado por nota definido vs indefinido na 1ª/2ª série", () => {
    // 5 disciplinas em Rec. Final => se passar em 1, vai para PP (indefinido)
    const canRecover = evaluateFinalStudent(makeStudent({
      results: [
        ...subjectResults("s1", "MATEMÁTICA", [5, 5, 5, 5]),
        ...subjectResults("s2", "FÍSICA", [5, 5, 5, 5]),
        ...subjectResults("s3", "QUÍMICA", [5, 5, 5, 5]),
        ...subjectResults("s4", "BIOLOGIA", [5, 5, 5, 5]),
        ...subjectResults("s5", "HISTÓRIA", [5, 5, 5, 5]),
      ],
    }));
    expect(canRecover.status).toBe("failed_grade");
    expect(canRecover.certainty).toBe("undefined");
    expect(canRecover.hasHardFinal).toBe(false);

    // 5 disciplinas abaixo de 12 => mesmo com final em outras, não sai de Reprovado (definido)
    const cannotRecover = evaluateFinalStudent(makeStudent({
      results: [
        ...subjectResults("s1", "MATEMÁTICA", [2, 2, 2, 2]),
        ...subjectResults("s2", "FÍSICA", [2, 2, 2, 2]),
        ...subjectResults("s3", "QUÍMICA", [2, 2, 2, 2]),
        ...subjectResults("s4", "BIOLOGIA", [2, 2, 2, 2]),
        ...subjectResults("s5", "HISTÓRIA", [2, 2, 2, 2]),
        ...subjectResults("s6", "GEOGRAFIA", [5, 5, 5, 5]),
      ],
    }));
    expect(cannotRecover.status).toBe("failed_grade");
    expect(cannotRecover.certainty).toBe("defined");
  });

  it("trata 3ª série apenas como Aprovado ou Reprovado e impede override para Progressão Parcial", () => {
    const thirdGrade = evaluateFinalStudent(makeStudent({
      gradeLevel: 3,
      finalResultOverride: "partial_progression",
      results: subjectResults("mat", "MATEMÁTICA", [5, 5, 5, 5]),
    }));
    expect(thirdGrade.status).toBe("failed_grade");
    expect(finalStatusLabel(thirdGrade.status, 3)).toBe("Reprovado");
    expect(thirdGrade.reasonLabel).toBe("Nota");
    expect(thirdGrade.certainty).toBe("undefined");
  });

  it("conta desistente como reprovado no fluxo e exclui transferido do denominador", () => {
    const approved = evaluateFinalStudent(makeStudent());
    const partial = evaluateFinalStudent(makeStudent({
      results: subjectResults("mat", "MATEMÁTICA", [5, 5, 5, 5]),
    }));
    const failedAttendance = evaluateFinalStudent(makeStudent({ attendanceRate: 70 }));
    const dropout = evaluateFinalStudent(makeStudent({ attendanceSituation: "dropout", attendanceRate: 95 }));
    const transferred = evaluateFinalStudent(makeStudent({ attendanceSituation: "transferred", attendanceRate: 50 }));

    const failedThirdUndefined = evaluateFinalStudent(makeStudent({
      gradeLevel: 3,
      results: subjectResults("mat", "MATEMÁTICA", [5, 5, 5, 5]),
    }));

    expect(dropout.status).toBe("dropout");
    expect(dropout.countsAsFailed).toBe(true);
    expect(dropout.countsInFlowDenominator).toBe(true);
    expect(transferred.status).toBe("transferred");
    expect(transferred.countsInFlowDenominator).toBe(false);

    const summary = summarizeFinalCouncil([approved, partial, failedAttendance, dropout, transferred, failedThirdUndefined], 75);
    expect(summary.total).toBe(6);
    expect(summary.eligible).toBe(5);
    expect(summary.approved).toBe(1);
    expect(summary.partialProgression).toBe(1);
    expect(summary.failedAttendance).toBe(1);
    expect(summary.failedGrade).toBe(1);
    expect(summary.dropout).toBe(1);
    expect(summary.transferred).toBe(1);
    expect(summary.totalFailed).toBe(3);
    expect(summary.failedDefined).toBe(2);
    expect(summary.failedUndefined).toBe(1);
    expect(summary.flowApproved).toBe(2); // aprovado + progressão parcial
    expect(summary.flowRate).toBe(40);
    expect(summary.targetGapPoints).toBe(-35);
    expect(summary.studentsNeededForTarget).toBe(2); // 4/5 = 80% >= 75%
  });

  it("ordena estudantes com pendência e indefinidos no topo da prioridade", () => {
    const approvedDirect = { name: "Ana", finalEvaluation: evaluateFinalStudent(makeStudent()) };
    const failedUndefined = {
      name: "Carlos",
      finalEvaluation: evaluateFinalStudent(makeStudent({
        gradeLevel: 3,
        results: subjectResults("mat", "MATEMÁTICA", [5, 5, 5, 5]),
      })),
    };
    const partial = {
      name: "Bruno",
      finalEvaluation: evaluateFinalStudent(makeStudent({
        gradeLevel: 1,
        results: subjectResults("mat", "MATEMÁTICA", [5, 5, 5, 5]),
      })),
    };
    const ordered = [approvedDirect, partial, failedUndefined].sort(compareFinalStudentPriority);
    expect(ordered.map((item) => item.name)).toEqual(["Carlos", "Bruno", "Ana"]);
  });
});
