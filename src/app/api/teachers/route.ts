import { NextRequest, NextResponse } from "next/server";
import { requireCouncilStaff } from "@/lib/class-council/auth";
import { councilApiError } from "@/lib/class-council/api";
import { getTeacherRegistry, parseSchoolYear } from "@/services/server/teacherAssignmentService";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    await requireCouncilStaff(req);
    const schoolYear = parseSchoolYear(req.nextUrl.searchParams.get("year") ?? new Date().getFullYear());
    return NextResponse.json(await getTeacherRegistry(schoolYear));
  } catch (error) {
    return councilApiError(error);
  }
}
