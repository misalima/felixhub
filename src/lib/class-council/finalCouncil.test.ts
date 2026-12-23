import { describe, expect, it } from "vitest";
import {
  buildFinalFlowReportData,
  buildPublicFinalDisclosureRows,
  buildTeacherFinalDisclosureGroups,
  calculateRequiredFinalExamGrade,
  calculateSuggestedTermAdjustment,
  compareFinalStudentPriority,
  evaluateFinalStudent,
  finalStatusLabel,
  findAutoApproveCloseGradeCandidates,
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

  it("sugere ajuste apenas no 4º bimestre quando fica abaixo de 10,0, ou retorna nulo para distribuir via recuperação", () => {
    // 4º bimestre comporta abaixo de 10,0 -> sugere 4º bimestre
    expect(calculateSuggestedTermAdjustment({ 1: 5, 2: 6, 3: 7, 4: 4.5 }, 1.5)).toEqual({
      term: 4,
      currentGrade: 4.5,
      suggestedGrade: 6,
    });
    expect(calculateSuggestedTermAdjustment({ 1: 5, 2: 6, 3: 7, 4: 8.5 }, 1.4)).toEqual({
      term: 4,
      currentGrade: 8.5,
      suggestedGrade: 9.9,
    });
    // 4º bimestre atingiria 10,0 ou mais -> não sugere 1º/2º/3º bimestre (no SIGEduc só via recuperação)
    expect(calculateSuggestedTermAdjustment({ 1: 4, 2: 4, 3: 5, 4: 8.5 }, 1.5)).toEqual({
      term: null,
      currentGrade: null,
      suggestedGrade: null,
    });
    expect(calculateSuggestedTermAdjustment({ 1: 4, 2: 4, 3: 4, 4: 9 }, 1.5)).toEqual({
      term: null,
      currentGrade: null,
      suggestedGrade: null,
    });
    expect(calculateSuggestedTermAdjustment({ 1: 5, 2: 5, 3: 5, 4: null }, 2)).toEqual({
      term: null,
      currentGrade: null,
      suggestedGrade: null,
    });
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
    // 6 disciplinas sem nota no 4º bimestre precisando de 7+ pontos (15 pts acumulados, faltam 9)
    const pendingGrades1st = evaluateFinalStudent(makeStudent({
      gradeLevel: 1,
      results: [
        ...subjectResults("s1", "MATEMÁTICA", [5, 5, 5, null], [null, null, null, "*"]),
        ...subjectResults("s2", "FÍSICA", [5, 5, 5, null], [null, null, null, "*"]),
        ...subjectResults("s3", "QUÍMICA", [5, 5, 5, null], [null, null, null, "*"]),
        ...subjectResults("s4", "BIOLOGIA", [5, 5, 5, null], [null, null, null, "*"]),
        ...subjectResults("s5", "HISTÓRIA", [5, 5, 5, null], [null, null, null, "*"]),
        ...subjectResults("s6", "GEOGRAFIA", [5, 5, 5, null], [null, null, null, "*"]),
      ],
    }));
    expect(pendingGrades1st.status).toBe("no_result");
    expect(pendingGrades1st.countsAsFailed).toBe(false);
    expect(pendingGrades1st.countsInFlowDenominator).toBe(false);
    expect(pendingGrades1st.certainty).toBe("undefined");

    // 2 disciplinas sem nota no 4º bimestre (faltando >= 7 pts) na 1ª série => mesmo no pior caso fica <= 4, então garante fluxo positivo
    const guaranteedFlow1st = evaluateFinalStudent(makeStudent({
      gradeLevel: 1,
      results: [
        ...subjectResults("s1", "MATEMÁTICA", [5, 5, 5, null], [null, null, null, "*"]),
        ...subjectResults("s2", "FÍSICA", [5, 5, 5, null], [null, null, null, "*"]),
      ],
    }));
    expect(guaranteedFlow1st.status).toBe("no_result");
    expect(guaranteedFlow1st.countsAsFailed).toBe(false);
    expect(guaranteedFlow1st.countsInFlowDenominator).toBe(true);
    expect(guaranteedFlow1st.countsAsFlowApproved).toBe(true);

    // 3ª série com 1 disciplina sem nota precisando de 7,0+ pontos => sem resultado (não reprova!)
    const pending3rd = evaluateFinalStudent(makeStudent({
      gradeLevel: 3,
      results: [
        ...subjectResults("s1", "MATEMÁTICA", [5, 6, 6, null], [null, null, null, "*"]), // soma 17,0 -> faltam exatos 7,0 pts
      ],
    }));
    expect(pending3rd.status).toBe("no_result");
    expect(pending3rd.countsAsFailed).toBe(false);
    expect(pending3rd.countsInFlowDenominator).toBe(false);
  });

  it("projeta como aprovado quando falta nota em algum bimestre mas o estudante precisa de menos de 7 pontos no ano", () => {
    // 3ª série com 17,1 pts (faltam 6,9 < 7) sem nota no 4º bimestre -> conta como aprovado
    const thirdGradeOptimistic = evaluateFinalStudent(makeStudent({
      gradeLevel: 3,
      results: [
        ...subjectResults("mat", "MATEMÁTICA", [6, 6, 5.1, null], [null, null, null, "*"]),
        ...subjectResults("por", "PORTUGUÊS", [7, 7, 7, 7]),
      ],
    }));
    const mat = thirdGradeOptimistic.subjects.find((item) => item.subjectId === "mat")!;
    expect(mat.rawStatus).toBe("no_result");
    expect(mat.optimisticApproval).toBe(true);
    expect(mat.adjustmentSource).toBeNull();
    expect(mat.countsAsPending).toBe(false);
    expect(thirdGradeOptimistic.noResultSubjects).toHaveLength(0);
    expect(thirdGradeOptimistic.status).toBe("approved");
    expect(thirdGradeOptimistic.countsInFlowDenominator).toBe(true);
    expect(thirdGradeOptimistic.countsAsFlowApproved).toBe(true);
    expect(thirdGradeOptimistic.needsDeliberation).toBe(false);

    // Fronteira exata: 17,0 pts (faltam 7,0 -> NÃO é menor que 7) continua sem resultado
    const thirdGradeBoundary = evaluateFinalStudent(makeStudent({
      gradeLevel: 3,
      results: [
        ...subjectResults("mat", "MATEMÁTICA", [6, 6, 5, null], [null, null, null, "*"]),
        ...subjectResults("por", "PORTUGUÊS", [7, 7, 7, 7]),
      ],
    }));
    expect(thirdGradeBoundary.subjects.find((item) => item.subjectId === "mat")?.optimisticApproval).toBe(false);
    expect(thirdGradeBoundary.status).toBe("no_result");

    // 1ª série com 6 disciplinas em [6, 6, 6, null] (faltam 6,0 < 7 em cada) -> conta como aprovado
    const firstGradeOptimistic = evaluateFinalStudent(makeStudent({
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
    expect(firstGradeOptimistic.status).toBe("approved");
    expect(firstGradeOptimistic.countsInFlowDenominator).toBe(true);
    expect(firstGradeOptimistic.countsAsFlowApproved).toBe(true);
  });

  it("respeita ajuste manual mesmo quando a disciplina ainda seria aprovada por projeção", () => {
    const evaluation = evaluateFinalStudent(makeStudent({
      gradeLevel: 3,
      manualAdjustmentSubjectIds: ["mat"],
      results: [
        ...subjectResults("mat", "MATEMÁTICA", [6, 6, 5.1, null], [null, null, null, "*"]),
        ...subjectResults("por", "PORTUGUÊS", [7, 7, 7, 7]),
      ],
    }));
    const mat = evaluation.subjects.find((item) => item.subjectId === "mat")!;
    expect(mat.optimisticApproval).toBe(true);
    expect(mat.adjustmentSource).toBe("manual");
    expect(mat.needsAdjustment).toBe(true);
    expect(evaluation.status).toBe("approved");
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

  it("identifica por disciplina quem precisa de até 2 pontos na final e ignora frequência, desistente, transferido e notas faltantes", () => {
    const eligibleMixed = evaluateFinalStudent(makeStudent({
      results: [
        ...subjectResults("mat", "MATEMÁTICA", [5.5, 5.5, 5.5, 5.5]), // 22.0 pts (falta 2.0) -> elegível
        ...subjectResults("fis", "FÍSICA", [5, 5, 4, 4]), // 18.0 pts (falta 6.0) -> fora
        ...subjectResults("qui", "QUÍMICA", [6, 6, 5.5, 5.5]), // 23.0 pts (falta 1.0) -> elegível
        ...subjectResults("bio", "BIOLOGIA", [6, 6, 6, 6]), // 24.0 pts -> já aprovado
      ],
    }));
    const alreadyAdjusted = evaluateFinalStudent(makeStudent({
      manualAdjustmentSubjectIds: ["mat"],
      results: subjectResults("mat", "MATEMÁTICA", [5.5, 5.5, 5.5, 5.5]),
    }));
    const missingFourthTerm = evaluateFinalStudent(makeStudent({
      results: subjectResults("mat", "MATEMÁTICA", [8, 7, 7, null]), // 22.0 pts mas falta 4º bim -> no_result
    }));
    const failedAttendance = evaluateFinalStudent(makeStudent({
      attendanceRate: 70,
      results: subjectResults("mat", "MATEMÁTICA", [6, 6, 5.5, 5.5]), // 23.0 pts mas reprovado por frequência
    }));
    const dropout = evaluateFinalStudent(makeStudent({
      attendanceSituation: "dropout",
      results: subjectResults("mat", "MATEMÁTICA", [6, 6, 5.5, 5.5]),
    }));
    const transferred = evaluateFinalStudent(makeStudent({
      attendanceSituation: "transferred",
      results: subjectResults("mat", "MATEMÁTICA", [6, 6, 5.5, 5.5]),
    }));
    const justBelow = evaluateFinalStudent(makeStudent({
      results: subjectResults("mat", "MATEMÁTICA", [5.5, 5.5, 5.5, 5.4]), // 21.9 pts (falta 2.1)
    }));

    const candidates = findAutoApproveCloseGradeCandidates([
      { enrollmentId: "e-mixed", name: "Bruno", evaluation: eligibleMixed },
      { enrollmentId: "e-adj", name: "Ana", evaluation: alreadyAdjusted },
      { enrollmentId: "e-missing", name: "Carla", evaluation: missingFourthTerm },
      { enrollmentId: "e-att", name: "Diego", evaluation: failedAttendance },
      { enrollmentId: "e-drop", name: "Eva", evaluation: dropout },
      { enrollmentId: "e-trans", name: "Fábio", evaluation: transferred },
      { enrollmentId: "e-below", name: "Gabi", evaluation: justBelow },
    ]);

    expect(candidates).toHaveLength(1);
    expect(candidates[0].enrollmentId).toBe("e-mixed");
    expect(candidates[0].subjects.map((item) => item.subjectId)).toEqual(["mat", "qui"]);
    expect(candidates[0].subjects.map((item) => item.missingPoints)).toEqual([2, 1]);
  });

  it("monta relatório de divulgação apenas com quem vai para final ou reprovados, ocultando PP sem final e aprovados", () => {
    const approved = evaluateFinalStudent(makeStudent());
    const ppNoFinal = evaluateFinalStudent(makeStudent({
      gradeLevel: 1,
      results: subjectResults("mat", "MATEMÁTICA", [2, 2, 2, 2]), // 8 pts (sem final), 0 finais -> PP sem final
    }));
    const ppWithFinal = evaluateFinalStudent(makeStudent({
      gradeLevel: 2,
      results: [
        ...subjectResults("mat", "MATEMÁTICA", [5, 5, 5, 5]), // final
        ...subjectResults("fis", "FÍSICA", [2, 2, 2, 2]), // sem final
      ],
    }));
    const failedAttendanceOnly = evaluateFinalStudent(makeStudent({
      gradeLevel: 1,
      attendanceRate: 70,
      results: subjectResults("his", "HISTÓRIA", [7, 7, 7, 7]), // reprovado só por frequência -> Recuperação Final na divulgação
    }));
    const failedAttendanceWithFinal = evaluateFinalStudent(makeStudent({
      gradeLevel: 1,
      attendanceRate: 70,
      results: subjectResults("his", "HISTÓRIA", [5, 5, 5, 5]), // final mesmo com baixa frequência -> Recuperação Final
    }));
    const failedGradeDefinedWithFinal = evaluateFinalStudent(makeStudent({
      gradeLevel: 3,
      results: [
        ...subjectResults("qui", "QUÍMICA", [2, 2, 2, 2]), // sem final -> 3ª série definida como reprovada
        ...subjectResults("bio", "BIOLOGIA", [5, 5, 5, 5]), // ainda tem final para fechar nota
      ],
    }));
    const thirdGradeOnlyFinal = evaluateFinalStudent(makeStudent({
      gradeLevel: 3,
      results: subjectResults("por", "PORTUGUÊS", [5, 5, 5, 5]), // 3ª série indefinida -> Recuperação Final
    }));
    const dropout = evaluateFinalStudent(makeStudent({
      attendanceSituation: "dropout",
      results: subjectResults("mat", "MATEMÁTICA", [5, 5, 5, 5]),
    }));
    const transferred = evaluateFinalStudent(makeStudent({ attendanceSituation: "transferred" }));

    const rows = buildPublicFinalDisclosureRows([
      { enrollmentId: "1", name: "Ana", evaluation: approved },
      { enrollmentId: "2", name: "Bruno", evaluation: ppNoFinal },
      { enrollmentId: "3", name: "Carla", evaluation: ppWithFinal },
      { enrollmentId: "4", name: "Diego", evaluation: failedAttendanceWithFinal },
      { enrollmentId: "4b", name: "Duda", evaluation: failedAttendanceOnly },
      { enrollmentId: "5", name: "Eva", evaluation: failedGradeDefinedWithFinal },
      { enrollmentId: "6", name: "Fábio", evaluation: thirdGradeOnlyFinal },
      { enrollmentId: "7", name: "Gabi", evaluation: dropout },
      { enrollmentId: "8", name: "Hugo", evaluation: transferred },
    ]);

    expect(rows.map((row) => [row.studentName, row.situation, row.finalExamSubjects.length, row.failedSubjects.length])).toEqual([
      ["Carla", "final_exam", 1, 1],
      ["Diego", "final_exam", 1, 0],
      ["Duda", "final_exam", 0, 0],
      ["Eva", "failed_grade", 1, 1],
      ["Fábio", "final_exam", 1, 0],
      ["Gabi", "dropout", 1, 0],
    ]);
    expect(rows.find((row) => row.studentName === "Diego")?.situationLabel).toBe("Recuperação Final*");
    expect(rows.find((row) => row.studentName === "Diego")?.attendanceWarning).toBe(true);
    expect(rows.find((row) => row.studentName === "Duda")?.situationLabel).toBe("Recuperação Final*");
    expect(rows.find((row) => row.studentName === "Duda")?.attendanceWarning).toBe(true);
    expect(rows.find((row) => row.studentName === "Eva")?.situationLabel).toBe("Reprovado");
    expect(rows.find((row) => row.studentName === "Fábio")?.situationLabel).toBe("Recuperação Final");
    expect(rows.find((row) => row.studentName === "Fábio")?.attendanceWarning).toBe(false);
    expect(rows.find((row) => row.studentName === "Gabi")?.situationLabel).toBe("Reprovado");

    const rowsWithoutDropouts = buildPublicFinalDisclosureRows(
      [{ enrollmentId: "7", name: "Gabi", evaluation: dropout }],
      { includeDropouts: false },
    );
    expect(rowsWithoutDropouts).toHaveLength(0);
  });

  it("permite liberar recuperação final em disciplina abaixo de 12 pts, movendo-a para a final na divulgação e contando no total de ajustes", () => {
    const allowedThirdGrade = evaluateFinalStudent(makeStudent({
      gradeLevel: 3,
      manualAllowFinalExamSubjectIds: ["mat"],
      results: [
        ...subjectResults("mat", "MATEMÁTICA", [2.5, 2.5, 2.5, 2.5]), // 10.0 pts (< 12) -> final liberada pelo conselho
        ...subjectResults("por", "PORTUGUÊS", [6, 6, 6, 6]),
      ],
    }));

    expect(allowedThirdGrade.status).toBe("failed_grade");
    expect(allowedThirdGrade.certainty).toBe("undefined");
    expect(allowedThirdGrade.finalExamSubjects.map((item) => item.subjectId)).toEqual(["mat"]);
    expect(allowedThirdGrade.failedSubjects).toHaveLength(0);
    expect(allowedThirdGrade.allowedFinalExamSubjects.map((item) => item.subjectId)).toEqual(["mat"]);
    expect(allowedThirdGrade.allowedFinalExamSubjects[0].missingPointsForFinal).toBe(2);
    expect(allowedThirdGrade.approvedWithAdjustment).toBe(false);

    const rows = buildPublicFinalDisclosureRows([
      { enrollmentId: "e-1", name: "Lucas", evaluation: allowedThirdGrade },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].situation).toBe("final_exam");
    expect(rows[0].situationLabel).toBe("Recuperação Final");
    expect(rows[0].finalExamSubjects.map((item) => item.subjectId)).toEqual(["mat"]);
    expect(rows[0].failedSubjects).toHaveLength(0);

    const summary = summarizeFinalCouncil([allowedThirdGrade]);
    expect(summary.totalAdjustments).toBe(1);
    expect(summary.withAdjustment).toBe(1);
    expect(summary.inFinalExam).toBe(1);
  });

  it("agrupa divulgação para professores por disciplina com finais e reprovados direto, e aprovados opcionais", () => {
    const ana = evaluateFinalStudent(makeStudent({
      results: [
        ...subjectResults("mat", "MATEMÁTICA", [7, 7, 7, 7]), // aprovado
        ...subjectResults("fis", "FÍSICA", [6, 6, 6, 6]), // aprovado
      ],
    }));
    const bruno = evaluateFinalStudent(makeStudent({
      results: [
        ...subjectResults("mat", "MATEMÁTICA", [5, 5, 5, 5]), // final (20 pts)
        ...subjectResults("fis", "FÍSICA", [7, 7, 7, 7]), // aprovado
      ],
    }));
    const carla = evaluateFinalStudent(makeStudent({
      results: [
        ...subjectResults("mat", "MATEMÁTICA", [2, 2, 2, 2]), // reprovado direto (8 pts)
        ...subjectResults("fis", "FÍSICA", [7, 7, 7, 7]), // aprovado
      ],
    }));
    const dropout = evaluateFinalStudent(makeStudent({
      attendanceSituation: "dropout",
      results: subjectResults("mat", "MATEMÁTICA", [5, 5, 5, 5]),
    }));
    const transferred = evaluateFinalStudent(makeStudent({
      attendanceSituation: "transferred",
      results: subjectResults("mat", "MATEMÁTICA", [5, 5, 5, 5]),
    }));

    const studentList = [
      { enrollmentId: "e1", name: "Ana", evaluation: ana },
      { enrollmentId: "e2", name: "Bruno", evaluation: bruno },
      { enrollmentId: "e3", name: "Carla", evaluation: carla },
      { enrollmentId: "e4", name: "Diego", evaluation: dropout },
      { enrollmentId: "e5", name: "Eva", evaluation: transferred },
    ];

    const defaultGroups = buildTeacherFinalDisclosureGroups(studentList, {
      teacherBySubjectId: { mat: "Prof. Carlos", fis: "Prof. Maria" },
    });
    // Física tem 100% aprovados -> fica fora quando includeApproved = false
    expect(defaultGroups.map((g) => g.subjectId)).toEqual(["mat"]);
    expect(defaultGroups[0].teacherName).toBe("Prof. Carlos");
    expect(defaultGroups[0].finalExamCount).toBe(2); // Bruno + Diego (desistente)
    expect(defaultGroups[0].failedCount).toBe(1);
    expect(defaultGroups[0].approvedCount).toBe(1);
    expect(defaultGroups[0].rows.map((r) => [r.studentName, r.status, r.isDropout])).toEqual([
      ["Bruno", "final_exam", false],
      ["Diego", "final_exam", true],
      ["Carla", "failed", false],
    ]);

    const withApproved = buildTeacherFinalDisclosureGroups(studentList, {
      teacherBySubjectId: { mat: "Prof. Carlos", fis: "Prof. Maria" },
      includeApproved: true,
    });
    expect(withApproved.map((g) => g.subjectId)).toEqual(["fis", "mat"]);
    expect(withApproved.find((g) => g.subjectId === "mat")?.rows.map((r) => [r.studentName, r.status])).toEqual([
      ["Bruno", "final_exam"],
      ["Diego", "final_exam"],
      ["Carla", "failed"],
      ["Ana", "approved"],
    ]);

    // Quando nenhum estudante da turma teve o 4º bimestre lançado na disciplina, sinaliza allGradesPending
    const allPendingGroups = buildTeacherFinalDisclosureGroups([
      {
        enrollmentId: "p1",
        name: "Aluno 1",
        evaluation: evaluateFinalStudent(makeStudent({ results: subjectResults("his", "HISTÓRIA", [5, 5, 5, null], [null, null, null, "*"]) })),
      },
      {
        enrollmentId: "p2",
        name: "Aluno 2",
        evaluation: evaluateFinalStudent(makeStudent({ results: subjectResults("his", "HISTÓRIA", [7, 7, 7, null], [null, null, null, "*"]) })),
      },
    ]);
    expect(allPendingGroups).toHaveLength(1);
    expect(allPendingGroups[0].allGradesPending).toBe(true);
    expect(allPendingGroups[0].pendingGradeCount).toBe(1);
    expect(allPendingGroups[0].approvedCount).toBe(1);
  });

  it("monta relatório de fluxo separando aprovados, progressão parcial, risco de retenção e efetivamente reprovados por série, turma e total", () => {
    // 1ª série A:
    // - Ana: aprovada direta
    // - Bruno: progressão parcial (2 finais)
    // - Carla: risco moderado (5 finais fáceis, precisa passar em 1, nota crítica <= 8,5)
    // - Diego: alto risco (4 reprovados direto + 1 final difícil com 12 pts -> precisa 10,0)
    // - Eva: efetivamente reprovada por nota (5 reprovados direto)
    // - Fábio: transferido (fora do fluxo)
    // 2ª série A:
    // - Gabi: reprovada por frequência
    // - Hugo: desistente
    // 3ª série A:
    // - Igor: aprovado com ajuste manual
    // - Júlia: risco de retenção alto risco na 3ª série (2 finais, uma precisando 9,0 -> precisa passar em todas)
    // - Kaio: efetivamente reprovado por nota na 3ª série (1 reprovado direto)
    const ana = evaluateFinalStudent(makeStudent({
      gradeLevel: 1,
      results: subjectResults("mat", "MATEMÁTICA", [7, 7, 7, 7]),
    }));
    const bruno = evaluateFinalStudent(makeStudent({
      gradeLevel: 1,
      results: [
        ...subjectResults("mat", "MATEMÁTICA", [5, 5, 5, 5]),
        ...subjectResults("fis", "FÍSICA", [5, 5, 5, 5]),
      ],
    }));
    const carla = evaluateFinalStudent(makeStudent({
      gradeLevel: 1,
      results: [
        ...subjectResults("s1", "MATEMÁTICA", [5, 5, 5, 5]), // 20 pts -> final 7,4
        ...subjectResults("s2", "FÍSICA", [5, 5, 5, 5]),
        ...subjectResults("s3", "QUÍMICA", [5, 5, 5, 5]),
        ...subjectResults("s4", "HISTÓRIA", [5, 5, 5, 5]),
        ...subjectResults("s5", "GEOGRAFIA", [5, 5, 5, 5]),
      ],
    }));
    const diego = evaluateFinalStudent(makeStudent({
      gradeLevel: 1,
      results: [
        ...subjectResults("s1", "MATEMÁTICA", [2, 2, 2, 2]), // 8 pts -> sem final
        ...subjectResults("s2", "FÍSICA", [2, 2, 2, 2]),
        ...subjectResults("s3", "QUÍMICA", [2, 2, 2, 2]),
        ...subjectResults("s4", "HISTÓRIA", [2, 2, 2, 2]),
        ...subjectResults("s5", "GEOGRAFIA", [3, 3, 3, 3]), // 12 pts -> final 10,0 (> 8,5)
      ],
    }));
    const eva = evaluateFinalStudent(makeStudent({
      gradeLevel: 1,
      results: [
        ...subjectResults("s1", "MATEMÁTICA", [2, 2, 2, 2]),
        ...subjectResults("s2", "FÍSICA", [2, 2, 2, 2]),
        ...subjectResults("s3", "QUÍMICA", [2, 2, 2, 2]),
        ...subjectResults("s4", "HISTÓRIA", [2, 2, 2, 2]),
        ...subjectResults("s5", "GEOGRAFIA", [2, 2, 2, 2]),
      ],
    }));
    const fabio = evaluateFinalStudent(makeStudent({
      gradeLevel: 1,
      attendanceSituation: "transferred",
      results: subjectResults("mat", "MATEMÁTICA", [5, 5, 5, 5]),
    }));
    const gabi = evaluateFinalStudent(makeStudent({
      gradeLevel: 2,
      attendanceRate: 68,
      results: subjectResults("mat", "MATEMÁTICA", [7, 7, 7, 7]),
    }));
    const hugo = evaluateFinalStudent(makeStudent({
      gradeLevel: 2,
      attendanceSituation: "dropout",
      results: subjectResults("mat", "MATEMÁTICA", [5, 5, 5, 5]),
    }));
    const igor = evaluateFinalStudent(makeStudent({
      gradeLevel: 3,
      manualAdjustmentSubjectIds: ["mat"],
      results: subjectResults("mat", "MATEMÁTICA", [5.5, 5.5, 5.5, 5.5]),
    }));
    const julia = evaluateFinalStudent(makeStudent({
      gradeLevel: 3,
      results: [
        ...subjectResults("mat", "MATEMÁTICA", [5, 5, 5, 5]), // 20 pts -> final 7,4
        ...subjectResults("fis", "FÍSICA", [3.5, 3.5, 3.5, 4.5]), // 15 pts -> final 9,0 (> 8,5)
      ],
    }));
    const kaio = evaluateFinalStudent(makeStudent({
      gradeLevel: 3,
      results: subjectResults("mat", "MATEMÁTICA", [2, 2, 2, 2]),
    }));

    const report = buildFinalFlowReportData(
      [
        { enrollmentId: "e1", name: "Ana", classId: "c1", className: "1ª A", gradeLevel: 1, attendanceRate: 95, evaluation: ana },
        { enrollmentId: "e2", name: "Bruno", classId: "c1", className: "1ª A", gradeLevel: 1, attendanceRate: 92, evaluation: bruno },
        { enrollmentId: "e3", name: "Carla", classId: "c1", className: "1ª A", gradeLevel: 1, attendanceRate: 90, evaluation: carla },
        { enrollmentId: "e4", name: "Diego", classId: "c1", className: "1ª A", gradeLevel: 1, attendanceRate: 88, evaluation: diego },
        { enrollmentId: "e5", name: "Eva", classId: "c1", className: "1ª A", gradeLevel: 1, attendanceRate: 85, evaluation: eva },
        { enrollmentId: "e6", name: "Fábio", classId: "c1", className: "1ª A", gradeLevel: 1, attendanceRate: 90, evaluation: fabio },
        { enrollmentId: "e7", name: "Gabi", classId: "c2", className: "2ª A", gradeLevel: 2, attendanceRate: 68, evaluation: gabi },
        { enrollmentId: "e8", name: "Hugo", classId: "c2", className: "2ª A", gradeLevel: 2, attendanceRate: 50, evaluation: hugo },
        { enrollmentId: "e9", name: "Igor", classId: "c3", className: "3ª A", gradeLevel: 3, attendanceRate: 94, evaluation: igor },
        { enrollmentId: "e10", name: "Júlia", classId: "c3", className: "3ª A", gradeLevel: 3, attendanceRate: 91, evaluation: julia },
        { enrollmentId: "e11", name: "Kaio", classId: "c3", className: "3ª A", gradeLevel: 3, attendanceRate: 89, evaluation: kaio },
      ],
      { targetRate: 80 },
    );

    // Total geral: 11 estudantes, 10 elegíveis (Fábio transferido fora)
    // Fluxo garantido: Ana (aprovada), Bruno (PP), Igor (aprovado c/ ajuste) = 3/10 (30%)
    // Risco de retenção: Carla (moderado), Diego (alto), Júlia (alto) = 3
    // Efetivamente reprovados: Eva (nota), Gabi (freq), Hugo (desistente), Kaio (nota) = 4
    // Invariante: 3 + 3 + 4 === 10
    expect(report.overall.total).toBe(11);
    expect(report.overall.eligible).toBe(10);
    expect(report.overall.transferred).toBe(1);
    expect(report.overall.approved).toBe(2);
    expect(report.overall.approvedDirect).toBe(1);
    expect(report.overall.approvedWithAdjustment).toBe(1);
    expect(report.overall.partialProgression).toBe(1);
    expect(report.overall.flowGuaranteedCount).toBe(3);
    expect(report.overall.retentionRiskTotal).toBe(3);
    expect(report.overall.retentionRiskHigh).toBe(2);
    expect(report.overall.retentionRiskModerate).toBe(1);
    expect(report.overall.effectivelyFailedTotal).toBe(4);
    expect(report.overall.failedGradeDefined).toBe(2);
    expect(report.overall.failedAttendance).toBe(1);
    expect(report.overall.dropout).toBe(1);
    expect(report.overall.guaranteedFlowRate).toBe(30);
    expect(report.overall.maxPossibleFlowRate).toBe(60);
    expect(report.overall.effectiveRetentionRate).toBe(40);
    expect(report.overall.requiredApprovedForTarget).toBe(8);
    expect(report.overall.studentsNeededForTarget).toBe(5);
    expect(report.overall.targetAchievable).toBe(false);

    // Divisão por série: 1ª, 2ª, 3ª
    expect(report.byGrade.map((g) => g.label)).toEqual(["1ª série", "2ª série", "3ª série"]);
    expect(report.byGrade[0].metrics.eligible).toBe(5);
    expect(report.byGrade[0].metrics.flowGuaranteedCount).toBe(2); // Ana + Bruno
    expect(report.byGrade[0].metrics.retentionRiskTotal).toBe(2); // Carla + Diego
    expect(report.byGrade[0].metrics.effectivelyFailedTotal).toBe(1); // Eva
    expect(report.byGrade[0].metrics.maxPossibleFlowRate).toBe(80);
    expect(report.byGrade[0].metrics.targetAchievable).toBe(true);

    expect(report.byGrade[1].metrics.eligible).toBe(2);
    expect(report.byGrade[1].metrics.effectivelyFailedTotal).toBe(2); // Gabi + Hugo
    expect(report.byGrade[1].metrics.failedAttendance).toBe(1);
    expect(report.byGrade[1].metrics.dropout).toBe(1);

    expect(report.byGrade[2].metrics.eligible).toBe(3);
    expect(report.byGrade[2].metrics.approved).toBe(1); // Igor
    expect(report.byGrade[2].metrics.retentionRiskHigh).toBe(1); // Júlia
    expect(report.byGrade[2].metrics.failedGradeDefined).toBe(1); // Kaio

    // Ordenação de risco de retenção: Alto risco primeiro (Diego 1ª A, Júlia 3ª A), depois Moderado (Carla 1ª A)
    expect(report.retentionRiskStudents.map((s) => [s.studentName, s.highRisk, s.neededPasses, s.totalFinalExams, s.criticalRequiredGrade])).toEqual([
      ["Diego", true, 1, 1, 10],
      ["Júlia", true, 2, 2, 9],
      ["Carla", false, 1, 5, 7.4],
    ]);

    // Efetivamente reprovados ordenados por série/turma/motivo/nome
    expect(report.effectivelyFailedStudents.map((s) => [s.studentName, s.reason])).toEqual([
      ["Eva", "failed_grade"],
      ["Gabi", "failed_attendance"],
      ["Hugo", "dropout"],
      ["Kaio", "failed_grade"],
    ]);

    expect(report.partialProgressionStudents.map((s) => s.studentName)).toEqual(["Bruno"]);
    expect(report.approvedStudents.map((s) => [s.studentName, s.approvedWithAdjustment])).toEqual([
      ["Ana", false],
      ["Igor", true],
    ]);
  });

  it("na 3ª série não marca reprovado geral só por itinerário na divulgação, mantendo contagem normal na 1ª/2ª série", () => {
    // 3ª série: reprovado direto apenas em Práticas de Mat e CNT, com Matemática na final
    const thirdItineraryOnly = evaluateFinalStudent(
      makeStudent({
        gradeLevel: 3,
        results: [
          ...subjectResults("pmcn", "PRÁTICAS DE MAT E CNT NO TERRITÓRIO", [2, 2, 2, 2]), // 8 pts -> reprov. direto (itinerário)
          ...subjectResults("mat", "MATEMÁTICA", [5, 5, 5, 5]), // 20 pts -> final
        ],
      }),
      { considerFormativeItineraries: true },
    );

    // 3ª série: reprovado direto em disciplina regular (Matemática)
    const thirdRegularFailed = evaluateFinalStudent(
      makeStudent({
        gradeLevel: 3,
        results: [
          ...subjectResults("mat", "MATEMÁTICA", [2, 2, 2, 2]), // 8 pts -> reprov. direto (regular)
          ...subjectResults("fis", "FÍSICA", [5, 5, 5, 5]),
        ],
      }),
      { considerFormativeItineraries: true },
    );

    // 3ª série com baixa frequência + reprovação direta apenas em itinerário
    const thirdAttendanceItineraryOnly = evaluateFinalStudent(
      makeStudent({
        gradeLevel: 3,
        attendanceRate: 70,
        results: [
          ...subjectResults("pmcn", "PRÁTICAS DE MAT E CNT NO TERRITÓRIO", [2, 2, 2, 2]),
          ...subjectResults("mat", "MATEMÁTICA", [5, 5, 5, 5]),
        ],
      }),
      { considerFormativeItineraries: true },
    );

    // 1ª série: 4 regulares sem final + 1 itinerário sem final (5 total -> reprovado definitivo quando itinerários considerados)
    const firstFourRegularPlusItinerary = evaluateFinalStudent(
      makeStudent({
        gradeLevel: 1,
        results: [
          ...subjectResults("s1", "MATEMÁTICA", [2, 2, 2, 2]),
          ...subjectResults("s2", "FÍSICA", [2, 2, 2, 2]),
          ...subjectResults("s3", "QUÍMICA", [2, 2, 2, 2]),
          ...subjectResults("s4", "HISTÓRIA", [2, 2, 2, 2]),
          ...subjectResults("pmcn", "PRÁTICAS DE MAT E CNT NO TERRITÓRIO", [2, 2, 2, 2]),
          ...subjectResults("s5", "GEOGRAFIA", [5, 5, 5, 5]),
        ],
      }),
      { considerFormativeItineraries: true },
    );

    const rows = buildPublicFinalDisclosureRows([
      { enrollmentId: "e1", name: "Alice", evaluation: thirdItineraryOnly },
      { enrollmentId: "e2", name: "Bruno", evaluation: thirdRegularFailed },
      { enrollmentId: "e3", name: "Carla", evaluation: thirdAttendanceItineraryOnly },
      { enrollmentId: "e4", name: "Daniel", evaluation: firstFourRegularPlusItinerary },
    ]);

    expect(rows.map((r) => [r.studentName, r.situation, r.situationLabel, r.attendanceWarning])).toEqual([
      ["Alice", "final_exam", "Recuperação Final", false],
      ["Bruno", "failed_grade", "Reprovado", false],
      ["Carla", "final_exam", "Recuperação Final*", true],
      ["Daniel", "failed_grade", "Reprovado", false],
    ]);

    // Quando omitDirectFailures está ativo, mantém apenas estudantes com provas finais e omite reprovações diretas
    const onlyDirectFail = evaluateFinalStudent(
      makeStudent({
        gradeLevel: 3,
        results: subjectResults("mat", "MATEMÁTICA", [2, 2, 2, 2]),
      }),
    );
    const finalsOnlyRows = buildPublicFinalDisclosureRows(
      [
        { enrollmentId: "e1", name: "Alice", evaluation: thirdItineraryOnly },
        { enrollmentId: "e2", name: "Bruno", evaluation: thirdRegularFailed },
        { enrollmentId: "e3", name: "Carla", evaluation: thirdAttendanceItineraryOnly },
        { enrollmentId: "e5", name: "Eva", evaluation: onlyDirectFail },
      ],
      { omitDirectFailures: true },
    );
    expect(finalsOnlyRows.map((r) => [r.studentName, r.situation, r.situationLabel, r.failedSubjects.length, r.finalExamSubjects.length])).toEqual([
      ["Alice", "final_exam", "Recuperação Final", 0, 1],
      ["Bruno", "final_exam", "Recuperação Final", 0, 1],
      ["Carla", "final_exam", "Recuperação Final*", 0, 1],
    ]);
  });
});
