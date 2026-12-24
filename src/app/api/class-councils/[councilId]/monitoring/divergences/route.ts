import { NextRequest, NextResponse } from "next/server";
import { requireCouncilStaff } from "@/lib/class-council/auth";
import { councilApiError } from "@/lib/class-council/api";
import { CouncilDomainError, parseUuid } from "@/lib/class-council/validation";
import { updateMonitoringDivergenceStatus } from "@/services/server/closingMonitoringService";

export const runtime = "nodejs";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ councilId: string }> },
) {
  try {
    const { user } = await requireCouncilStaff(req);
    const { councilId } = await params;
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      throw new CouncilDomainError("Corpo da requisição inválido.");
    }
    const updated = await updateMonitoringDivergenceStatus(
      parseUuid(councilId, "Conselho"),
      {
        classId: body.classId,
        divergenceKey: body.divergenceKey,
        enrollmentId: body.enrollmentId,
        subjectId: body.subjectId,
        status: body.status,
      },
      user.id,
    );
    return NextResponse.json(updated);
  } catch (error) {
    return councilApiError(error);
  }
}
