import type { ProjectedFlowStudent } from "@/lib/class-council/calculateFlow";
import type { ActivitiesStatus, AttendanceSituation, BehaviorCategory, ClosingStudentEvaluation, FinalResultOverride, FinalStudentEvaluation, InterventionStatus, StudentAlerts } from "@/types/class-council";
import type { StudentOccurrence } from "@/types/student-occurrence";
import type { InterventionReportItem } from "@/types/intervention";

export type StudentCouncilResult = {
  subjectId: string;
  subjectName: string;
  teacherName: string | null;
  term: number;
  grade: number | null;
  gradeMarker: string | null;
  absences: number | null;
};

export type StudentCouncilHistoryItem = {
  council: {
    id: string;
    schoolYear: number;
    term: number;
    meetingDate: string;
    status: string;
    councilKind?: "bimester" | "final";
  };
  class: {
    id: string;
    name: string;
    officialCode: string;
    gradeLevel: 1 | 2 | 3 | null;
    shift: string;
  };
  enrollment: {
    id: string;
    discussed: boolean;
    activitiesStatus: ActivitiesStatus;
    attendanceSituation: AttendanceSituation;
    pedagogicalObservation: string | null;
    positiveNotes: string | null;
    finalResultOverride?: FinalResultOverride | null;
    nextYearNotes?: string | null;
  };
  snapshot: {
    importedName: string;
    attendanceRate: number | null;
    enrollmentStatus: string | null;
    raceColor: string | null;
    pcdStatus: string | null;
  };
  alerts: StudentAlerts;
  projection: ProjectedFlowStudent;
  finalEvaluation?: FinalStudentEvaluation | null;
  closingEvaluation?: ClosingStudentEvaluation | null;
  results: StudentCouncilResult[];
  behaviors: Array<{
    id: string;
    category: BehaviorCategory;
    description: string | null;
  }>;
  interventions: Array<{
    id: string;
    description: string;
    responsibleName: string | null;
    dueDate: string | null;
    status: InterventionStatus;
    outcome: string | null;
    cancellationReason: string | null;
  }>;
};

export type StudentProfileData = {
  student: {
    id: string;
    name: string;
    enrollmentNumber: string;
    currentSituation: AttendanceSituation;
    situationUpdatedAt: string | null;
  };
  latest: StudentCouncilHistoryItem | null;
  history: StudentCouncilHistoryItem[];
  interventions: InterventionReportItem[];
  occurrences: StudentOccurrence[];
  summary: {
    councils: number;
    behaviorRecords: number;
    interventions: number;
    openInterventions: number;
    occurrences: number;
  };
};

export type StudentRecordSections = { history: boolean; interventions: boolean; occurrences: boolean };
export type StudentRecordData = Omit<StudentProfileData, "latest"> & {
  latest: { class: { name: string }; snapshot: { attendanceRate: number | null } } | null;
};
