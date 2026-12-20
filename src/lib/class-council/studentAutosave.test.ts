import { describe, expect, it, vi } from "vitest";
import { createStudentAutosave, type StudentDraft } from "./studentAutosave";

const initial: StudentDraft = {
  discussed: true,
  activitiesStatus: "not_informed",
  attendanceSituation: "infrequent",
  pedagogicalObservation: "",
  positiveNotes: "",
  behaviors: [],
  finalResultOverride: null,
  nextYearNotes: "",
  gradeAdjustmentSubjectIds: ["math"],
  allowFinalExamSubjectIds: ["history"],
  failedSubjectIds: [],
};

function deferredWrite() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function setup(baseline = initial, isFinalTerm = true) {
  let draft = baseline;
  const autosave = createStudentAutosave({ student: baseline }, isFinalTerm);
  const write = vi.fn<(patch: Partial<StudentDraft>) => Promise<void>>().mockResolvedValue(undefined);
  const state = vi.fn();
  return {
    edit(patch: Partial<StudentDraft>) { draft = { ...draft, ...patch }; },
    save: () => autosave.save("student", () => draft, write, state),
    hasPending: () => autosave.hasPending("student", draft),
    write,
    state,
  };
}

describe("salvamento automático do registro do estudante", () => {
  it("salva somente a observação alterada no Conselho Final", async () => {
    const form = setup();
    form.edit({ nextYearNotes: "Acompanhar no próximo ano", gradeAdjustmentSubjectIds: ["math"] });

    expect(await form.save()).toBe(true);
    expect(form.write).toHaveBeenCalledExactlyOnceWith({ nextYearNotes: "Acompanhar no próximo ano" });
    expect(form.hasPending()).toBe(false);
    expect(await form.save()).toBe(true);
    expect(form.write).toHaveBeenCalledTimes(1);
  });

  it("envia a observação bimestral sem reenviar frequência ou comportamento", async () => {
    const form = setup({ ...initial, discussed: false }, false);
    form.edit({ pedagogicalObservation: "Registro bimestral", discussed: true });

    await form.save();

    expect(form.write).toHaveBeenCalledExactlyOnceWith({ pedagogicalObservation: "Registro bimestral", discussed: true });
  });

  it("preserva o desmarque explícito que o servidor poderia inferir como discutido", async () => {
    const form = setup({ ...initial, discussed: false });
    form.edit({ nextYearNotes: "Acompanhar no próximo ano" });

    await form.save();

    expect(form.write).toHaveBeenCalledExactlyOnceWith({ nextYearNotes: "Acompanhar no próximo ano", discussed: false });
  });

  it("envia valores vazios intencionais para remover ajustes, deliberação e observação", async () => {
    const form = setup({ ...initial, finalResultOverride: "approved", nextYearNotes: "Anterior" });
    form.edit({ gradeAdjustmentSubjectIds: [], finalResultOverride: null, nextYearNotes: "" });

    await form.save();

    expect(form.write).toHaveBeenCalledExactlyOnceWith({ gradeAdjustmentSubjectIds: [], finalResultOverride: null, nextYearNotes: "" });
  });

  it("envia a lista vazia quando o último comportamento é removido", async () => {
    const form = setup({ ...initial, behaviors: [{ category: "excessive_talking", description: null }] }, false);
    form.edit({ behaviors: [] });

    await form.save();

    expect(form.write).toHaveBeenCalledExactlyOnceWith({ behaviors: [] });
  });

  it("compartilha a gravação em andamento e envia a edição mais recente depois da confirmação", async () => {
    const firstWrite = deferredWrite();
    const secondWrite = deferredWrite();
    const form = setup();
    form.write.mockReturnValueOnce(firstWrite.promise).mockReturnValueOnce(secondWrite.promise);

    form.edit({ nextYearNotes: "Primeira versão" });
    const completion = form.save();
    await vi.waitFor(() => expect(form.write).toHaveBeenCalledTimes(1));
    form.edit({ nextYearNotes: "Segunda versão" });
    form.edit({ nextYearNotes: "Versão final" });
    expect(form.save()).toBe(completion);
    expect(form.write).toHaveBeenCalledTimes(1);

    firstWrite.resolve();
    await vi.waitFor(() => expect(form.write).toHaveBeenNthCalledWith(2, { nextYearNotes: "Versão final" }));
    expect(form.hasPending()).toBe(true);
    expect(form.state.mock.calls).toEqual([["saving"]]);

    secondWrite.resolve();
    expect(await completion).toBe(true);
    expect(form.hasPending()).toBe(false);
    expect(form.state.mock.calls).toEqual([["saving"], ["saved"]]);
  });

  it("trata um retorno ao valor original como pendente enquanto a requisição anterior não termina", async () => {
    const firstWrite = deferredWrite();
    const form = setup();
    form.write.mockReturnValueOnce(firstWrite.promise);
    form.edit({ nextYearNotes: "Temporária" });
    const save = form.save();
    await vi.waitFor(() => expect(form.write).toHaveBeenCalledTimes(1));

    form.edit({ nextYearNotes: "" });
    expect(form.hasPending()).toBe(true);
    firstWrite.resolve();

    expect(await save).toBe(true);
    expect(form.write.mock.calls).toEqual([[{ nextYearNotes: "Temporária" }], [{ nextYearNotes: "" }]]);
    expect(form.hasPending()).toBe(false);
  });

  it("mantém o erro e reenvia os campos que podem ter sido gravados parcialmente", async () => {
    const firstWrite = deferredWrite();
    const form = setup();
    form.write.mockReturnValueOnce(firstWrite.promise);
    form.edit({ nextYearNotes: "Temporária", attendanceSituation: "dropout" });
    const save = form.save();
    await vi.waitFor(() => expect(form.write).toHaveBeenCalledTimes(1));
    form.edit({ nextYearNotes: "" });
    firstWrite.reject(new Error("Resposta não confirmada"));

    expect(await save).toBe(false);
    expect(form.state).toHaveBeenLastCalledWith("error");
    expect(form.hasPending()).toBe(true);
    expect(form.write).toHaveBeenCalledTimes(1);
    expect(await form.save()).toBe(true);
    expect(form.write).toHaveBeenNthCalledWith(2, { nextYearNotes: "", attendanceSituation: "dropout" });
    expect(form.hasPending()).toBe(false);
  });

  it("não faz outro estudante esperar pela gravação que está em andamento", async () => {
    const firstWrite = deferredWrite();
    const autosave = createStudentAutosave({ first: initial, second: initial }, true);
    const pending = autosave.save("first", () => ({ ...initial, nextYearNotes: "Primeiro" }), () => firstWrite.promise, vi.fn());
    const otherWrite = vi.fn().mockResolvedValue(undefined);

    expect(await autosave.save("second", () => ({ ...initial, nextYearNotes: "Segundo" }), otherWrite, vi.fn())).toBe(true);
    expect(otherWrite).toHaveBeenCalledExactlyOnceWith({ nextYearNotes: "Segundo" });
    expect(autosave.hasPending("first", initial)).toBe(true);
    firstWrite.resolve();
    await pending;
  });
});
