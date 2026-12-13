import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  requireCouncilStaff: vi.fn(),
  autoApproveCloseGrades: vi.fn(),
}));

vi.mock("@/lib/class-council/auth", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/class-council/auth")>(),
  requireCouncilStaff: mocks.requireCouncilStaff,
}));
vi.mock("@/services/server/classCouncilService", () => ({
  autoApproveCloseGrades: mocks.autoApproveCloseGrades,
}));

import { POST } from "./route";

const councilId = "00000000-0000-4000-8000-000000000001";
const classId = "00000000-0000-4000-8000-000000000002";

describe("POST /api/class-councils/:councilId/classes/:classId/auto-approve", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireCouncilStaff.mockResolvedValue({ user: { id: "actor-id" } });
    mocks.autoApproveCloseGrades.mockResolvedValue({ studentCount: 3, subjectCount: 5, maxMissingPoints: 2 });
  });

  it("autoriza antes do serviço e encaminha o limite informado", async () => {
    const request = new NextRequest(`http://localhost/api/class-councils/${councilId}/classes/${classId}/auto-approve`, {
      method: "POST",
      body: JSON.stringify({ maxMissingPoints: 2 }),
    });
    const response = await POST(request, { params: Promise.resolve({ councilId, classId }) });

    expect(response.status).toBe(200);
    expect(mocks.autoApproveCloseGrades).toHaveBeenCalledWith(councilId, classId, { maxMissingPoints: 2 }, "actor-id");
    expect(mocks.requireCouncilStaff.mock.invocationCallOrder[0]).toBeLessThan(mocks.autoApproveCloseGrades.mock.invocationCallOrder[0]);
  });

  it("rejeita identificador de turma inválido sem chamar o serviço", async () => {
    const request = new NextRequest(`http://localhost/api/class-councils/${councilId}/classes/invalido/auto-approve`, {
      method: "POST",
      body: "{}",
    });
    const response = await POST(request, { params: Promise.resolve({ councilId, classId: "invalido" }) });

    expect(response.status).toBe(400);
    expect(mocks.autoApproveCloseGrades).not.toHaveBeenCalled();
  });
});
