import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), occurrences: vi.fn() }));
vi.mock("@/lib/supabaseAdmin", () => ({ supabaseAdmin: { from: mocks.from, rpc: mocks.rpc } }));
vi.mock("@/services/server/studentOccurrenceService", () => ({ listStudentOccurrenceSummaries: mocks.occurrences }));

import { getPedagogicalDashboardOverview, getPedagogicalDashboardStudents } from "./dashboardService";

const councilId = "council";
const term = 4;
const classes = [{ id: "class", official_code: "3A", display_name: "3ª A", grade_level: 3, shift: "morning" }];
const subjects = [
  { id: "math", normalized_name: "matematica", display_name: "Matemática" },
  { id: "art", normalized_name: "arte", display_name: "Arte" },
];
const enrollment = {
  id: "enrollment-ana", council_class_id: "class", student_id: "ana", name: "Ána",
  enrollment_number: "001", current_situation: "regular", attendance_rate: 90, enrollment_status: "Matriculado",
  discussed: false, activities_status: "not_informed", has_observation: false, has_positive_notes: false,
  final_result_override: null,
};
const fixture = {
  council: { id: councilId, term, criteria: { risk_model_version: 2 }, consider_formative_itineraries: false, flow_target_rate: 90 },
  importRecord: { id: "import", version: 2, source_generated_at: null, confirmed_at: null, warning_count: 0 },
  classes,
  subjects,
  enrollments: [
    enrollment,
    { ...enrollment, id: "enrollment-joao", student_id: "joao", name: "João", enrollment_number: "002", current_situation: "dropout" },
  ],
  results: [
    ...[1, 2, 3, 4].map((term) => ["enrollment-ana", "math", term, 5, null, false]),
    ...[1, 2, 3, 4].map((term) => ["enrollment-ana", "art", term, null, "s/n", false]),
    ["enrollment-joao", "math", 1, null, "*", true],
  ],
  gradeAdjustments: [{ enrollment_id: "enrollment-ana", subject_id: "math", adjustment_type: "approve" }],
  behaviorCounts: [{ enrollment_id: "enrollment-ana", count: 2 }],
  interventionTotal: 1,
  interventionsByClass: [{ id: "class", count: 1 }],
  interventionsByEnrollment: [{ id: "enrollment-ana", count: 1 }],
};

function periods(rows: Array<{ id: string; school_year: number; term: number }>) {
  const builder = {
    select: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    then: (resolved: (result: unknown) => void) => resolved({ data: rows, error: null }),
  };
  mocks.from.mockReturnValue(builder);
}

describe("dashboard pedagógico", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    periods([{ id: councilId, school_year: 2026, term }]);
    mocks.rpc.mockResolvedValue({ data: fixture, error: null });
    mocks.occurrences.mockResolvedValue(new Map());
  });

  it("monta o resumo com uma leitura da importação e mantém as regras de avaliação", async () => {
    const overview = await getPedagogicalDashboardOverview({ year: 2026 });

    expect(mocks.from).toHaveBeenCalledExactlyOnceWith("class_councils");
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("read_dashboard_inputs", {
      p_council_id: councilId, p_students_only: false, p_search: "",
    });
    expect(overview).not.toHaveProperty("students");
    expect(overview.metrics).toMatchObject({ students: 2, dropout: 1, missingGrades: 1, pendingInterventions: 1 });
    expect(overview.classes[0]).toMatchObject({ students: 2, behaviorRecords: 2, pendingInterventions: 1 });
    expect(overview.quality.bySubject).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "matematica", missingGrades: 1, missingAbsences: 1 }),
      expect.objectContaining({ id: "arte", specialResults: 4, missingGrades: 0 }),
    ]));
    expect(overview.flow.finalSummary).toMatchObject({ approved: 1, dropout: 1, totalAdjustments: 1 });
  });

  it("envia a busca normalizada e só enriquece estudantes da página", async () => {
    const result = await getPedagogicalDashboardStudents({ term }, { search: "  ÁN  ", metric: "pendingInterventions", limit: 1 });

    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("read_dashboard_inputs", {
      p_council_id: councilId, p_students_only: true, p_search: "an",
    });
    expect(mocks.occurrences).toHaveBeenCalledExactlyOnceWith(["ana"]);
    expect(result).toMatchObject({ items: [{ studentId: "ana", projectedFlowStatus: "projected_approved" }], total: 1, nextCursor: null });
  });

  it("preserva a busca Unicode sem depender da comparação do banco", async () => {
    const result = await getPedagogicalDashboardStudents({}, { search: "不存在" });
    expect(mocks.rpc).toHaveBeenCalledWith("read_dashboard_inputs", expect.objectContaining({ p_search: "" }));
    expect(result).toEqual({ items: [], total: 0, nextCursor: null });
  });

  it("não consulta resultados se não houver período selecionado", async () => {
    const overview = await getPedagogicalDashboardOverview({ year: 2000 });
    expect(overview.selected).toBeNull();
    expect(overview.metrics.students).toBe(0);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
