import { describe, expect, it } from "vitest";
import { approveDecidableSubjects, approveLonePendingSubject, closingStatusLabel, evaluateClosingStudent, planLonePendingSubjectApprovals, summarizeClosingCouncil, type ClosingStudentInput } from "./closingCouncil";
import { evaluateFinalStudent } from "./finalCouncil";

function subject(subjectId: string, points: number, missingLast = false) {
  const each = points / 4;
  return [1, 2, 3, 4].map((term) => ({
    subjectId,
    subjectName: subjectId.toUpperCase(),
    term,
    grade: missingLast && term === 4 ? null : each,
    gradeMarker: missingLast && term === 4 ? "*" : null,
  }));
}

function student(overrides: Partial<ClosingStudentInput> = {}): ClosingStudentInput {
  return {
    gradeLevel: 1,
    attendanceRate: 90,
    enrollmentStatus: "MATRICULADO",
    attendanceSituation: "regular",
    results: [...subject("mat", 28), ...subject("por", 28)],
    ...overrides,
  };
}

function failedSubjects(count: number, prefix = "f") {
  return Array.from({ length: count }, (_, index) => subject(`${prefix}${index}`, 8)).flat();
}

function recoverySubjects(count: number) {
  return Array.from({ length: count }, (_, index) => subject(`r${index}`, 16)).flat();
}

