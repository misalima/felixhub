import { NextRequest, NextResponse } from "next/server";
import { requireCouncilStaff } from "@/lib/class-council/auth";
import { councilApiError } from "@/lib/class-council/api";
import { parseUuid } from "@/lib/class-council/validation";
import { discardTeacherImport, getTeacherImportPreview } from "@/services/server/teacherAssignmentService";

export async function GET(req: NextRequest, { params }: { params: Promise<{ importId: string }> }) {
  try {
    await requireCouncilStaff(req);
    const { importId } = await params;
    return NextResponse.json(await getTeacherImportPreview(parseUuid(importId, "Prévia")));
  } catch (error) {
    return councilApiError(error);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ importId: string }> }) {
  try {
    await requireCouncilStaff(req);
    const { importId } = await params;
    return NextResponse.json(await discardTeacherImport(parseUuid(importId, "Prévia")));
  } catch (error) {
    return councilApiError(error);
  }
}
