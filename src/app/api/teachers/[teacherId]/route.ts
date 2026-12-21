import { NextRequest, NextResponse } from "next/server";
import { requireCouncilStaff } from "@/lib/class-council/auth";
import { councilApiError } from "@/lib/class-council/api";
import { parseUuid } from "@/lib/class-council/validation";
import { parseSchoolYear, updateTeacherDisplayName } from "@/services/server/teacherAssignmentService";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ teacherId: string }> }) {
  try {
    const { user } = await requireCouncilStaff(req);
    const { teacherId } = await params;
    const body = await req.json();
    const expectedVersion = Number.isInteger(body.expectedVersion) ? Number(body.expectedVersion) : null;
    return NextResponse.json(await updateTeacherDisplayName(
      parseUuid(teacherId, "Professor"),
      body.displayName,
      parseSchoolYear(body.schoolYear),
      expectedVersion,
      user.id,
    ));
  } catch (error) {
    return councilApiError(error);
  }
}