describe("conselho final", () => {
  it("aprova quem passou em todas as disciplinas", () => {
    expect(evaluateClosingStudent(student()).status).toBe("approved");
  });

  it("na 1ª e na 2ª série, aprova com progressão parcial com até 4 reprovações e retém com 5", () => {
    for (const gradeLevel of [1, 2] as const) {
      expect(evaluateClosingStudent(student({ gradeLevel, results: [...subject("mat", 28), ...failedSubjects(4)] })).status).toBe("partial_progression");
      expect(evaluateClosingStudent(student({ gradeLevel, results: [...subject("mat", 28), ...failedSubjects(5)] })).status).toBe("failed_grade");
    }
  });

  it("na 3ª série, só aprova com zero reprovações", () => {
    expect(evaluateClosingStudent(student({ gradeLevel: 3 })).status).toBe("approved");
    expect(evaluateClosingStudent(student({ gradeLevel: 3, results: [...subject("mat", 28), ...failedSubjects(1)] })).status).toBe("failed_grade");
    expect(evaluateClosingStudent(student({ gradeLevel: 3, finalResultOverride: "partial_progression", results: [...subject("mat", 28), ...failedSubjects(1)] })).status).toBe("failed_grade");
  });

  it("mostra disciplina em recuperação final como prova pendente", () => {
    const evaluation = evaluateClosingStudent(student({ gradeLevel: 3, results: [...subject("mat", 28), ...recoverySubjects(1)] }));
    expect(evaluation.pendingExamSubjects.map((item) => item.subjectId)).toEqual(["r0"]);
    expect(evaluation.status).toBe("pending_decision");
  });

  it("aplica Aprovar em disciplina única ainda sem nota do 4º bimestre", () => {
    const results = [
      ...subject("mat", 28),
      { subjectId: "prat", subjectName: "PRÁTICAS DE LGG E CHS NO TERRITÓRIO", term: 1, grade: 8, gradeMarker: null },
      { subjectId: "prat", subjectName: "PRÁTICAS DE LGG E CHS NO TERRITÓRIO", term: 2, grade: 7.5, gradeMarker: null },
      { subjectId: "prat", subjectName: "PRÁTICAS DE LGG E CHS NO TERRITÓRIO", term: 3, grade: 7, gradeMarker: null },
      { subjectId: "prat", subjectName: "PRÁTICAS DE LGG E CHS NO TERRITÓRIO", term: 4, grade: null, gradeMarker: "*" },
    ];
    const pending = evaluateClosingStudent(student({
      gradeLevel: 3,
      results,
    }), { considerFormativeItineraries: true });
    expect(pending.status).toBe("pending_decision");
    expect(pending.pendingExamSubjects.map((item) => item.subjectId)).toEqual(["prat"]);
    expect(planLonePendingSubjectApprovals([{ enrollmentId: "a", name: "Ana", evaluation: pending }]).approved).toEqual([
      { enrollmentId: "a", studentName: "Ana", subjects: [{ subjectId: "prat", subjectName: "PRÁTICAS DE LGG E CHS NO TERRITÓRIO" }] },
    ]);

    const approved = evaluateClosingStudent(student({
      gradeLevel: 3,
      results,
      manualAdjustmentSubjectIds: ["prat"],
    }), { considerFormativeItineraries: true });
    expect(approved.status).toBe("approved");
    expect(approved.subjects.find((item) => item.subjectId === "prat")).toMatchObject({
      situation: "approved",
      decision: "approved",
    });
    expect(planLonePendingSubjectApprovals([{ enrollmentId: "a", name: "Ana", evaluation: approved }]).approved).toHaveLength(0);
  });

  it("permite decidir aprovar, reprovar ou manter a prova pendente em cada disciplina", () => {
    const results = [...subject("mat", 28), ...recoverySubjects(1)];
    const approved = evaluateClosingStudent(student({ gradeLevel: 3, results, manualAdjustmentSubjectIds: ["r0"] }));
    expect(approved.status).toBe("approved");
    expect(approved.subjects.find((item) => item.subjectId === "r0")?.situation).toBe("approved");

    const failed = evaluateClosingStudent(student({ gradeLevel: 3, results, failedSubjectIds: ["r0"] }));
    expect(failed.status).toBe("failed_grade");

    const pending = evaluateClosingStudent(student({ gradeLevel: 3, results, manualAllowFinalExamSubjectIds: ["r0"] }));
    expect(pending.pendingExamSubjects).toHaveLength(1);
    expect(pending.subjects.find((item) => item.subjectId === "r0")?.decision).toBe("pending_exam");

    const failedThenPending = evaluateClosingStudent(student({
      gradeLevel: 1,
      results: [...subject("mat", 28), ...failedSubjects(1)],
      manualAllowFinalExamSubjectIds: ["f0"],
    }));
    expect(failedThenPending.subjects.find((item) => item.subjectId === "f0")?.decision).toBe("pending_exam");
  });

  it("conta como aprovada a disciplina com decisão Aprovar herdada do 4º bimestre", () => {
    const evaluation = evaluateClosingStudent(student({
      gradeLevel: 3,
      results: [...subject("mat", 28), ...subject("fis", 22)],
      manualAdjustmentSubjectIds: ["fis"],
      inheritedAdjustmentSubjectIds: ["fis"],
    }));
    expect(evaluation.status).toBe("approved");
    const inherited = evaluation.subjects.find((item) => item.subjectId === "fis");
    expect(inherited?.inherited).toBe(true);
    expect(inherited?.situation).toBe("approved");
  });

  it("usa aprovação condicionada somente quando marcada manualmente", () => {
    const automatic = evaluateClosingStudent(student({ gradeLevel: 3, results: [...subject("mat", 28), ...recoverySubjects(1)] }));
    expect(automatic.status).not.toBe("conditional_approval");
    const manual = evaluateClosingStudent(student({
      gradeLevel: 3,
      results: [...subject("mat", 28), ...recoverySubjects(1)],
      finalResultOverride: "conditional_approval",
    }));
    expect(manual.status).toBe("conditional_approval");
    expect(closingStatusLabel(manual.status, 3)).toBe("Em recuperação");
    expect(closingStatusLabel("failed_grade", 3)).toBe("Reprovado");
    expect(closingStatusLabel("failed_attendance", 3)).toBe("Reprovado");
    expect(closingStatusLabel("failed_grade", 1)).toBe("Reprovado por nota");
    expect(closingStatusLabel("failed_attendance", 2)).toBe("Reprovado por frequência");
  });

  it("mantém a reprovação por frequência abaixo de 75%", () => {
    expect(evaluateClosingStudent(student({ attendanceRate: 70 })).status).toBe("failed_attendance");
  });

  it("deixa para decisão a 1ª série quando as provas pendentes podem levar a 5 reprovações", () => {
    const evaluation = evaluateClosingStudent(student({ results: [...subject("mat", 28), ...failedSubjects(3), ...recoverySubjects(2)] }));
    expect(evaluation.status).toBe("pending_decision");
  });

  it("mantém progressão parcial quando provas pendentes não mudam o resultado da 1ª série", () => {
    const evaluation = evaluateClosingStudent(student({ results: [...subject("mat", 28), ...failedSubjects(2), ...recoverySubjects(1)] }));
    expect(evaluation.status).toBe("partial_progression");
  });

  it("respeita a configuração de itinerários", () => {
    const results = [...subject("mat", 28), ...subject("PROJETO DE VIDA", 8)];
    expect(evaluateClosingStudent(student({ gradeLevel: 3, results }), { considerFormativeItineraries: false }).status).toBe("approved");
    expect(evaluateClosingStudent(student({ gradeLevel: 3, results }), { considerFormativeItineraries: true }).status).toBe("failed_grade");
  });

  it("resume os resultados do conselho final", () => {
    const summary = summarizeClosingCouncil([
      evaluateClosingStudent(student()),
      evaluateClosingStudent(student({ finalResultOverride: "conditional_approval" })),
      evaluateClosingStudent(student({ results: failedSubjects(5) })),
    ]);
    expect(summary.approved).toBe(1);
    expect(summary.conditionalApproval).toBe(1);
    expect(summary.notApproved).toBe(1);
    expect(summary.forDeliberation).toBe(2);
  });

  it("conta no fluxo quem ainda não está reprovado e reduz a taxa só com reprovação definida", () => {
    const pending = evaluateClosingStudent(student({ gradeLevel: 3, results: [...subject("mat", 28), ...recoverySubjects(1)] }));
    const recovery = evaluateClosingStudent(student({ gradeLevel: 3, finalResultOverride: "conditional_approval", results: [...subject("mat", 28), ...recoverySubjects(1)] }));
    const partial = evaluateClosingStudent(student({ results: [...subject("mat", 28), ...failedSubjects(2)] }));
    const failedGrade = evaluateClosingStudent(student({ gradeLevel: 3, results: [...subject("mat", 28), ...failedSubjects(1)] }));
    const failedAttendance = evaluateClosingStudent(student({ attendanceRate: 70 }));
    const dropout = evaluateClosingStudent(student({ attendanceSituation: "dropout" }));
    const transferred = evaluateClosingStudent(student({ attendanceSituation: "transferred" }));

    expect(pending.status).toBe("pending_decision");
    expect(pending.countsAsFlowApproved).toBe(true);
    expect(recovery.status).toBe("conditional_approval");
    expect(recovery.countsAsFlowApproved).toBe(true);
    expect(partial.status).toBe("partial_progression");
    expect(partial.countsAsFlowApproved).toBe(true);
    expect(failedGrade.countsAsFlowApproved).toBe(false);
    expect(failedAttendance.countsAsFlowApproved).toBe(false);
    expect(dropout.countsAsFlowApproved).toBe(false);
    expect(transferred.countsAsFlowApproved).toBe(false);
    expect(transferred.countsInFlowDenominator).toBe(false);

    const approvedPending = evaluateClosingStudent(student({
      gradeLevel: 3,
      results: [...subject("mat", 28), ...recoverySubjects(1)],
      manualAdjustmentSubjectIds: ["r0"],
    }));
    const failedPending = evaluateClosingStudent(student({
      gradeLevel: 3,
      results: [...subject("mat", 28), ...recoverySubjects(1)],
      failedSubjectIds: ["r0"],
    }));
    expect(approvedPending.status).toBe("approved");
    expect(approvedPending.countsAsFlowApproved).toBe(true);
    expect(failedPending.status).toBe("failed_grade");
    expect(failedPending.countsAsFlowApproved).toBe(false);

    const before = summarizeClosingCouncil([pending, evaluateClosingStudent(student())]);
    const afterApproval = summarizeClosingCouncil([approvedPending, evaluateClosingStudent(student())]);
    const afterFailure = summarizeClosingCouncil([failedPending, evaluateClosingStudent(student())]);
    expect(before.flowApproved).toBe(2);
    expect(before.flowRate).toBe(100);
    expect(afterApproval.flowApproved).toBe(2);
    expect(afterApproval.flowRate).toBe(100);
    expect(afterFailure.flowApproved).toBe(1);
    expect(afterFailure.flowRate).toBe(50);
  });

  it("inclui reprovados na deliberação até serem marcados como discutidos", () => {
    const failedGrade = evaluateClosingStudent(student({ gradeLevel: 3, results: [...subject("mat", 28), ...failedSubjects(1)] }));
    expect(failedGrade.status).toBe("failed_grade");
    expect(failedGrade.needsDeliberation).toBe(true);
    expect(failedGrade.deliberationCase).toBe(true);
    const discussedFailure = evaluateClosingStudent(student({
      gradeLevel: 3,
      discussed: true,
      results: [...subject("mat", 28), ...failedSubjects(1)],
    }));
    expect(discussedFailure.needsDeliberation).toBe(false);
    expect(discussedFailure.deliberationCase).toBe(true);

    const failedAttendance = evaluateClosingStudent(student({ attendanceRate: 70 }));
    expect(failedAttendance.status).toBe("failed_attendance");
    expect(failedAttendance.needsDeliberation).toBe(true);
    expect(evaluateClosingStudent(student({ attendanceRate: 70, discussed: true })).needsDeliberation).toBe(false);

    const dropout = evaluateClosingStudent(student({ attendanceSituation: "dropout" }));
    expect(dropout.status).toBe("dropout");
    expect(dropout.needsDeliberation).toBe(true);
    expect(evaluateClosingStudent(student({ attendanceSituation: "dropout", discussed: true })).needsDeliberation).toBe(false);

    const pending = evaluateClosingStudent(student({ gradeLevel: 3, results: [...subject("mat", 28), ...recoverySubjects(1)] }));
    expect(pending.status).toBe("pending_decision");
    expect(pending.needsDeliberation).toBe(true);
    expect(evaluateClosingStudent(student({
      gradeLevel: 3,
      discussed: true,
      results: [...subject("mat", 28), ...recoverySubjects(1)],
    })).needsDeliberation).toBe(false);

    expect(evaluateClosingStudent(student()).needsDeliberation).toBe(false);
    expect(evaluateClosingStudent(student()).deliberationCase).toBe(false);
    expect(evaluateClosingStudent(student({ discussed: true })).deliberationCase).toBe(false);

    const inheritedApproval = evaluateClosingStudent(student({
      gradeLevel: 3,
      results: [...subject("mat", 28), ...subject("r0", 16)],
      manualAdjustmentSubjectIds: ["r0"],
      inheritedAdjustmentSubjectIds: ["r0"],
    }));
    expect(inheritedApproval.status).toBe("approved");
    expect(inheritedApproval.approvedByDecisionSubjects.some((item) => item.inherited)).toBe(true);
    expect(inheritedApproval.needsDeliberation).toBe(false);
    expect(inheritedApproval.deliberationCase).toBe(false);

    const forcedApproved = evaluateClosingStudent(student({
      gradeLevel: 3,
      finalResultOverride: "approved",
      results: [...subject("mat", 28), ...recoverySubjects(1)],
    }));
    expect(forcedApproved.status).toBe("approved");
    expect(forcedApproved.needsDeliberation).toBe(false);

    const summary = summarizeClosingCouncil([
      failedGrade,
      evaluateClosingStudent(student({ gradeLevel: 3, discussed: true, results: [...subject("mat", 28), ...failedSubjects(1)] })),
    ]);
    expect(summary.notApproved).toBe(2);
    expect(summary.forDeliberation).toBe(1);
  });

  it("marca como aprovadas as disciplinas que aceitam decisão do conselho", () => {
    const result = approveDecidableSubjects([
      { subjectId: "pending", canDecide: true },
      { subjectId: "failed", canDecide: true },
      { subjectId: "exam", canDecide: true },
      { subjectId: "inherited", canDecide: true },
      { subjectId: "by-points", canDecide: false },
    ], {
      gradeAdjustmentSubjectIds: ["inherited"],
      allowFinalExamSubjectIds: ["exam"],
      failedSubjectIds: ["failed"],
    });
    expect(result.gradeAdjustmentSubjectIds).toEqual(["inherited", "pending", "failed", "exam"]);
    expect(result.allowFinalExamSubjectIds).toEqual([]);
    expect(result.failedSubjectIds).toEqual([]);
  });

  it("aprova a disciplina única pendente e preserva a marcada como Reprovar", () => {
    const pending = evaluateClosingStudent(student({
      gradeLevel: 3,
      results: [...subject("mat", 28), ...recoverySubjects(1)],
    }));
    const unmarkedFail = evaluateClosingStudent(student({
      gradeLevel: 3,
      results: [...subject("mat", 28), ...failedSubjects(1)],
    }));
    const reprove = evaluateClosingStudent(student({
      gradeLevel: 3,
      results: [...subject("mat", 28), ...failedSubjects(1)],
      failedSubjectIds: ["f0"],
    }));
    const twoPending = evaluateClosingStudent(student({
      gradeLevel: 3,
      results: [...subject("mat", 28), ...recoverySubjects(2)],
    }));
    const alreadyApproved = evaluateClosingStudent(student());
    const dropout = evaluateClosingStudent(student({
      attendanceSituation: "dropout",
      results: [...subject("mat", 28), ...recoverySubjects(1)],
    }));
    const markedPending = evaluateClosingStudent(student({
      gradeLevel: 3,
      results: [...subject("mat", 28), ...recoverySubjects(1)],
      manualAllowFinalExamSubjectIds: ["r0"],
    }));

    const plan = planLonePendingSubjectApprovals([
      { enrollmentId: "pending", name: "Ana", evaluation: pending },
      { enrollmentId: "unmarked", name: "Bruno", evaluation: unmarkedFail },
      { enrollmentId: "reprove", name: "Carla", evaluation: reprove },
      { enrollmentId: "two", name: "Diego", evaluation: twoPending },
      { enrollmentId: "ok", name: "Eva", evaluation: alreadyApproved },
      { enrollmentId: "out", name: "Fábio", evaluation: dropout },
      { enrollmentId: "exam", name: "Gabi", evaluation: markedPending },
    ]);
    expect(plan.approved.map((item) => `${item.studentName}:${item.subjects.map((subject) => subject.subjectId).join(",")}`)).toEqual(["Ana:r0", "Bruno:f0", "Gabi:r0"]);
    expect(plan.skippedReprove.map((item) => `${item.studentName}:${item.subjects.map((subject) => subject.subjectId).join(",")}`)).toEqual(["Carla:f0"]);

    const twoPlan = planLonePendingSubjectApprovals([
      { enrollmentId: "two", name: "Diego", evaluation: twoPending },
      { enrollmentId: "pending", name: "Ana", evaluation: pending },
      { enrollmentId: "mixed", name: "Helena", evaluation: evaluateClosingStudent(student({
        gradeLevel: 3,
        results: [...subject("mat", 28), ...recoverySubjects(2)],
        failedSubjectIds: ["r0"],
      })) },
    ], 2);
    expect(twoPlan.approved.map((item) => `${item.studentName}:${item.subjects.map((subject) => subject.subjectId).join(",")}`)).toEqual(["Diego:r0,r1"]);
    expect(twoPlan.skippedReprove.map((item) => item.studentName)).toEqual(["Helena"]);
    expect(planLonePendingSubjectApprovals([{ enrollmentId: "two", name: "Diego", evaluation: twoPending }], 1).approved).toHaveLength(0);

    const applied = approveLonePendingSubject({
      gradeAdjustmentSubjectIds: [],
      allowFinalExamSubjectIds: ["r0"],
      failedSubjectIds: [],
    }, "r0");
    expect(applied.gradeAdjustmentSubjectIds).toEqual(["r0"]);
    expect(applied.allowFinalExamSubjectIds).toEqual([]);
  });

  it("não aplica aprovação condicionada no cálculo do 4º bimestre", () => {
    const evaluation = evaluateFinalStudent(student({ finalResultOverride: "conditional_approval" }));
    expect(evaluation.status).toBe("approved");
    expect(evaluation.isManualOverride).toBe(false);
  });
});
