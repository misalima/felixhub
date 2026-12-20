import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), from: vi.fn(), rpc: vi.fn(), update: vi.fn() }));
vi.mock("@/lib/class-council/auth", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/class-council/auth")>(),
  requireCouncilStaff: mocks.authorize,
}));
vi.mock("@/lib/supabaseAdmin", () => ({ supabaseAdmin: { from: mocks.from, rpc: mocks.rpc } }));

import { PATCH } from "./route";

const councilId = "00000000-0000-4000-8000-000000000001";
const classId = "00000000-0000-4000-8000-000000000002";
const enrollmentId = "00000000-0000-4000-8000-000000000003";
const actorId = "00000000-0000-4000-8000-000000000004";
const studentId = "00000000-0000-4000-8000-000000000005";

function request(body: Record<string, unknown>) {
  const url = `http://localhost/api/class-councils/${councilId}/classes/${classId}/students/${enrollmentId}`;
  return PATCH(new NextRequest(url, { method: "PATCH", body: JSON.stringify(body) }), {
    params: Promise.resolve({ councilId, classId, enrollmentId }),
  });
}

describe("PATCH do registro pedagógico", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.authorize.mockResolvedValue({ user: { id: actorId } });
    mocks.rpc.mockResolvedValue({ error: null });
    mocks.from.mockImplementation((table: string) => {
      if (!["class_council_classes", "class_council_enrollments", "class_councils"].includes(table)) {
        throw new Error(`Consulta inesperada: ${table}`);
      }
      const query = {
        select: () => query,
        eq: () => query,
        is: () => query,
        in: () => query,
        update: (payload: unknown) => { mocks.update(table, payload); return query; },
        maybeSingle: async () => ({
          data: table === "class_council_enrollments"
            ? { id: enrollmentId, student_id: studentId }
            : { id: classId, status: "in_progress", council_id: councilId, grade_level: 3 },
          error: null,
        }),
        then: (resolve: (value: { error: null }) => void) => resolve({ error: null }),
      };
      return query;
    });
  });

  it("salva o texto sem repassar frequência, ajustes de nota ou comportamentos ao banco", async () => {
    const response = await request({ nextYearNotes: "Acompanhar no próximo ano" });

    expect(response.status).toBe(200);
    expect(response.headers.get("Server-Timing")).toMatch(/^auth;dur=\d+\.\d, update;dur=\d+\.\d, total;dur=\d+\.\d$/);
    expect(await response.json()).toEqual({ saved: true });
    expect(mocks.update).toHaveBeenCalledWith("class_council_enrollments", { next_year_notes: "Acompanhar no próximo ano", discussed: true, updated_by: actorId });
    expect(mocks.from).toHaveBeenCalledTimes(5);
    expect(mocks.from).not.toHaveBeenCalledWith("class_council_grade_adjustments");
    expect(mocks.from).not.toHaveBeenCalledWith("class_council_behaviors");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("mantém a sincronização global quando a frequência é realmente alterada", async () => {
    const response = await request({ attendanceSituation: "transferred" });

    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("set_student_current_situation", {
      p_student_id: studentId,
      p_situation: "transferred",
      p_actor_id: actorId,
    });
  });

  it("mantém a validação de progressão parcial na 3ª série", async () => {
    const response = await request({ finalResultOverride: "partial_progression" });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "A 3ª série não possui Progressão Parcial." });
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
