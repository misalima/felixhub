import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), cache: new Map<string, Promise<unknown>>() }));
vi.mock("@/lib/supabaseAdmin", () => ({ supabaseAdmin: { from: mocks.from, rpc: mocks.rpc } }));
vi.mock("./studentOccurrenceService", () => ({ listStudentOccurrenceSummaries: async () => new Map() }));
vi.mock("next/cache", () => ({
  unstable_cache: (read: (...args: string[]) => Promise<unknown>) => (...args: string[]) => {
    const key = JSON.stringify(args);
    if (!mocks.cache.has(key)) mocks.cache.set(key, read(...args));
    return mocks.cache.get(key);
  },
}));

import { getClassWorkspace, getCouncilPage } from "./classCouncilService";

const council = { id: "council", term: 4, current_import_id: "import", status: "in_progress", consider_formative_itineraries: false, flow_target_rate: 90 };
const classes = ["a", "b"].map((id) => ({ id, council_id: council.id, official_code: id, display_name: `Turma ${id}`, grade_level: 3, status: "in_progress" }));
const enrollments = classes.map(({ id }) => ({
  id: `enrollment-${id}`, council_class_id: id, student_id: `student-${id}`,
  students: { canonical_name: `Estudante ${id}`, enrollment_number: id, current_situation: "regular" },
  imported_name: `Estudante ${id}`, attendance_rate: 95, report_position: 0, enrollment_status: "Matriculado",
}));
const subjects = classes.map(({ id }) => ({ id: `subject-${id}`, council_class_id: id, display_name: "Matemática", teacher_name: null }));
const results = enrollments.flatMap((e) => [1, 2, 3, 4].map((term) => ({
  enrollment_id: e.id, subject_id: `subject-${e.council_class_id}`, term, grade: 8, grade_marker: null, absences: 0,
})));
const snapshots = enrollments.map((e) => ({ ...e, enrollment_id: e.id }));
let revision: string;
let override: "failed_grade" | null;
const gradeReads: Array<string[] | undefined> = [];

describe("leitura acadêmica do Conselho", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.cache.clear();
    gradeReads.length = 0;
    revision = "1";
    override = null;
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "read_dashboard_overview_context") return { data: { periods: [{ councilId: council.id, importId: council.current_import_id }], revision }, error: null };
      if (name !== "read_council_academic_inputs") throw new Error(`Unexpected RPC: ${name}`);
      return { data: {
        council, classes, subjects, adjustments: [],
        enrollments: enrollments.map((row) => ({ ...row, final_result_override: row.council_class_id === "b" ? override : null })),
        results: results.map((r) => [r.enrollment_id, r.subject_id, r.term, r.grade, r.grade_marker]),
      }, error: null };
    });
    mocks.from.mockImplementation((table: string) => {
      const filters = new Map<string, string | string[]>();
      let head = false;
      let single = false;
      const query = {
        select: (_fields: string, options?: { head: boolean }) => { head = options?.head ?? false; return query; },
        eq: (field: string, value: string) => { filters.set(field, value); return query; },
        in: (field: string, values: string[]) => { filters.set(field, values); return query; },
        is: () => query,
        lte: () => query,
        order: () => query,
        limit: () => query,
        range: () => query,
        maybeSingle: () => { single = true; return query; },
        then: (resolve: (response: unknown) => void) => {
          const byClass = (row: { council_class_id: string }) => row.council_class_id === (filters.get("council_class_id") ?? row.council_class_id);
          const ids = filters.get("enrollment_id") as string[] | undefined;
          if (table === "class_council_results") gradeReads.push(ids);
          const tables: Record<string, unknown[]> = {
            class_councils: [council],
            class_council_classes: classes.filter(({ id }) => !filters.has("id") || id === filters.get("id")),
            class_council_enrollments: enrollments.filter(byClass),
            class_council_student_snapshots: snapshots.filter(({ enrollment_id }) => ids?.includes(enrollment_id)),
            class_council_subjects: subjects.filter(byClass),
            class_council_results: results.filter(({ enrollment_id }) => ids?.includes(enrollment_id)),
          };
          const rows = tables[table] ?? [];
          resolve({ data: head ? null : single ? rows[0] ?? null : rows, error: null, count: rows.length });
        },
      };
      return query;
    });
  });

  it("monta a página com a leitura consolidada, sem paginar as notas separadamente", async () => {
    const page = await getCouncilPage(council.id);

    expect(page.metrics.students).toBe(2);
    expect(page.finalSummary?.flowApproved).toBe(2);
    expect(page.classes.map(({ finalSummary }) => finalSummary?.flowApproved)).toEqual([1, 1]);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("read_council_academic_inputs", { p_council_id: council.id, p_import_id: council.current_import_id });
    expect(gradeReads).toEqual([]);
  });

  it("reusa os totais ao trocar de turma e recalcula após uma nova revisão", async () => {
    expect((await getClassWorkspace(council.id, "a")).schoolFlowBaseline).toEqual({ otherEligible: 1, otherFlowApproved: 1, otherNoResult: 0 });
    expect((await getClassWorkspace(council.id, "b")).schoolFlowBaseline?.otherFlowApproved).toBe(1);
    expect(mocks.rpc.mock.calls.filter(([name]) => name === "read_council_academic_inputs")).toHaveLength(1);
    expect(gradeReads).toEqual([["enrollment-a"], ["enrollment-a"], ["enrollment-b"], ["enrollment-b"]]);

    revision = "2";
    override = "failed_grade";
    expect((await getClassWorkspace(council.id, "a")).schoolFlowBaseline?.otherFlowApproved).toBe(0);
    expect(mocks.rpc.mock.calls.filter(([name]) => name === "read_council_academic_inputs")).toHaveLength(2);
  });
});
