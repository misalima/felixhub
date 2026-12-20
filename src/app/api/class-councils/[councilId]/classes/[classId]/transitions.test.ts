import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ requireCouncilStaff: vi.fn(), rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/class-council/auth", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/class-council/auth")>(),
  requireCouncilStaff: mocks.requireCouncilStaff,
}));
vi.mock("@/lib/supabaseAdmin", () => ({ supabaseAdmin: { rpc: mocks.rpc, from: mocks.from } }));

import { CouncilAuthError } from "@/lib/class-council/auth";
import { POST as complete } from "./complete/route";
import { POST as reopen } from "./reopen/route";

const councilId = "00000000-0000-4000-8000-000000000001";
const classId = "00000000-0000-4000-8000-000000000002";
const actorId = "00000000-0000-4000-8000-000000000003";
const rpcArgs = { p_council_id: councilId, p_class_id: classId, p_actor_id: actorId };
const timing = /^auth;dur=\d+\.\d, update;dur=\d+\.\d, total;dur=\d+\.\d$/;

function request(action: "complete" | "reopen") {
  const post = action === "complete" ? complete : reopen;
  return post(
    new NextRequest(`http://localhost/api/class-councils/${councilId}/classes/${classId}/${action}`, { method: "POST" }),
    { params: Promise.resolve({ councilId, classId }) },
  );
}

describe("transições individuais da turma", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireCouncilStaff.mockResolvedValue({ user: { id: actorId } });
  });

  it("conclui com uma única chamada ao banco e mantém a resposta da API", async () => {
    const data = { id: classId, status: "completed", completed_at: "2026-12-20T20:00:00Z" };
    mocks.rpc.mockReturnValue({ single: async () => ({ data, error: null }) });

    const response = await request("complete");

    expect(response.status).toBe(200);
    expect(response.headers.get("Server-Timing")).toMatch(timing);
    expect(await response.json()).toEqual(data);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("complete_class_council_class", rpcArgs);
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.requireCouncilStaff.mock.invocationCallOrder[0]).toBeLessThan(mocks.rpc.mock.invocationCallOrder[0]);
  });

  it.each([
    ["PT404", "not_found", 404, "Turma não encontrada."],
    ["PT409", "class_read_only", 409, "A turma concluída está disponível somente para leitura."],
    ["PT409", "participant_required", 409, "Adicione pelo menos um participante antes de concluir a turma."],
  ])("preserva o erro de conclusão %s/%s", async (code, details, status, message) => {
    mocks.rpc.mockReturnValue({ single: async () => ({ data: null, error: { code, details, message } }) });

    const response = await request("complete");

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ code: details, error: message });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("não confirma a conclusão se a operação falhar no banco", async () => {
    mocks.rpc.mockReturnValue({ single: async () => ({ data: null, error: { code: "23503", message: "Audit insert failed" } }) });

    const response = await request("complete");

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Não foi possível concluir a operação." });
  });

  it("mede a reabertura sem alterar a operação ou a resposta", async () => {
    mocks.rpc.mockResolvedValue({ data: true, error: null });

    const response = await request("reopen");

    expect(response.status).toBe(200);
    expect(response.headers.get("Server-Timing")).toMatch(timing);
    expect(await response.json()).toEqual({ id: classId, status: "in_progress" });
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("reopen_class_council_class", rpcArgs);
  });

  it.each(["complete", "reopen"] as const)("não chama o banco na rota %s se o usuário não tem acesso", async (action) => {
    mocks.requireCouncilStaff.mockRejectedValue(new CouncilAuthError("Sessão necessária.", 401));

    expect((await request(action)).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
