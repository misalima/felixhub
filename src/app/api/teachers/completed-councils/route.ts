import { NextRequest, NextResponse } from "next/server";
import { requireCouncilStaff } from "@/lib/class-council/auth";
import { councilApiError } from "@/lib/class-council/api";
import { CouncilDomainError, parseUuid } from "@/lib/class-council/validation";
import { applyToCompletedCouncils, parseSchoolYear } from "@/services/server/teacherAssignmentService";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireCouncilStaff(req);
    const body = await req.json();
    if (!Array.isArray(body.councilIds) || body.councilIds.length === 0) {
      throw new CouncilDomainError("Selecione ao menos um conselho concluído.");
    }
    const councilIds = body.councilIds.map((id: unknown) => parseUuid(String(id), "Conselho"));
    const overwriteManualSubjectIds = Array.isArray(body.overwriteManualSubjectIds)
      ? body.overwriteManualSubjectIds.map((id: unknown) => parseUuid(String(id), "Disciplina"))
      : [];
    return NextResponse.json(await applyToCompletedCouncils({
      schoolYear: parseSchoolYear(body.schoolYear),
      councilIds,
      overwriteManualSubjectIds,
      expectedVersion: Number.isInteger(body.expectedVersion) ? Number(body.expectedVersion) : null,
      actorId: user.id,
    }));
  } catch (error) {
    return councilApiError(error);
  }
}
