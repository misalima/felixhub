import { NextRequest, NextResponse } from "next/server";
import { requireCouncilStaff } from "@/lib/class-council/auth";
import { councilApiError } from "@/lib/class-council/api";
import { parseUuid } from "@/lib/class-council/validation";
import { autoApproveCloseGrades } from "@/services/server/classCouncilService";

export async function POST(req: NextRequest, { params }: { params: Promise<{ councilId: string; classId: string }> }) {
  try {
    const { user } = await requireCouncilStaff(req);
    const { councilId, classId } = await params;
    let body: { maxMissingPoints?: unknown } = {};
    try {
      const parsed = await req.json();
      if (parsed && typeof parsed === "object") body = parsed as { maxMissingPoints?: unknown };
    } catch {
      // Corpo vazio usa o limite padrão (2 pontos).
    }
    return NextResponse.json(
      await autoApproveCloseGrades(
        parseUuid(councilId, "Conselho"),
        parseUuid(classId, "Turma"),
        body,
        user.id,
      ),
    );
  } catch (error) {
    return councilApiError(error);
  }
}
