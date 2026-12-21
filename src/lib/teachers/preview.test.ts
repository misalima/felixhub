import { describe, expect, it } from "vitest";
import { suggestDisplayNames } from "./names";
import {
  buildConfirmationOperations,
  buildTeacherImportPreview,
  computeCouncilEffects,
  incomingFromSigeduc,
  teachersLeftWithoutAssignments,
  type CouncilSubjectState,
  type RegistryState,
} from "./preview";
import type { TeacherAssignmentRow } from "./types";

function row(turma: string, componente: string, professor: string | null, situacao: TeacherAssignmentRow["situacao"] = "ABERTA", line = 1): TeacherAssignmentRow {
  return { serie: "ENSINO MÉDIO - 1ª SÉRIE", turma, turno: "MATUTINO", componente, ch: 1, professor, alocadoEm: null, situacao, line };
}

function subject(partial: Partial<CouncilSubjectState> & Pick<CouncilSubjectState, "subjectId">): CouncilSubjectState {
  return {
    councilId: "c1",
    councilLabel: "4º bimestre",
    councilStatus: "in_progress",
    councilKind: "bimester",
    councilOpen: true,
    councilCompleted: false,
    classCode: "EMMAT1A",
    className: "1MA",
    subjectNormalizedName: "artes",
    subjectDisplayName: "ARTES",
    teacherName: null,
    teacherSource: null,
    teacherId: null,
    ...partial,
  };
}

function state(partial: Partial<RegistryState> = {}): RegistryState {
  return { schoolYear: 2026, version: 3, teachers: [], assignments: [], subjects: [], ...partial };
}

function previewFor(registry: RegistryState, rows: TeacherAssignmentRow[]) {
  return buildTeacherImportPreview({
    state: registry,
    source: "sigeduc",
    fileFormat: "pdf",
    fileName: "professores.pdf",
    incoming: incomingFromSigeduc(rows),
    issues: [],
    readingRows: rows,
  });
}

describe("nome de exibição", () => {
  it("sugere o primeiro nome e distingue nomes repetidos", () => {
    const suggestions = suggestDisplayNames(["ANA FICTICIA SILVA", "BRUNO FICTICIO SOUZA", "BRUNO FICTICIO LIMA"]);
    expect(suggestions.get("ANA FICTICIA SILVA")).toBe("Ana");
    expect(suggestions.get("BRUNO FICTICIO SOUZA")).toBe("Bruno Ficticio Souza");
    expect(suggestions.get("BRUNO FICTICIO LIMA")).toBe("Bruno Ficticio Lima");
    const distinctSurname = suggestDisplayNames(["BRUNO FICTICIO SOUZA", "BRUNO LIMA SOUZA"]);
    expect(distinctSurname.get("BRUNO FICTICIO SOUZA")).toBe("Bruno Ficticio");
    expect(distinctSurname.get("BRUNO LIMA SOUZA")).toBe("Bruno Lima");
  });

  it("usa o nome de exibição editado na prévia ao aplicar no conselho", () => {
    const preview = previewFor(state({ subjects: [subject({ subjectId: "s1" })] }), [row("EMMAT1A", "ARTES", "PROFESSOR FICTICIO ALFA")]);
    const teacher = preview.teachers[0];
    expect(teacher.isNew).toBe(true);
    const { operations } = buildConfirmationOperations(preview, { displayNames: { [teacher.key]: "Alfinha" } });
    expect(operations.teachers[0].displayName).toBe("Alfinha");
    expect(operations.subjectUpdates).toEqual([expect.objectContaining({ subjectId: "s1", teacherName: "Alfinha", source: "assignment" })]);
  });

  it("mantém o nome de exibição já cadastrado em nova importação", () => {
    const preview = previewFor(state({
      teachers: [{ id: "t1", fullName: "PROFESSOR FICTICIO ALFA", normalizedName: "PROFESSOR FICTICIO ALFA", displayName: "Nome Escolhido" }],
    }), [row("EMMAT1A", "ARTES", "PROFESSOR FICTICIO ALFA")]);
    expect(preview.teachers[0]).toMatchObject({ isNew: false, displayName: "Nome Escolhido" });
  });
});

