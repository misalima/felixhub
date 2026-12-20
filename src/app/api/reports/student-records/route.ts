import { NextRequest, NextResponse } from "next/server";
import { councilApiError } from "@/lib/class-council/api";
import { requireStaff } from "@/lib/auth/requireStaff";
import { CouncilDomainError, parseUuid } from "@/lib/class-council/validation";
import { getCurrentClassStudentIds, getStudentProfiles } from "@/services/server/studentProfileService";

export async function GET(req: NextRequest) {
  try {
    await requireStaff(req);
    const params = req.nextUrl.searchParams;
    const classId = params.get("class");
    const studentParam = params.get("students");
    if (!classId && !studentParam) throw new CouncilDomainError("Selecione ao menos um estudante ou uma turma.");
    const studentIds = classId
      ? await getCurrentClassStudentIds(parseUuid(classId, "Turma"))
      : [...new Set((studentParam ?? "").split(",").filter(Boolean).map((studentId) => parseUuid(studentId, "Estudante")))];
    if (!studentIds.length) throw new CouncilDomainError("Nenhum estudante ativo foi encontrado para este relatório.", 404, "not_found");
    if (params.has("history") || params.has("interventions") || params.has("occurrences")) {
      return NextResponse.json({ profiles: await getStudentProfiles(studentIds, {
        history: params.get("history") !== "0",
        interventions: params.get("interventions") !== "0",
        occurrences: params.get("occurrences") !== "0",
      }) });
    }
    return NextResponse.json({ profiles: await getStudentProfiles(studentIds) });
  } catch (error) {
    return councilApiError(error);
  }
}
