import { calculateStudentAlerts } from "@/lib/class-council/calculateAlerts";
import { projectStudentFlow } from "@/lib/class-council/calculateFlow";
import { resolveCouncilCriteria } from "@/lib/class-council/constants";
import { evaluateClosingStudent } from "@/lib/class-council/closingCouncil";
import { evaluateFinalStudent } from "@/lib/class-council/finalCouncil";
import { collectSupabasePages } from "@/lib/class-council/pagination";
import { CouncilDomainError } from "@/lib/class-council/validation";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { listStudentOccurrencesForStudents, listStudentOccurrenceSummaries } from "@/services/server/studentOccurrenceService";
import { listInterventions } from "@/services/server/interventionService";
import type { ActivitiesStatus, AttendanceSituation, BehaviorCategory, FinalResultOverride } from "@/types/class-council";
import type { StudentCouncilHistoryItem, StudentProfileData, StudentRecordData, StudentRecordSections } from "@/types/student-profile";

const MAX_BATCH_STUDENTS = 60;
const ALL_SECTIONS: StudentRecordSections = { history: true, interventions: true, occurrences: true };

function assertNoError(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

function numberOrNull(value: number | null | undefined) {
  return value === null || value === undefined ? null : Number(value);
}

function batchesOf<T>(items: T[], size: number) {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));
}

async function collectBatchedPages<Key, Row>(batches: Key[], fetchPage: (batch: Key, from: number, to: number) => Promise<Row[]>) {
  const rows: Row[] = [];
  for (const window of batchesOf(batches, 6)) {
    const pages = await Promise.all(window.map((batch) => collectSupabasePages((from, to) => fetchPage(batch, from, to))));
    for (const page of pages) rows.push(...page);
  }
  return rows;
}

function importBatches(items: Array<{ importId: string; enrollment: { id: string } }>) {
  const byImport = new Map<string, string[]>();
  for (const { importId, enrollment } of items) {
    const ids = byImport.get(importId) ?? [];
    ids.push(enrollment.id);
    byImport.set(importId, ids);
  }
  return [...byImport].flatMap(([importId, ids]) => batchesOf(ids, 100).map((ids) => ({ importId, ids })));
}

export async function getCurrentClassStudentIds(classId: string): Promise<string[]> {
  const { data: councilClass, error: classError } = await supabaseAdmin.from("class_council_classes").select("id, council_id").eq("id", classId).maybeSingle();
  assertNoError(classError);
  if (!councilClass) throw new CouncilDomainError("Turma não encontrada.", 404, "not_found");
  const { data: council, error: councilError } = await supabaseAdmin.from("class_councils").select("current_import_id").eq("id", councilClass.council_id).is("archived_at", null).maybeSingle();
  assertNoError(councilError);
  const importId = council?.current_import_id;
  if (!importId) return [];
  return collectSupabasePages(async (from, to) => {
    const { data, error } = await supabaseAdmin.from("class_council_enrollments")
      .select("student_id, class_council_student_snapshots!inner()")
      .eq("council_class_id", classId)
      .eq("class_council_student_snapshots.import_id", importId)
      .order("id").range(from, to);
    assertNoError(error);
    return (data ?? []).map(({ student_id }) => student_id);
  });
}

export async function getStudentProfile(studentId: string): Promise<StudentProfileData> {
  const profiles = await getStudentProfiles([studentId]);
  if (!profiles[0]) throw new CouncilDomainError("Estudante não encontrado.", 404, "not_found");
  return profiles[0];
}

