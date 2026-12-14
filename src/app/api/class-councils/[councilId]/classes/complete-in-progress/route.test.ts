import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ requireCouncilStaff: vi.fn(), completeInProgressClasses: vi.fn() }));
vi.mock("@/lib/class-council/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/class-council/auth")>()),
  requireCouncilStaff: mocks.requireCouncilStaff,
}));
vi.mock("@/services/server/classCouncilService", () => ({ completeInProgressClasses: mocks.completeInProgressClasses }));

import { POST } from "./route";

describe("POST /api/class-councils/:councilId/classes/complete-in-progress", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireCouncilStaff.mockResolvedValue({ user: { id: "actor-id" } });
    mocks.completeInProgressClasses.mockResolvedValue({
      completedCount: 3,
      classIds: [
        "00000000-0000-4000-8000-000000000010",
        "00000000-0000-4000-8000-000000000011",
        "00000000-0000-4000-8000-000000000012",
      ],
      skippedWithoutParticipants: [],
    });
  });

  it("autoriza antes de concluir as turmas em andamento e usa o usuário autenticado", async () => {
    const councilId = "00000000-0000-4000-8000-000000000001";
    const response = await POST(
      new NextRequest(`http://localhost/api/class-councils/${councilId}/classes/complete-in-progress`, { method: "POST" }),
      { params: Promise.resolve({ councilId }) },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      completedCount: 3,
      classIds: [
        "00000000-0000-4000-8000-000000000010",
        "00000000-0000-4000-8000-000000000011",
        "00000000-0000-4000-8000-000000000012",
      ],
      skippedWithoutParticipants: [],
    });
    expect(mocks.completeInProgressClasses).toHaveBeenCalledWith(councilId, "actor-id");
    expect(mocks.requireCouncilStaff.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.completeInProgressClasses.mock.invocationCallOrder[0],
    );
  });

  it("não chama o service quando o guard rejeita a sessão", async () => {
    mocks.requireCouncilStaff.mockRejectedValue(new Error("unauthorized"));
    const councilId = "00000000-0000-4000-8000-000000000001";
    await POST(
      new NextRequest(`http://localhost/api/class-councils/${councilId}/classes/complete-in-progress`, { method: "POST" }),
      { params: Promise.resolve({ councilId }) },
    );
    expect(mocks.completeInProgressClasses).not.toHaveBeenCalled();
  });
});
