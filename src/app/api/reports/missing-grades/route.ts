import { NextRequest, NextResponse } from "next/server";
import { requireCouncilStaff } from "@/lib/class-council/auth";
import { councilApiError } from "@/lib/class-council/api";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import type { MissingGradesReportData } from "@/types/dashboard";

export async function GET(req: NextRequest) {
  try {
    await requireCouncilStaff(req);
    const year = Number(req.nextUrl.searchParams.get("year"));
    const term = Number(req.nextUrl.searchParams.get("term"));
    if (!Number.isInteger(year) || year <= 0 || year > 2_147_483_647 || ![1, 2, 3, 4].includes(term)) {
      return NextResponse.json({ error: "Selecione um ano e bimestre válidos." }, { status: 400 });
    }

    const { data, error } = await supabaseAdmin.rpc("read_missing_grades_report", { p_year: year, p_term: term });
    if (error?.code === "PGRST202") {
      // Older database deployments can still serve the report from the overview.
      const { getPedagogicalDashboardOverview } = await import("@/services/server/dashboardService");
      const { selected, source, metrics, quality } = await getPedagogicalDashboardOverview({ year, term });
      return NextResponse.json({
        selected,
        source: source && { version: source.version, generatedAt: source.generatedAt },
        totalMissingGrades: metrics.missingGrades,
        details: quality.missingGradeDetails,
      } satisfies MissingGradesReportData);
    }
    if (error) throw new Error(error.message);

    const report = data as unknown as MissingGradesReportData;
    report.details.sort((a, b) => a.className.localeCompare(b.className, "pt-BR")
      || b.missingGrades - a.missingGrades || a.subjectName.localeCompare(b.subjectName, "pt-BR"));
    return NextResponse.json(report);
  } catch (error) {
    return councilApiError(error);
  }
}
