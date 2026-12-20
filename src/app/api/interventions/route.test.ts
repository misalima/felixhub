import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ requireStaff: vi.fn(), rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/auth/requireStaff", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/requireStaff")>()),
  requireStaff: mocks.requireStaff,
}));
vi.mock("@/lib/supabaseAdmin", () => ({ supabaseAdmin: { rpc: mocks.rpc, from: mocks.from } }));

import { listInterventions } from "@/services/server/interventionService";
import { GET } from "./route";

const id = "00000000-0000-4000-8000-000000000001";
const row = {
  id, source_type: "student_profile", target_type: "student", description: "Contato",
  created_at: "2026-01-01T10:00:00+00:00", target_school_year: 2026,
  origin_enrollment_id: null, origin_council: null, origin_class: null,
  student: { id, canonical_name: "Estudante", enrollment_number: "001" },
};

function request(params: string) {
  return new NextRequest(`http://localhost/api/interventions?${params}`);
}

describe("listagem de intervenções", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireStaff.mockResolvedValue({ user: { id } });
  });

  it("delega filtros e paginação ao banco, sem reler a tabela no Node", async () => {
    mocks.rpc.mockResolvedValue({ data: { rows: [row], total: 45, effectiveYear: 2026, meta: null }, error: null });
    const response = await GET(request("status=open&targetType=student&responsible=none&overdue=1&class=2026:1a&class=2026:1b&q=A%C3%A7%C3%A3o%20%25_&cursor=40&limit=1&metadata=0"));

    expect(response.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("list_intervention_page", expect.objectContaining({
      p_latest: true, p_status: "open", p_class_keys: ["2026:1a", "2026:1b"], p_target_type: "student",
      p_responsible: "none", p_overdue_only: true, p_search: "acao %_", p_cursor: 40, p_limit: 1,
      p_include_metadata: false,
    }));
    expect(await response.json()).toMatchObject({ items: [{ id }], total: 45, nextCursor: 41 });
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("preserva o catálogo e o relatório completo como modos distintos", async () => {
    const meta = { years: [2026, 2025], classes: [], responsibles: [], summary: { pending: 5 } };
    mocks.rpc.mockResolvedValueOnce({ data: { rows: [], total: 5, effectiveYear: 2026, meta }, error: null });
    mocks.rpc.mockResolvedValueOnce({ data: { rows: [row], total: 1, effectiveYear: 2026, meta }, error: null });

    const catalog = await GET(request("metadata=1"));
    expect(await catalog.json()).toMatchObject({ items: [], total: 5, nextCursor: null, meta: { ...meta, effectiveYear: 2026 } });
    expect(mocks.rpc).toHaveBeenNthCalledWith(1, "list_intervention_page", expect.objectContaining({
      p_metadata_only: true, p_include_metadata: true,
    }));
    const report = await GET(request("year=2026&all=1"));
    expect(await report.json()).toMatchObject({ items: [{ id }], total: 1, nextCursor: null });
    expect(mocks.rpc).toHaveBeenNthCalledWith(2, "list_intervention_page", expect.objectContaining({ p_year: 2026, p_all: true }));
  });

  it("consulta só os estudantes solicitados no prontuário", async () => {
    mocks.rpc.mockResolvedValue({ data: { rows: [row], total: 1, effectiveYear: null, meta: null }, error: null });
    const result = await listInterventions({ studentIds: [id], all: true, includeMetadata: false });

    expect(result.items[0]?.student?.id).toBe(id);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("list_intervention_page", expect.objectContaining({
      p_student_ids: [id], p_all: true, p_include_metadata: false,
    }));
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("não consulta dados se a autenticação falhar", async () => {
    mocks.requireStaff.mockRejectedValue(new Error("unauthorized"));
    await GET(request(""));
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