describe("prévia da lotação", () => {
  it("ignora progressão parcial, EJA e componentes excluídos", () => {
    const preview = previewFor(state(), [
      row("EMMAT1A", "ARTES", "PROFESSOR FICTICIO ALFA"),
      row("EM1PP2026.1", "BIOLOGIA", null),
      row("EJAMNOTEJAEA-LING", "QUÍMICA", "PROFESSOR FICTICIO BETA"),
      row("EMMAT3A", "ARTE", null, "EXCLUÍDA"),
    ]);
    expect(preview.assignments.map((item) => item.classCode)).toEqual(["EMMAT1A"]);
    expect(preview.ignored).toMatchObject({ partialProgression: 1, eja: 1, excluded: 1 });
  });

  it("aceita turma regular da 2ª série e lista turma regular desconhecida", () => {
    const preview = previewFor(state(), [
      row("EMMAT2A", "ARTES", "PROFESSOR FICTICIO ALFA"),
      row("EMNOT1A", "ARTES", "PROFESSOR FICTICIO ALFA"),
    ]);
    expect(preview.assignments.map((item) => item.classCode)).toContain("EMMAT2A");
    expect(preview.unknownClasses).toEqual([{ classCode: "EMNOT1A", rows: 1 }]);
    const withoutChoice = buildConfirmationOperations(preview, {});
    expect(withoutChoice.operations.assignments.map((item) => item.classCode)).toEqual(["EMMAT2A"]);
    const withChoice = buildConfirmationOperations(preview, { includeUnknownClasses: ["EMNOT1A"] });
    expect(withChoice.operations.assignments.map((item) => item.classCode).sort()).toEqual(["EMMAT2A", "EMNOT1A"]);
  });

  it("preserva correção manual central por padrão e substitui quando escolhido", () => {
    const registry = state({
      teachers: [
        { id: "t1", fullName: "PROFESSOR FICTICIO ALFA", normalizedName: "PROFESSOR FICTICIO ALFA", displayName: "Alfa" },
        { id: "t2", fullName: "PROFESSOR FICTICIO BETA", normalizedName: "PROFESSOR FICTICIO BETA", displayName: "Beta" },
      ],
      assignments: [{ id: "a1", classCode: "EMMAT1A", subjectNormalizedName: "artes", subjectDisplayName: "ARTES", teacherId: "t1", source: "manual", componentStatus: null }],
    });
    const preview = previewFor(registry, [row("EMMAT1A", "ARTES", "PROFESSOR FICTICIO BETA")]);
    expect(preview.assignments[0].kind).toBe("manual_conflict");
    expect(buildConfirmationOperations(preview, {}).operations.assignments).toEqual([]);
    expect(buildConfirmationOperations(preview, { overwriteCentralManual: [preview.assignments[0].key] }).operations.assignments[0]).toMatchObject({ teacherKey: "t2" });
  });

  it("propõe remoção de lotação ausente e só remove quando confirmada", () => {
    const registry = state({
      teachers: [{ id: "t1", fullName: "PROFESSOR FICTICIO ALFA", normalizedName: "PROFESSOR FICTICIO ALFA", displayName: "Alfa" }],
      assignments: [
        { id: "a1", classCode: "EMMAT1A", subjectNormalizedName: "artes", subjectDisplayName: "ARTES", teacherId: "t1", source: "sigeduc", componentStatus: "ABERTA" },
        { id: "a2", classCode: "EMMAT1A", subjectNormalizedName: "biologia", subjectDisplayName: "BIOLOGIA", teacherId: "t1", source: "sigeduc", componentStatus: "ABERTA" },
      ],
      subjects: [subject({ subjectId: "s2", subjectNormalizedName: "biologia", subjectDisplayName: "BIOLOGIA", teacherName: "Alfa", teacherSource: "assignment", teacherId: "t1" })],
    });
    const preview = previewFor(registry, [row("EMMAT1A", "ARTES", "PROFESSOR FICTICIO ALFA")]);
    expect(preview.removals.map((item) => [item.subject, item.reason])).toEqual([["BIOLOGIA", "missing"]]);
    expect(buildConfirmationOperations(preview, {}).operations.removals).toEqual([]);
    const confirmed = buildConfirmationOperations(preview, { removals: [preview.removals[0].key] }).operations;
    expect(confirmed.removals).toEqual([{ classCode: "EMMAT1A", subjectNormalizedName: "biologia" }]);
    expect(confirmed.subjectUpdates).toEqual([expect.objectContaining({ subjectId: "s2", teacherName: null })]);
  });

  it("identifica o professor que fica sem lotação quando suas disciplinas passam para outro professor", () => {
    const registry = state({
      teachers: [
        { id: "t1", fullName: "PROFESSOR FICTICIO ALFA", normalizedName: "PROFESSOR FICTICIO ALFA", displayName: "Alfa" },
        { id: "t2", fullName: "PROFESSOR FICTICIO BETA", normalizedName: "PROFESSOR FICTICIO BETA", displayName: "Beta" },
      ],
      assignments: [
        { id: "a1", classCode: "EMMAT1A", subjectNormalizedName: "artes", subjectDisplayName: "ARTES", teacherId: "t1", source: "sigeduc", componentStatus: "ABERTA" },
        { id: "a2", classCode: "EMMAT1A", subjectNormalizedName: "biologia", subjectDisplayName: "BIOLOGIA", teacherId: "t2", source: "sigeduc", componentStatus: "ABERTA" },
      ],
    });
    const preview = previewFor(registry, [
      row("EMMAT1A", "ARTES", "PROFESSOR FICTICIO BETA"),
      row("EMMAT1A", "BIOLOGIA", "PROFESSOR FICTICIO BETA"),
    ]);
    expect(teachersLeftWithoutAssignments(preview, {})).toEqual([
      expect.objectContaining({ id: "t1", displayName: "Alfa", previousAssignments: 1, dependsOnProposedRemovals: false }),
    ]);
  });

  it("indica que o professor só fica sem lotação se a remoção proposta for marcada", () => {
    const registry = state({
      teachers: [
        { id: "t1", fullName: "PROFESSOR FICTICIO ALFA", normalizedName: "PROFESSOR FICTICIO ALFA", displayName: "Alfa" },
        { id: "t2", fullName: "PROFESSOR FICTICIO BETA", normalizedName: "PROFESSOR FICTICIO BETA", displayName: "Beta" },
      ],
      assignments: [
        { id: "a1", classCode: "EMMAT1A", subjectNormalizedName: "artes", subjectDisplayName: "ARTES", teacherId: "t1", source: "sigeduc", componentStatus: "ABERTA" },
        { id: "a2", classCode: "EMMAT1A", subjectNormalizedName: "biologia", subjectDisplayName: "BIOLOGIA", teacherId: "t2", source: "sigeduc", componentStatus: "ABERTA" },
      ],
    });
    const preview = previewFor(registry, [row("EMMAT1A", "BIOLOGIA", "PROFESSOR FICTICIO BETA")]);
    expect(teachersLeftWithoutAssignments(preview, {})).toEqual([
      expect.objectContaining({ id: "t1", dependsOnProposedRemovals: true }),
    ]);
    expect(teachersLeftWithoutAssignments(preview, { removals: [preview.removals[0].key] })).toEqual([
      expect.objectContaining({ id: "t1", dependsOnProposedRemovals: false }),
    ]);
  });

  it("mantém o professor que conserva uma correção manual", () => {
    const registry = state({
      teachers: [
        { id: "t1", fullName: "PROFESSOR FICTICIO ALFA", normalizedName: "PROFESSOR FICTICIO ALFA", displayName: "Alfa" },
        { id: "t2", fullName: "PROFESSOR FICTICIO BETA", normalizedName: "PROFESSOR FICTICIO BETA", displayName: "Beta" },
      ],
      assignments: [{ id: "a1", classCode: "EMMAT1A", subjectNormalizedName: "artes", subjectDisplayName: "ARTES", teacherId: "t1", source: "manual", componentStatus: null }],
    });
    const preview = previewFor(registry, [row("EMMAT1A", "ARTES", "PROFESSOR FICTICIO BETA")]);
    expect(teachersLeftWithoutAssignments(preview, {})).toEqual([]);
    expect(teachersLeftWithoutAssignments(preview, { overwriteCentralManual: [preview.assignments[0].key] }).map((teacher) => teacher.id)).toEqual(["t1"]);
  });

  it("pede escolha quando a mesma disciplina tem professores diferentes", () => {
    const preview = previewFor(state(), [
      row("EMMAT1A", "ARTES", "PROFESSOR FICTICIO ALFA"),
      row("EMMAT1A", "ARTES", "PROFESSOR FICTICIO BETA"),
    ]);
    expect(preview.duplicates).toHaveLength(1);
    expect(buildConfirmationOperations(preview, {}).errors).toHaveLength(1);
  });
});

