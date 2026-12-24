import { NextRequest, NextResponse } from "next/server";
import { requireCouncilStaff } from "@/lib/class-council/auth";
import { councilApiError } from "@/lib/class-council/api";
import { CouncilDomainError, parseUuid } from "@/lib/class-council/validation";
import { uploadSagealGradeMaps } from "@/services/server/closingMonitoringService";

export const runtime = "nodejs";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ councilId: string }> },
) {
  try {
    const { user } = await requireCouncilStaff(req);
    const { councilId } = await params;
    const form = await req.formData();
    const rawEntries = [...form.getAll("files"), ...form.getAll("file")];
    const files = rawEntries.filter((entry): entry is File => entry instanceof File);
    if (!files.length) {
      throw new CouncilDomainError("Selecione um ou mais arquivos do Mapa Geral de Notas (.xls).");
    }
    const result = await uploadSagealGradeMaps(parseUuid(councilId, "Conselho"), files, user.id);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return councilApiError(error);
  }
}
