import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  interventions: vi.fn(),
  occurrences: vi.fn(),
  occurrenceSummaries: vi.fn(),
}));
vi.mock("@/lib/supabaseAdmin", () => ({ supabaseAdmin: { from: mocks.from } }));
vi.mock("./interventionService", () => ({ listInterventions: mocks.interventions }));
vi.mock("./studentOccurrenceService", () => ({
  listStudentOccurrencesForStudents: mocks.occurrences,
  listStudentOccurrenceSummaries: mocks.occurrenceSummaries,
}));

import { getStudentProfiles } from "./studentProfileService";

const student = { id: "student", canonical_name: "Estudante", enrollment_number: "0001", current_situation: "regular" };
const enrollment = {
  id: "enrollment", student_id: student.id, attendance_situation: "regular",
  councilClass: {
    id: "class", display_name: "3ª A", grade_level: 3,
    council: { id: "council", school_year: 2026, term: 4, meeting_date: "2026-12-10", current_import_id: "active-import" },
  },
};
const result = { enrollment_id: enrollment.id, import_id: "active-import", term: 1, grade: 7, grade_marker: null, absences: 0 };
const rows: Record<string, unknown[]> = {
  students: [student],
  class_council_enrollments: [enrollment],
  class_council_student_snapshots: [{ enrollment_id: enrollment.id, import_id: "active-import", attendance_rate: 91 }],
  class_council_behaviors: [{ id: "behavior", enrollment_id: enrollment.id, category: "other", description: "Registro" }],
  class_council_interventions: [{ target_student_id: student.id, status: "pending" }, { target_student_id: student.id, status: "completed" }],
  class_council_results: Array.from({ length: 1_003 }, (_, i) => ({ ...result, subject_id: `subject-${i}` })),
};
const calls: Array<{ table: string; range?: [number, number]; select?: string }> = [];

describe("prontuários em lote", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    calls.length = 0;
    mocks.from.mockImplementation((table: string) => {
      const call: (typeof calls)[number] = { table };
      const query = {
        select: (select: string) => { call.select = select; return query; },
        eq: () => query,
        in: () => query,
        is: () => query,
        not: () => query,
        order: () => query,
        range: (from: number, to: number) => { call.range = [from, to]; return query; },
        then: (resolve: (response: unknown) => void) => {
          calls.push(call);
          const data = rows[table] ?? [];
          resolve({ data: call.range ? data.slice(call.range[0], call.range[1] + 1) : data, error: null });
        },
      };
      return query;
    });
    mocks.interventions.mockResolvedValue({ items: [] });
    mocks.occurrences.mockResolvedValue(new Map());
    mocks.occurrenceSummaries.mockResolvedValue(new Map([[student.id, { count: 3 }]]));
  });

  it("consulta só os totais das seções omitidas e preserva o cabeçalho", async () => {
    const [profile] = await getStudentProfiles([student.id], { history: false, interventions: false, occurrences: false });

    expect(profile).toMatchObject({
      latest: { class: { name: "3ª A" }, snapshot: { attendanceRate: 91 } },
      summary: { councils: 1, behaviorRecords: 1, interventions: 2, openInterventions: 1, occurrences: 3 },
      history: [], interventions: [], occurrences: [],
    });
    expect(mocks.interventions).not.toHaveBeenCalled();
    expect(mocks.occurrences).not.toHaveBeenCalled();
    expect(calls.find(({ table }) => table === "class_council_behaviors")?.select).toBe("enrollment_id");
    expect(calls.map(({ table }) => table)).not.toContain("class_council_results");
  });

  it("continua lendo notas depois do limite de mil linhas", async () => {
    const [profile] = await getStudentProfiles([student.id], { history: true, interventions: false, occurrences: true });

    expect(profile.history[0].results).toHaveLength(1_003);
    expect(profile.history[0].results.some((item) => item.subjectId === "subject-1002")).toBe(true);
    expect(calls.filter(({ table }) => table === "class_council_results").map(({ range }) => range)).toEqual([[0, 999], [1000, 1999]]);
    expect(mocks.occurrences).toHaveBeenCalledExactlyOnceWith([student.id]);
  });
});
