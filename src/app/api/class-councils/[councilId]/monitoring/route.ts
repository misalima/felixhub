import { NextRequest, NextResponse } from "next/server";
import { requireCouncilStaff } from "@/lib/class-council/auth";
import { councilApiError } from "@/lib/class-council/api";
import { parseUuid } from "@/lib/class-council/validation";
import { getClosingMonitoring } from "@/services/server/closingMonitoringService";

export const runtime = "nodejs";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ councilId: string }> },
) {
  try {
    await requireCouncilStaff(req);
    const { councilId } = await params;
    const data = await getClosingMonitoring(parseUuid(councilId, "Conselho"));
    return NextResponse.json(data);
  } catch (error) {
    return councilApiError(error);
  }
}
