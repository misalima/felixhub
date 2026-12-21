import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { buildTeacherTemplate, parseTeacherTemplate, TEMPLATE_HEADERS } from "./template";
import { buildTeacherImportPreview, incomingFromTemplate, type RegistryState } from "./preview";

describe("planilha modelo de lotação", () => {
  it("gera o modelo preenchido com turmas, disciplinas e professores", async () => {
    const buffer = await buildTeacherTemplate([
      { schoolYear: 2026, classCode: "EMMAT1A", className: "1MA", subject: "ARTES", teacher: "Alfa" },
      { schoolYear: 2026, classCode: "EMMAT1A", className: "1MA", subject: "BIOLOGIA", teacher: "" },
    ], 2026);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Uint8Array.from(buffer).buffer);
    const sheet = workbook.getWorksheet("Lotação")!;
    expect(TEMPLATE_HEADERS.map((_, index) => sheet.getRow(1).getCell(index + 1).value)).toEqual([...TEMPLATE_HEADERS]);
    expect(sheet.getRow(2).getCell(5).value).toBe("Alfa");
    expect(workbook.getWorksheet("Instruções")).toBeDefined();

    const parsed = await parseTeacherTemplate(buffer, 2026);
    expect(parsed.issues).toEqual([]);
    expect(parsed.rows.map((row) => [row.classCode, row.subject, row.teacher, row.action])).toEqual([
      ["EMMAT1A", "ARTES", "Alfa", "assign"],
      ["EMMAT1A", "BIOLOGIA", "", "blank"],
    ]);
  });

  it("gera orientação quando não há turmas", async () => {
    const buffer = await buildTeacherTemplate([], 2027);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Uint8Array.from(buffer).buffer);
    const instructions = workbook.getWorksheet("Instruções")!;
    const text: string[] = [];
    instructions.eachRow((row) => text.push(String(row.getCell(1).value)));
    expect(text.join(" ")).toContain("ainda não tem turmas");
  });

  it("reconhece REMOVER e valida o ano", async () => {
    const buffer = await buildTeacherTemplate([
      { schoolYear: 2026, classCode: "EMMAT1A", className: "1MA", subject: "ARTES", teacher: "remover" },
      { schoolYear: 2025, classCode: "EMMAT1A", className: "1MA", subject: "BIOLOGIA", teacher: "Beta" },
    ], 2026);
    const parsed = await parseTeacherTemplate(buffer, 2026);
    expect(parsed.rows[0].action).toBe("remove");
    expect(parsed.issues.some((issue) => issue.code === "SCHOOL_YEAR_MISMATCH")).toBe(true);
  });

  it("mantém a lotação em linha em branco e propõe remoção com REMOVER", async () => {
    const state: RegistryState = {
      schoolYear: 2026,
      version: 1,
      teachers: [{ id: "t1", fullName: "PROFESSOR FICTICIO ALFA", normalizedName: "PROFESSOR FICTICIO ALFA", displayName: "Alfa" }],
      assignments: [
        { id: "a1", classCode: "EMMAT1A", subjectNormalizedName: "artes", subjectDisplayName: "ARTES", teacherId: "t1", source: "sigeduc", componentStatus: "ABERTA" },
        { id: "a2", classCode: "EMMAT1A", subjectNormalizedName: "biologia", subjectDisplayName: "BIOLOGIA", teacherId: "t1", source: "sigeduc", componentStatus: "ABERTA" },
      ],
      subjects: [],
    };
    const preview = buildTeacherImportPreview({
      state,
      source: "template",
      fileFormat: "xlsx",
      fileName: "modelo.xlsx",
      incoming: incomingFromTemplate([
        { rowNumber: 2, schoolYear: 2026, classCode: "EMMAT1A", className: "1MA", subject: "ARTES", teacher: "", action: "blank" },
        { rowNumber: 3, schoolYear: 2026, classCode: "EMMAT1A", className: "1MA", subject: "BIOLOGIA", teacher: "", action: "remove" },
      ]),
      issues: [],
      readingRows: [],
    });
    expect(preview.ignored.blank).toBe(1);
    expect(preview.removals.map((removal) => [removal.subject, removal.reason])).toEqual([["BIOLOGIA", "template_remove"]]);
    expect(preview.assignments).toEqual([]);
  });
});
