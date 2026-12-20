import { NextRequest, NextResponse } from "next/server";
import { requireCouncilStaff } from "@/lib/class-council/auth";
import { councilApiError } from "@/lib/class-council/api";
import { parseUuid } from "@/lib/class-council/validation";
import { updateStudentRecord } from "@/services/server/classCouncilService";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ councilId: string; classId: string; enrollmentId: string }> }) {
  const startedAt = performance.now();
  try {
    const { user } = await requireCouncilStaff(req);
    const authenticatedAt = performance.now();
    const { councilId, classId, enrollmentId } = await params;
    const data = await updateStudentRecord(parseUuid(councilId, "Conselho"), parseUuid(classId, "Turma"), parseUuid(enrollmentId, "Matrícula no conselho"), await req.json(), user.id);
    const completedAt = performance.now();
    const response = NextResponse.json(data);
    response.headers.set("Server-Timing", `auth;dur=${(authenticatedAt - startedAt).toFixed(1)}, update;dur=${(completedAt - authenticatedAt).toFixed(1)}, total;dur=${(completedAt - startedAt).toFixed(1)}`);
    return response;
  } catch (error) {
    return councilApiError(error);
  }
}
