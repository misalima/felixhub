import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ requireCouncilStaff: vi.fn(), rpc: vi.fn(), overview: vi.fn() }));
vi.mock("@/lib/class-council/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/class-council/auth")>()),
  requireCouncilStaff: mocks.requireCouncilStaff,
}));
vi.mock("@/lib/supabaseAdmin", () => ({ supabaseAdmin: { rpc: mocks.rpc } }));
vi.mock("@/services/server/dashboardService", () => ({ getPedagogicalDashboardOverview: mocks.overview }));

import { CouncilAuthError } from "@/lib/class-council/auth";
import { GET } from "./route";

const selected = { councilId: "council", year: 2026, term: 4 };
const source = { version: 3, generatedAt: null };
const details = [
  { classId: "b", className: "1ª B", classCode: "1B", subjectId: "math", subjectName: "Matemática", missingGrades: 1, byTerm: [{ term: 2, missingGrades: 1 }] },
  { classId: "a", className: "1ª A", classCode: "1A", subjectId: "hist", subjectName: "História", missingGrades: 2, byTerm: [{ term: 1, missingGrades: 1 }, { term: 4, missingGrades: 1 }] },
];

function request(params = "year=2026&term=4") {
  return new NextRequest(`http://localhost/api/reports/missing-grades?${params}`);
}

describe("GET /api/reports/missing-grades", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireCouncilStaff.mockResolvedValue({ user: { id: "staff" } });
  });

  it("consulta só os agrupamentos de notas pendentes e preserva a ordem do relatório", async () => {
    mocks.rpc.mockResolvedValue({ data: { selected, source, totalMissingGrades: 3, details: [...details] }, error: null });
    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("read_missing_grades_report", { p_year: 2026, p_term: 4 });
    expect(await response.json()).toEqual({ selected, source, totalMissingGrades: 3, details: [details[1], details[0]] });
    expect(mocks.overview).not.toHaveBeenCalled();
  });

  it("mantém o relatório disponível enquanto o banco ainda não tem a migração", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
    mocks.overview.mockResolvedValue({ selected, source: { ...source, policyVersion: 1 }, metrics: { missingGrades: 3 }, quality: { missingGradeDetails: details } });

    const response = await GET(request());

    expect(mocks.overview).toHaveBeenCalledExactlyOnceWith({ year: 2026, term: 4 });
    expect(await response.json()).toEqual({ selected, source, totalMissingGrades: 3, details });
  });

  it("não consulta dados com parâmetros inválidos ou sem autorização", async () => {
    expect((await GET(request("year=2026&term=5"))).status).toBe(400);
    mocks.requireCouncilStaff.mockRejectedValue(new CouncilAuthError("Sessão necessária.", 401));
    expect((await GET(request())).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
