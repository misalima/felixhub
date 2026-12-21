import { NextRequest, NextResponse } from "next/server";
import { requireCouncilStaff } from "@/lib/class-council/auth";
import { councilApiError } from "@/lib/class-council/api";
import { listTeacherDisplayNames } from "@/services/server/teacherAssignmentService";

export async function GET(req: NextRequest) {
  try {
    await requireCouncilStaff(req);
    return NextResponse.json({ names: await listTeacherDisplayNames() });
  } catch (error) {
    return councilApiError(error);
  }
}
