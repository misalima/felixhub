import { NextRequest, NextResponse } from "next/server";
import { requireCouncilStaff } from "@/lib/class-council/auth";
import { councilApiError } from "@/lib/class-council/api";
import { parseUuid } from "@/lib/class-council/validation";
import { confirmTeacherImport } from "@/services/server/teacherAssignmentService";
import type { ImportChoices } from "@/lib/teachers/preview";

export const runtime = "nodejs";

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function stringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ importId: string }> }) {
  try {
    const { user } = await requireCouncilStaff(req);
    const { importId } = await params;
    const body = await req.json().catch(() => ({}));
    const choices: ImportChoices = {
      displayNames: stringRecord(body.displayNames),
      overwriteCentralManual: stringArray(body.overwriteCentralManual),
      overwriteCouncilManual: stringArray(body.overwriteCouncilManual),
      removals: stringArray(body.removals),
      duplicateChoices: stringRecord(body.duplicateChoices),
      includeUnknownClasses: stringArray(body.includeUnknownClasses),
    };
    return NextResponse.json(await confirmTeacherImport(parseUuid(importId, "Prévia"), choices, user.id));
  } catch (error) {
    return councilApiError(error);
  }
}
