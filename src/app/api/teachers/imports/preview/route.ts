import { NextRequest, NextResponse } from "next/server";
import { requireCouncilStaff } from "@/lib/class-council/auth";
import { councilApiError } from "@/lib/class-council/api";
import { CouncilDomainError } from "@/lib/class-council/validation";
import { createTeacherImportPreview, parseSchoolYear } from "@/services/server/teacherAssignmentService";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireCouncilStaff(req);
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new CouncilDomainError("Selecione um arquivo.");
    const source = form.get("source") === "template" ? "template" : "sigeduc";
    const schoolYear = parseSchoolYear(form.get("year"));
    return NextResponse.json(await createTeacherImportPreview({ schoolYear, source, file, actorId: user.id }), { status: 201 });
  } catch (error) {
    return councilApiError(error);
  }
}