describe("aplicação nos conselhos", () => {
  const teachers = [{ id: "t1", fullName: "PROFESSOR FICTICIO ALFA", normalizedName: "PROFESSOR FICTICIO ALFA", displayName: "Alfa" }];
  const assignments = [{ id: "a1", classCode: "EMMAT1A", subjectNormalizedName: "artes", subjectDisplayName: "ARTES", teacherId: "t1", source: "sigeduc" as const, componentStatus: "ABERTA" }];

  it("preenche vazios, atualiza valores da lotação e preserva edição manual", () => {
    const preview = previewFor(state({
      teachers,
      assignments,
      subjects: [
        subject({ subjectId: "empty" }),
        subject({ subjectId: "assigned", teacherName: "Antigo", teacherSource: "assignment" }),
        subject({ subjectId: "manual", teacherName: "Manual", teacherSource: "manual" }),
      ],
    }), [row("EMMAT1A", "ARTES", "PROFESSOR FICTICIO ALFA")]);
    const effects = Object.fromEntries(preview.councilEffects.map((effect) => [effect.subjectId, effect.kind]));
    expect(effects).toEqual({ empty: "fill", assigned: "update", manual: "manual_conflict" });
    const operations = buildConfirmationOperations(preview, {}).operations;
    expect(operations.subjectUpdates.map((item) => item.subjectId).sort()).toEqual(["assigned", "empty"]);
    const overwritten = buildConfirmationOperations(preview, { overwriteCouncilManual: ["manual"] }).operations;
    expect(overwritten.subjectUpdates.map((item) => item.subjectId).sort()).toEqual(["assigned", "empty", "manual"]);
  });

  it("separa conselhos concluídos da aplicação automática", () => {
    const preview = previewFor(state({
      teachers,
      assignments,
      subjects: [
        subject({ subjectId: "open" }),
        subject({ subjectId: "done", councilId: "c2", councilStatus: "completed", councilOpen: false, councilCompleted: true }),
        subject({ subjectId: "final", councilId: "c3", councilKind: "final", councilLabel: "Conselho final" }),
      ],
    }), [row("EMMAT1A", "ARTES", "PROFESSOR FICTICIO ALFA")]);
    expect(preview.councilEffects.map((effect) => effect.subjectId).sort()).toEqual(["final", "open"]);
    expect(preview.completedCouncilEffects.map((effect) => effect.subjectId)).toEqual(["done"]);
    expect(buildConfirmationOperations(preview, {}).operations.subjectUpdates.map((item) => item.subjectId)).not.toContain("done");
    expect(computeCouncilEffects(preview, {}).completed).toHaveLength(1);
  });
});
