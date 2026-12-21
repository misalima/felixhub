import { NextRequest, NextResponse } from "next/server";
import { requireCouncilStaff } from "@/lib/class-council/auth";
import { councilApiError } from "@/lib/class-council/api";
import { generateTeacherTemplate, parseSchoolYear } from "@/services/server/teacherAssignmentService";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    await requireCouncilStaff(req);
    const schoolYear = parseSchoolYear(req.nextUrl.searchParams.get("year") ?? new Date().getFullYear());
    const buffer = await generateTeacherTemplate(schoolYear);
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="modelo-lotacao-professores-${schoolYear}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return councilApiError(error);
  }
}