export function getStudentProfiles(studentIds: string[]): Promise<StudentProfileData[]>;
export function getStudentProfiles(studentIds: string[], sections: StudentRecordSections): Promise<StudentRecordData[]>;
export async function getStudentProfiles(studentIds: string[], recordSections?: StudentRecordSections): Promise<StudentRecordData[]> {
  const sections = recordSections ?? ALL_SECTIONS;
  const uniqueIds = [...new Set(studentIds)];
  if (!uniqueIds.length) return [];
  if (uniqueIds.length > MAX_BATCH_STUDENTS) throw new CouncilDomainError(`Selecione no máximo ${MAX_BATCH_STUDENTS} estudantes por relatório.`);

  const [studentResponse, occurrenceMap, occurrenceSummaries, interventionReport, interventionStatuses, enrollmentRows] = await Promise.all([
    supabaseAdmin.from("students").select("id, canonical_name, enrollment_number, current_situation, situation_updated_at").in("id", uniqueIds),
    sections.occurrences ? listStudentOccurrencesForStudents(uniqueIds) : null,
    sections.occurrences ? null : listStudentOccurrenceSummaries(uniqueIds),
    sections.interventions ? listInterventions({ studentIds: uniqueIds, all: true, includeMetadata: false, ...(!recordSections ? {} : { includeCouncilContext: false }) }) : null,
    sections.interventions ? [] : collectSupabasePages(async (from, to) => {
      const { data, error } = await supabaseAdmin.from("class_council_interventions").select("target_student_id, status").in("target_student_id", uniqueIds).order("id").range(from, to);
      assertNoError(error);
      return data ?? [];
    }),
    collectSupabasePages(async (from, to) => {
      const { data, error } = await supabaseAdmin.from("class_council_enrollments")
        .select("id, student_id, discussed, activities_status, attendance_situation, pedagogical_observation, positive_notes, final_result_override, next_year_notes, councilClass:class_council_classes!inner(id, display_name, official_code, grade_level, shift, council:class_councils!inner(id, school_year, term, meeting_date, status, current_import_id, criteria, consider_formative_itineraries, council_kind))")
        .in("student_id", uniqueIds)
        .is("councilClass.council.archived_at", null)
        .not("councilClass.council.current_import_id", "is", null)
        .order("id").range(from, to);
      assertNoError(error);
      return data ?? [];
    }),
  ]);
  assertNoError(studentResponse.error);
  const studentMap = new Map((studentResponse.data ?? []).map((student) => [student.id, student]));
  const orderedStudents = uniqueIds.flatMap((studentId) => studentMap.has(studentId) ? [studentMap.get(studentId)!] : []);
  if (!orderedStudents.length) return [];

  const candidates = enrollmentRows.flatMap((enrollment) => {
    const { councilClass } = enrollment;
    const council = councilClass?.council;
    return council?.current_import_id ? [{ enrollment, councilClass, council, importId: council.current_import_id }] : [];
  });

  const snapshots = await collectBatchedPages(importBatches(candidates), async ({ importId, ids }, from, to) => {
    const { data, error } = await supabaseAdmin.from("class_council_student_snapshots")
      .select("enrollment_id, import_id, imported_name, attendance_rate, enrollment_status, race_color, pcd_status")
      .eq("import_id", importId).in("enrollment_id", ids).order("id").range(from, to);
    assertNoError(error);
    return data ?? [];
  });
  const snapshotMap = new Map(snapshots.map((item) => [`${item.enrollment_id}:${item.import_id}`, item]));
  const activeCandidates = candidates.flatMap((candidate) => {
    const snapshot = snapshotMap.get(`${candidate.enrollment.id}:${candidate.importId}`);
    return snapshot ? [{ ...candidate, snapshot }] : [];
  });

  const activeEnrollmentIds = activeCandidates.map((item) => item.enrollment.id);
  const activeClassIds = [...new Set(activeCandidates.map((item) => item.councilClass.id))];
  const enrollmentBatches = batchesOf(activeEnrollmentIds, 100);
  const [subjects, resultsRows, behaviors, adjustments] = await Promise.all([
    sections.history ? collectBatchedPages(batchesOf(activeClassIds, 100), async (ids, from, to) => {
      const { data, error } = await supabaseAdmin.from("class_council_subjects").select("id, display_name, teacher_name").in("council_class_id", ids).order("id").range(from, to);
      assertNoError(error);
      return data ?? [];
    }) : [],
    sections.history ? collectBatchedPages(importBatches(activeCandidates), async ({ importId, ids }, from, to) => {
      const { data, error } = await supabaseAdmin.from("class_council_results")
        .select("enrollment_id, import_id, subject_id, term, grade, grade_marker, absences")
        .eq("import_id", importId).in("enrollment_id", ids).order("id").range(from, to);
      assertNoError(error);
      return data ?? [];
    }) : [],
    collectBatchedPages<string[], { enrollment_id: string; detail: StudentCouncilHistoryItem["behaviors"][number] | null }>(enrollmentBatches, async (ids, from, to) => {
      if (!sections.history) {
        const { data, error } = await supabaseAdmin.from("class_council_behaviors").select("enrollment_id").in("enrollment_id", ids).order("id").range(from, to);
        assertNoError(error);
        return (data ?? []).map(({ enrollment_id }) => ({ enrollment_id, detail: null }));
      }
      const { data, error } = await supabaseAdmin.from("class_council_behaviors").select("id, enrollment_id, category, description")
        .in("enrollment_id", ids).order("created_at").order("id").range(from, to);
      assertNoError(error);
      return (data ?? []).map(({ enrollment_id, id, category, description }) => ({ enrollment_id, detail: { id, category: category as BehaviorCategory, description } }));
    }),
    sections.history ? collectBatchedPages(batchesOf(activeCandidates.filter(({ council }) => council.term === 4).map(({ enrollment }) => enrollment.id), 100), async (ids, from, to) => {
      const { data, error } = await supabaseAdmin.from("class_council_grade_adjustments").select("enrollment_id, subject_id, adjustment_type, inherited_from_fourth_term")
        .in("enrollment_id", ids).order("id").range(from, to);
      assertNoError(error);
      return data ?? [];
    }) : [],
  ]);
  const adjustmentsByEnrollment = new Map<string, string[]>();
  const allowFinalByEnrollment = new Map<string, string[]>();
  const failedByEnrollment = new Map<string, string[]>();
  const inheritedByEnrollment = new Map<string, string[]>();
  for (const item of adjustments) {
    if (item.inherited_from_fourth_term) {
      inheritedByEnrollment.set(item.enrollment_id, [...(inheritedByEnrollment.get(item.enrollment_id) ?? []), item.subject_id]);
    }
    if (item.adjustment_type === "fail") {
      failedByEnrollment.set(item.enrollment_id, [...(failedByEnrollment.get(item.enrollment_id) ?? []), item.subject_id]);
      continue;
    }
    const target = item.adjustment_type === "allow_final_exam" ? allowFinalByEnrollment : adjustmentsByEnrollment;
    const current = target.get(item.enrollment_id) ?? [];
    current.push(item.subject_id);
    target.set(item.enrollment_id, current);
  }

  const subjectMap = new Map(subjects.map((item) => [item.id, item]));
  const resultsByEnrollmentImport = new Map<string, typeof resultsRows>();
  for (const result of resultsRows) {
    const key = `${result.enrollment_id}:${result.import_id}`;
    const current = resultsByEnrollmentImport.get(key) ?? [];
    current.push(result);
    resultsByEnrollmentImport.set(key, current);
  }
  const behaviorsByEnrollment = new Map<string, typeof behaviors>();
  for (const behavior of behaviors) {
    const current = behaviorsByEnrollment.get(behavior.enrollment_id) ?? [];
    current.push(behavior);
    behaviorsByEnrollment.set(behavior.enrollment_id, current);
  }
  const interventionsByStudent = new Map<string, StudentProfileData["interventions"]>();
  for (const intervention of interventionReport?.items ?? []) {
    if (!intervention.student) continue;
    const current = interventionsByStudent.get(intervention.student.id) ?? [];
    current.push(intervention);
    interventionsByStudent.set(intervention.student.id, current);
  }
  const interventionCounts = new Map<string, { total: number; open: number }>();
  for (const item of interventionStatuses) {
    if (!item.target_student_id) continue;
    const counts = interventionCounts.get(item.target_student_id) ?? { total: 0, open: 0 };
    counts.total += 1;
    counts.open += Number(item.status === "pending" || item.status === "in_progress");
    interventionCounts.set(item.target_student_id, counts);
  }
  const candidatesByStudent = new Map<string, typeof activeCandidates>();
  for (const candidate of activeCandidates) {
    const items = candidatesByStudent.get(candidate.enrollment.student_id) ?? [];
    items.push(candidate);
    candidatesByStudent.set(candidate.enrollment.student_id, items);
  }

  return orderedStudents.map((student) => {
    const studentInterventions = interventionsByStudent.get(student.id) ?? [];
    const occurrences = occurrenceMap?.get(student.id) ?? [];
    const studentCandidates = candidatesByStudent.get(student.id) ?? [];
    studentCandidates.sort((a, b) => b.council.school_year - a.council.school_year || b.council.term - a.council.term || Number(b.council.council_kind === "final") - Number(a.council.council_kind === "final") || b.council.meeting_date.localeCompare(a.council.meeting_date));
    const history: StudentCouncilHistoryItem[] = (sections.history ? studentCandidates : []).map(({ enrollment, councilClass, council, importId, snapshot }) => {
      const gradeLevel: 1 | 2 | 3 | null = councilClass.grade_level === 1 || councilClass.grade_level === 2 || councilClass.grade_level === 3 ? councilClass.grade_level : null;
      const attendanceRate = numberOrNull(snapshot.attendance_rate);
      const results = (resultsByEnrollmentImport.get(`${enrollment.id}:${importId}`) ?? []).filter((item) => item.term <= council.term).map((item) => ({ subjectId: item.subject_id, subjectName: subjectMap.get(item.subject_id)?.display_name ?? "Disciplina", teacherName: subjectMap.get(item.subject_id)?.teacher_name ?? null, term: item.term, grade: numberOrNull(item.grade), gradeMarker: item.grade_marker, absences: item.absences })).sort((a, b) => a.subjectName.localeCompare(b.subjectName, "pt-BR") || a.term - b.term);
      const criteria = resolveCouncilCriteria(council.criteria);
      const alerts = calculateStudentAlerts({ name: snapshot.imported_name || student.canonical_name, attendanceRate, gradeLevel, results: results.map((item) => ({ term: item.term, grade: item.grade, gradeMarker: item.gradeMarker, subjectId: item.subjectId, subjectName: item.subjectName })) }, council.term, criteria);
      const closingEvaluation = council.council_kind === "final"
        ? evaluateClosingStudent({
            gradeLevel,
            attendanceRate,
            enrollmentStatus: snapshot.enrollment_status,
            attendanceSituation: student.current_situation as AttendanceSituation,
            finalResultOverride: enrollment.final_result_override as FinalResultOverride | null,
            manualAdjustmentSubjectIds: adjustmentsByEnrollment.get(enrollment.id) ?? [],
            manualAllowFinalExamSubjectIds: allowFinalByEnrollment.get(enrollment.id) ?? [],
            failedSubjectIds: failedByEnrollment.get(enrollment.id) ?? [],
            inheritedAdjustmentSubjectIds: inheritedByEnrollment.get(enrollment.id) ?? [],
            discussed: enrollment.discussed,
            results: results.map((item) => ({ term: item.term, grade: item.grade, gradeMarker: item.gradeMarker, subjectId: item.subjectId, subjectName: item.subjectName })),
          }, {
            considerFormativeItineraries: council.consider_formative_itineraries,
            criteria,
          })
        : null;
      const finalEvaluation = council.term === 4 && !closingEvaluation
        ? evaluateFinalStudent({
            gradeLevel,
            attendanceRate,
            enrollmentStatus: snapshot.enrollment_status,
            attendanceSituation: enrollment.attendance_situation as AttendanceSituation,
            finalResultOverride: enrollment.final_result_override as FinalResultOverride | null,
            manualAdjustmentSubjectIds: adjustmentsByEnrollment.get(enrollment.id) ?? [],
            manualAllowFinalExamSubjectIds: allowFinalByEnrollment.get(enrollment.id) ?? [],
            results: results.map((item) => ({ term: item.term, grade: item.grade, gradeMarker: item.gradeMarker, subjectId: item.subjectId, subjectName: item.subjectName })),
          }, {
            considerFormativeItineraries: council.consider_formative_itineraries,
            criteria,
          })
        : null;
      const projection = closingEvaluation
        ? {
            id: enrollment.id,
            status: closingEvaluation.status === "transferred"
              ? ("excluded_movement" as const)
              : closingEvaluation.status === "dropout"
                ? ("abandonment" as const)
                : closingEvaluation.countsAsFlowApproved
                  ? ("projected_approved" as const)
                  : ("projected_retained" as const),
            projectedFailedSubjects: closingEvaluation.status === "transferred" || closingEvaluation.status === "dropout"
              ? null
              : closingEvaluation.failedSubjects.length + closingEvaluation.pendingExamSubjects.length,
            projectedConclusion: gradeLevel === 3 ? closingEvaluation.status === "approved" : null,
          }
        : finalEvaluation
        ? {
            id: enrollment.id,
            status: finalEvaluation.status === "transferred"
              ? ("excluded_movement" as const)
              : finalEvaluation.status === "dropout"
                ? ("abandonment" as const)
                : !finalEvaluation.countsInFlowDenominator
                  ? ("insufficient_data" as const)
                  : finalEvaluation.countsAsFlowApproved
                    ? ("projected_approved" as const)
                    : ("projected_retained" as const),
            projectedFailedSubjects: !finalEvaluation.countsInFlowDenominator || finalEvaluation.status === "dropout"
              ? null
              : finalEvaluation.finalExamSubjects.length + finalEvaluation.failedSubjects.length,
            projectedConclusion: gradeLevel === 3
              ? (!finalEvaluation.countsInFlowDenominator ? null : finalEvaluation.status === "approved")
              : null,
          }
        : projectStudentFlow({ id: enrollment.id, gradeLevel, enrollmentStatus: snapshot.enrollment_status, attendanceSituation: enrollment.attendance_situation as AttendanceSituation, attendanceRate, alerts }, { partialProgressionLimit: criteria.partialProgressionLimit, attendanceRetentionThreshold: criteria.attendanceRetentionThreshold });
      return {
        council: { id: council.id, schoolYear: council.school_year, term: council.term, meetingDate: council.meeting_date, status: council.status, councilKind: council.council_kind === "final" ? "final" : "bimester" },
        class: { id: councilClass.id, name: councilClass.display_name, officialCode: councilClass.official_code, gradeLevel, shift: councilClass.shift },
        enrollment: {
          id: enrollment.id,
          discussed: enrollment.discussed,
          activitiesStatus: enrollment.activities_status as ActivitiesStatus,
          attendanceSituation: enrollment.attendance_situation as AttendanceSituation,
          pedagogicalObservation: enrollment.pedagogical_observation,
          positiveNotes: enrollment.positive_notes,
          finalResultOverride: enrollment.final_result_override as FinalResultOverride | null,
          nextYearNotes: enrollment.next_year_notes,
        },
        snapshot: { importedName: snapshot.imported_name, attendanceRate, enrollmentStatus: snapshot.enrollment_status, raceColor: snapshot.race_color, pcdStatus: snapshot.pcd_status },
        alerts,
        projection,
        finalEvaluation,
        closingEvaluation,
        results,
        behaviors: (behaviorsByEnrollment.get(enrollment.id) ?? []).flatMap(({ detail }) => detail ? [detail] : []),
        interventions: studentInterventions.filter((item) => item.origin?.councilId === council.id).map((item) => ({ id: item.id, description: item.description, responsibleName: item.responsibleName, dueDate: item.dueDate, status: item.status, outcome: item.outcome, cancellationReason: item.cancellationReason })),
      };
    });
    const latestCandidate = studentCandidates[0];
    const counts = interventionCounts.get(student.id);
    return {
      student: { id: student.id, name: student.canonical_name, enrollmentNumber: student.enrollment_number, currentSituation: student.current_situation as AttendanceSituation, situationUpdatedAt: student.situation_updated_at },
      latest: !recordSections ? (history[0] ?? null) : latestCandidate ? {
        class: { name: latestCandidate.councilClass.display_name },
        snapshot: { attendanceRate: numberOrNull(latestCandidate.snapshot.attendance_rate) },
      } : null,
      history,
      interventions: studentInterventions,
      occurrences,
      summary: {
        councils: studentCandidates.length,
        behaviorRecords: studentCandidates.reduce((total, { enrollment }) => total + (behaviorsByEnrollment.get(enrollment.id)?.length ?? 0), 0),
        interventions: counts?.total ?? studentInterventions.length,
        openInterventions: counts?.open ?? studentInterventions.filter((item) => item.status === "pending" || item.status === "in_progress").length,
        occurrences: occurrenceSummaries?.get(student.id)?.count ?? occurrences.length,
      },
    };
  });
}
