import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  requireCouncilStaff: vi.fn(),
  getClosingMonitoring: vi.fn(),
  uploadSagealGradeMaps: vi.fn(),
  updateMonitoringDivergenceStatus: vi.fn(),
}));

vi.mock("@/lib/class-council/auth", () => ({
  requireCouncilStaff: mocks.requireCouncilStaff,
  CouncilAuthError: class CouncilAuthError extends Error {
    constructor(message: string, public readonly status: number) {
      super(message);
    }
  },
}));

vi.mock("@/services/server/closingMonitoringService", () => ({
  getClosingMonitoring: mocks.getClosingMonitoring,
  uploadSagealGradeMaps: mocks.uploadSagealGradeMaps,
  updateMonitoringDivergenceStatus: mocks.updateMonitoringDivergenceStatus,
}));

import { CouncilAuthError } from "@/lib/class-council/auth";
import { GET } from "./route";
import { POST } from "./upload/route";
import { PATCH } from "./divergences/route";

const councilId = "00000000-0000-4000-8000-000000000001";
const classId = "00000000-0000-4000-8000-000000000002";

describe("API de monitoramento do Conselho Final", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireCouncilStaff.mockResolvedValue({ user: { id: "actor-id" } });
  });

  it("GET retorna o panorama de monitoramento", async () => {
    const payload = { council: { id: councilId }, summary: { totalStudents: 611 } };
    mocks.getClosingMonitoring.mockResolvedValue(payload);

    const response = await GET(
      new NextRequest(`http://localhost/api/class-councils/${councilId}/monitoring`),
      { params: Promise.resolve({ councilId }) },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(payload);
    expect(mocks.getClosingMonitoring).toHaveBeenCalledExactlyOnceWith(councilId);
  });

  it("GET bloqueia acesso sem permissão ou com ID inválido", async () => {
    mocks.requireCouncilStaff.mockRejectedValueOnce(new CouncilAuthError("Acesso restrito.", 403));

    const forbidden = await GET(
      new NextRequest(`http://localhost/api/class-councils/${councilId}/monitoring`),
      { params: Promise.resolve({ councilId }) },
    );
    expect(forbidden.status).toBe(403);

    const badId = await GET(
      new NextRequest("http://localhost/api/class-councils/invalido/monitoring"),
      { params: Promise.resolve({ councilId: "invalido" }) },
    );
    expect(badId.status).toBe(400);
  });

  it("POST /upload encaminha múltiplos arquivos para o serviço", async () => {
    const batchResult = { uploadedCount: 2, failedCount: 0, resolvedDivergencesCount: 1, results: [] };
    mocks.uploadSagealGradeMaps.mockResolvedValue(batchResult);

    const form = new FormData();
    form.append("files", new File(["<table></table>"], "1ma.xls", { type: "text/html" }));
    form.append("files", new File(["<table></table>"], "1mb.xls", { type: "text/html" }));

    const response = await POST(
      new NextRequest(`http://localhost/api/class-councils/${councilId}/monitoring/upload`, {
        method: "POST",
        body: form,
      }),
      { params: Promise.resolve({ councilId }) },
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual(batchResult);
    expect(mocks.uploadSagealGradeMaps).toHaveBeenCalledTimes(1);
    const [, passedFiles, actorId] = mocks.uploadSagealGradeMaps.mock.calls[0];
    expect(passedFiles).toHaveLength(2);
    expect(actorId).toBe("actor-id");
  });

  it("PATCH /divergences atualiza o estado de uma divergência", async () => {
    const updated = {
      classId,
      divergenceKey: "enrollment:1:subject:2",
      status: "corrected",
      updatedAt: "2026-12-24T10:30:00Z",
      updatedByName: "Coordenação",
    };
    mocks.updateMonitoringDivergenceStatus.mockResolvedValue(updated);

    const response = await PATCH(
      new NextRequest(`http://localhost/api/class-councils/${councilId}/monitoring/divergences`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classId,
          divergenceKey: "enrollment:1:subject:2",
          status: "corrected",
        }),
      }),
      { params: Promise.resolve({ councilId }) },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(updated);
    expect(mocks.updateMonitoringDivergenceStatus).toHaveBeenCalledWith(
      councilId,
      {
        classId,
        divergenceKey: "enrollment:1:subject:2",
        enrollmentId: undefined,
        subjectId: undefined,
        status: "corrected",
      },
      "actor-id",
    );
  });
});
