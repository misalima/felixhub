import { NextRequest, NextResponse } from "next/server";
import { requireCouncilStaff } from "@/lib/class-council/auth";
import { councilApiError } from "@/lib/class-council/api";
import { parseUuid } from "@/lib/class-council/validation";
import { archiveCouncil, getCouncilOverview, getCouncilPage, listCouncilClassOptions, updateCouncilSettings } from "@/services/server/classCouncilService";

export async function GET(req: NextRequest, { params }: { params: Promise<{ councilId: string }> }) {
  try {
    await requireCouncilStaff(req);
    const { councilId } = await params;
    const id = parseUuid(councilId, "Conselho");
    const view = req.nextUrl.searchParams.get("view");
    if (view === "class-options") {
      return NextResponse.json({ classes: await listCouncilClassOptions(id) });
    }
    if (view === "page") return NextResponse.json(await getCouncilPage(id));
    return NextResponse.json(await getCouncilOverview(id));
  } catch (error) {
    return councilApiError(error);
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ councilId: string }> }) {
  try {
    const { user } = await requireCouncilStaff(req);
    const { councilId } = await params;
    return NextResponse.json(await updateCouncilSettings(parseUuid(councilId, "Conselho"), await req.json(), user.id));
  } catch (error) {
    return councilApiError(error);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ councilId: string }> }) {
  try {
    const { user } = await requireCouncilStaff(req);
    const { councilId } = await params;
    return NextResponse.json(await archiveCouncil(parseUuid(councilId, "Conselho"), user.id));
  } catch (error) {
    return councilApiError(error);
  }
}
