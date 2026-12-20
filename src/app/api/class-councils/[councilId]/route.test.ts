import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  requireCouncilStaff: vi.fn(),
  archiveCouncil: vi.fn(),
  getCouncilOverview: vi.fn(),
  getCouncilPage: vi.fn(),
  listCouncilClassOptions: vi.fn(),
}));

vi.mock("@/lib/class-council/auth", () => ({
  requireCouncilStaff: mocks.requireCouncilStaff,
  CouncilAuthError: class CouncilAuthError extends Error {
    constructor(message: string, public readonly status: number) { super(message); }
  },
}));
vi.mock("@/services/server/classCouncilService", () => ({
  archiveCouncil: mocks.archiveCouncil,
  getCouncilOverview: mocks.getCouncilOverview,
  getCouncilPage: mocks.getCouncilPage,
  listCouncilClassOptions: mocks.listCouncilClassOptions,
}));

import { CouncilAuthError } from "@/lib/class-council/auth";
import { DELETE, GET } from "./route";

const councilId = "00000000-0000-4000-8000-000000000001";

describe("GET /api/class-councils/:councilId", () => {
  function get(query = "", id = councilId) {
    return GET(new NextRequest(`http://localhost/api/class-councils/${id}${query}`), { params: Promise.resolve({ councilId: id }) });
  }

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireCouncilStaff.mockResolvedValue({ user: { id: "actor-id" } });
  });

  it("consulta só as opções de turma, sem calcular o panorama", async () => {
    const classes = [{ id: "turma-a", official_code: "1A", display_name: "1ª A" }];
    mocks.listCouncilClassOptions.mockResolvedValue(classes);

    const response = await get("?view=class-options");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ classes });
    expect(mocks.listCouncilClassOptions).toHaveBeenCalledExactlyOnceWith(councilId);
    expect(mocks.getCouncilOverview).not.toHaveBeenCalled();
  });

  it("preserva o panorama por padrão", async () => {
    const overview = { council: { id: councilId }, metrics: { students: 25 } };
    mocks.getCouncilOverview.mockResolvedValue(overview);

    expect(await (await get()).json()).toEqual(overview);
    expect(mocks.getCouncilOverview).toHaveBeenCalledExactlyOnceWith(councilId);
    expect(mocks.getCouncilPage).not.toHaveBeenCalled();
    expect(mocks.listCouncilClassOptions).not.toHaveBeenCalled();
  });

  it("consulta a versão compacta para a página do Conselho", async () => {
    const page = { council: { id: councilId }, studentDetails: [] };
    mocks.getCouncilPage.mockResolvedValue(page);

    const response = await get("?view=page");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(page);
    expect(mocks.getCouncilPage).toHaveBeenCalledExactlyOnceWith(councilId);
    expect(mocks.getCouncilOverview).not.toHaveBeenCalled();
    expect(mocks.listCouncilClassOptions).not.toHaveBeenCalled();
  });

  it.each(["class-options", "page"])("não consulta a visão %s sem acesso ou com ID inválido", async (view) => {
    mocks.requireCouncilStaff.mockRejectedValueOnce(new CouncilAuthError("Acesso restrito.", 403));

    expect((await get(`?view=${view}`)).status).toBe(403);
    expect((await get(`?view=${view}`, "invalido")).status).toBe(400);
    expect(mocks.getCouncilPage).not.toHaveBeenCalled();
    expect(mocks.listCouncilClassOptions).not.toHaveBeenCalled();
    expect(mocks.getCouncilOverview).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/class-councils/:councilId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireCouncilStaff.mockResolvedValue({ user: { id: "actor-id" } });
    mocks.archiveCouncil.mockResolvedValue({ id: "00000000-0000-4000-8000-000000000001", status: "archived" });
  });

  it("executa o guard antes de arquivar e usa o usuário autenticado como autor", async () => {
    const response = await DELETE(new NextRequest(`http://localhost/api/class-councils/${councilId}`, { method: "DELETE" }), { params: Promise.resolve({ councilId }) });

    expect(response.status).toBe(200);
    expect(mocks.requireCouncilStaff).toHaveBeenCalledOnce();
    expect(mocks.archiveCouncil).toHaveBeenCalledWith(councilId, "actor-id");
    expect(mocks.requireCouncilStaff.mock.invocationCallOrder[0]).toBeLessThan(mocks.archiveCouncil.mock.invocationCallOrder[0]);
  });
});
