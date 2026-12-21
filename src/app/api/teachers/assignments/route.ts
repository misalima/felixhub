import { NextRequest, NextResponse } from "next/server";
import { requireCouncilStaff } from "@/lib/class-council/auth";
import { councilApiError } from "@/lib/class-council/api";
import { CouncilDomainError } from "@/lib/class-council/validation";
import { parseSchoolYear, updateManualAssignment } from "@/services/server/teacherAssignmentService";

export async function PUT(req: NextRequest) {
  try {
    const { user } = await requireCouncilStaff(req);
    const body = await req.json();
    if (typeof body.classCode !== "string" || !body.classCode.trim()) throw new CouncilDomainError("Informe a turma.");
    if (typeof body.subjectNormalizedName !== "string" || !body.subjectNormalizedName.trim()) throw new CouncilDomainError("Informe a disciplina.");
    return NextResponse.json(await updateManualAssignment({
      schoolYear: parseSchoolYear(body.schoolYear),
      classCode: body.classCode,
      subjectNormalizedName: body.subjectNormalizedName,
      subjectDisplayName: typeof body.subjectDisplayName === "string" ? body.subjectDisplayName : body.subjectNormalizedName,
      teacherName: body.teacherName,
      remove: body.remove === true,
      expectedVersion: Number.isInteger(body.expectedVersion) ? Number(body.expectedVersion) : null,
      overwriteManual: body.overwriteManual === true,
      actorId: user.id,
    }));
  } catch (error) {
    return councilApiError(error);
  }
}
