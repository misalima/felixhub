export type CouncilStatus = "draft" | "preparation" | "in_progress" | "completed" | "reopened" | "archived";
export type CouncilClassStatus = "not_started" | "in_progress" | "completed";
export type CouncilClassOption = { id: string; official_code: string; display_name: string };
export type ActivitiesStatus = "not_informed" | "regular" | "irregular" | "does_not_do";
export type AttendanceSituation = "regular" | "infrequent" | "dropout" | "transferred";
export type InterventionStatus = "pending" | "in_progress" | "completed" | "cancelled";
export type CouncilKind = "bimester" | "final";
export type FinalResultOverride = "approved" | "partial_progression" | "failed_grade" | "failed_attendance" | "conditional_approval";
export type ClosingCouncilStatus =
  | "approved"
  | "partial_progression"
  | "conditional_approval"
  | "pending_decision"
  | "failed_grade"
  | "failed_attendance"
  | "dropout"
  | "transferred";
export type ClosingSubjectDecision = "approved" | "failed" | "pending_exam";
export type ClosingSubjectSituation = "approved" | "failed" | "pending_exam" | "not_assessed";
export type FinalStudentStatus = Exclude<FinalResultOverride, "conditional_approval"> | "no_result" | "dropout" | "transferred";
export type FinalSubjectStatus = "approved" | "final_exam" | "failed" | "no_result" | "not_assessed";
export type FinalAdjustmentType = "approve" | "allow_final_exam";
export type FinalAdjustmentSource = "manual" | "itinerary" | null;
export type FinalCertainty = "defined" | "undefined";
export type BehaviorCategory =
  | "excessive_talking"
  | "inappropriate_phone_use"
  | "peer_conflicts"
  | "disrespect_or_coexistence_difficulty"
  | "low_participation"
  | "recurring_lateness"
  | "sleeping_in_class"
  | "frequently_out_of_class"
  | "activities_not_completed"
  | "other";

export type ImportIssue = {
  severity: "error" | "warning";
  code: string;
  message: string;
  classCode?: string;
  enrollmentNumber?: string;
  row?: number;
  column?: number;
};

export type ParsedResult = {
  subjectKey: string;
  term: number;
  grade: number | null;
  gradeMarker: string | null;
  absences: number | null;
};

export type ParsedStudent = {
  enrollmentNumber: string;
  name: string;
  raceColor: string | null;
  pcdStatus: string | null;
  enrollmentStatus: string | null;
  attendanceRate: number | null;
  results: ParsedResult[];
};

export type ParsedSubject = {
  key: string;
  displayName: string;
  gradeColumn: number;
  absenceColumn: number;
};

export type ParsedClass = {
  officialCode: string;
  displayName: string;
  displayNameNeedsConfirmation: boolean;
  gradeLabel: string;
  gradeLevel: 1 | 2 | 3 | null;
  shift: "morning" | "afternoon" | "evening";
  offering: "regular";
  subjects: ParsedSubject[];
  students: ParsedStudent[];
};

export type ImportSummary = {
  classCount: number;
  studentCount: number;
  subjectCount: number;
  resultCount: number;
  numericGradeCount: number;
  markerCount: number;
  absenceCount: number;
  blockingErrorCount: number;
  warningCount: number;
};

export type ParsedPerformanceReport = {
  metadata: {
    generatedAt: string | null;
    detectedSchoolYear: number | null;
    worksheetNames: string[];
  };
  classes: ParsedClass[];
  issues: ImportIssue[];
  summary: ImportSummary;
};

export type ImportComparisonCategory =
  | "classes_added"
  | "classes_removed"
  | "students_added"
  | "students_removed"
  | "students_moved"
  | "student_names_changed"
  | "enrollment_statuses_changed"
  | "attendance_changed"
  | "subjects_added"
  | "subjects_removed"
  | "grades_changed"
  | "absences_changed";

export type ImportComparisonGroup = {
  category: ImportComparisonCategory;
  label: string;
  count: number;
  examples: string[];
};

export type ImportComparison = {
  previousImportId: string;
  previousVersion: number;
  totalChanges: number;
  groups: ImportComparisonGroup[];
};

export type StudentAlertInput = {
  name: string;
  attendanceRate: number | null;
  gradeLevel?: 1 | 2 | 3 | null;
  results: Array<{
    term: number;
    grade: number | null;
    gradeMarker?: string | null;
    subjectId?: string;
    subjectKey?: string;
    subjectName?: string;
  }>;
};

export type AcademicRiskStatus = "normal" | "monitoring" | "retention_risk" | "completion_risk";
export type AttendanceRiskStatus = "normal" | "attention" | "risk" | "unknown";

export type SubjectRiskDetail = {
  subjectId: string;
  subjectName: string;
  accumulatedPoints: number;
  expectedPoints: number;
  requiredAverage: number | null;
  incomplete: boolean;
  missingGradeCount: number;
  specialResultCount: number;
  notAssessed: boolean;
  offPace: boolean;
  underPressure: boolean;
  critical: boolean;
};

export type StudentAlerts = {
  currentLowGradeCount: number;
  previousLowGradeCount: number | null;
  academicAlert: boolean;
  academicRisk: boolean;
  academicStatus: AcademicRiskStatus;
  lowAttendance: boolean;
  attendanceRisk: boolean;
  attendanceStatus: AttendanceRiskStatus;
  atRisk: boolean;
  priorityCombined: boolean;
  offPaceSubjectCount: number;
  pressureSubjectCount: number;
  criticalSubjectCount: number;
  missingGradeCount: number;
  specialResultCount: number;
  subjectDetails: SubjectRiskDetail[];
  evolution: "improved" | "stable" | "worsened" | "unavailable";
  reasons: string[];
};

export type ImportPreviewResponse = {
  importId: string;
  version: number;
  fileSha256: string;
  summary: ImportSummary;
  issues: ImportIssue[];
  comparison: ImportComparison | null;
  classes: Array<{
    officialCode: string;
    displayName: string;
    displayNameNeedsConfirmation: boolean;
    studentCount: number;
    subjectCount: number;
  }>;
};

export type Result = { subject_id: string; subjectName: string; term: number; grade: number | null; grade_marker: string | null; absences: number | null };
export type SubjectResultSummary = { subjectId: string; subjectName: string; result: Result | undefined };
export type Behavior = { category: BehaviorCategory; description: string | null };
export type Intervention = { id: string; description: string; responsible_name: string | null; due_date: string | null; status: InterventionStatus; outcome: string | null; cancellation_reason: string | null; optimistic?: boolean };
export type InterventionPatch = { status?: InterventionStatus; outcome?: string; cancellationReason?: string; responsibleName?: string; dueDate?: string };
export type FinalSubjectEvaluation = {
  subjectId: string;
  subjectName: string;
  isItinerary: boolean;
  accumulatedPoints: number;
  annualAverage: number | null;
  missingPoints: number;
  requiredFinalExamGrade: number | null;
  hardFinalExam: boolean;
  missingTermCount: number;
  specialResultCount: number;
  rawStatus: FinalSubjectStatus;
  adjustmentSource: FinalAdjustmentSource;
  needsAdjustment: boolean;
  allowedFinalExam: boolean;
  optimisticApproval: boolean;
  missingPointsForFinal: number;
  countsAsPending: boolean;
};
export type FinalStudentEvaluation = {
  status: FinalStudentStatus;
  automaticStatus: FinalStudentStatus;
  isManualOverride: boolean;
  certainty: FinalCertainty;
  hasHardFinal: boolean;
  approvedWithAdjustment: boolean;
  needsDeliberation: boolean;
  countsInFlowDenominator: boolean;
  countsAsFlowApproved: boolean;
  countsAsFailed: boolean;
  gradeLevel: 1 | 2 | 3 | null;
  reasonLabel: string | null;
  subjects: FinalSubjectEvaluation[];
  pendingSubjects: FinalSubjectEvaluation[];
  finalExamSubjects: FinalSubjectEvaluation[];
  failedSubjects: FinalSubjectEvaluation[];
  noResultSubjects: FinalSubjectEvaluation[];
  adjustmentSubjects: FinalSubjectEvaluation[];
  allowedFinalExamSubjects: FinalSubjectEvaluation[];
  manualAdjustmentSubjectIds: string[];
  manualAllowFinalExamSubjectIds: string[];
};
export type FinalCouncilSummary = {
  total: number;
  eligible: number;
  approved: number;
  approvedDirect: number;
  approvedWithAdjustment: number;
  partialProgression: number;
  failedGrade: number;
  failedAttendance: number;
  noResult: number;
  dropout: number;
  transferred: number;
  totalFailed: number;
  failedDefined: number;
  failedUndefined: number;
  inFinalExam: number;
  withAdjustment: number;
  totalAdjustments: number;
  definedCount: number;
  undefinedCount: number;
  forDeliberationCount: number;
  flowApproved: number;
  flowRate: number | null;
  targetRate: number | null;
  targetGapPoints: number | null;
  studentsNeededForTarget: number;
};
export type ClosingSubjectEvaluation = {
  subjectId: string;
  subjectName: string;
  isItinerary: boolean;
  accumulatedPoints: number;
  annualAverage: number | null;
  situation: ClosingSubjectSituation;
  decision: ClosingSubjectDecision | null;
  inherited: boolean;
  itineraryAdjustment: boolean;
  canDecide: boolean;
};

export type ClosingStudentEvaluation = {
  status: ClosingCouncilStatus;
  automaticStatus: ClosingCouncilStatus;
  isManualOverride: boolean;
  gradeLevel: 1 | 2 | 3 | null;
  reasonLabel: string | null;
  needsDeliberation: boolean;
  deliberationCase: boolean;
  subjects: ClosingSubjectEvaluation[];
  failedSubjects: ClosingSubjectEvaluation[];
  pendingExamSubjects: ClosingSubjectEvaluation[];
  approvedByDecisionSubjects: ClosingSubjectEvaluation[];
  countsAsFlowApproved: boolean;
  countsInFlowDenominator: boolean;
};

export type ClosingCouncilSummary = {
  total: number;
  approved: number;
  partialProgression: number;
  conditionalApproval: number;
  pendingDecision: number;
  notApproved: number;
  failedGrade: number;
  failedAttendance: number;
  dropout: number;
  transferred: number;
  forDeliberation: number;
  flowApproved: number;
  eligible: number;
  flowRate: number | null;
};

export type Student = {
  enrollmentId: string;
  studentId: string;
  enrollmentNumber: string;
  reportPosition: number | null;
  name: string;
  isPcd: boolean;
  raceColor: string | null;
  attendanceRate: number | null;
  enrollmentStatus: string | null;
  discussed: boolean;
  activitiesStatus: ActivitiesStatus;
  attendanceSituation: AttendanceSituation;
  pedagogicalObservation: string | null;
  positiveNotes: string | null;
  finalResultOverride?: FinalResultOverride | null;
  nextYearNotes?: string | null;
  gradeAdjustmentSubjectIds?: string[];
  allowFinalExamSubjectIds?: string[];
  failedSubjectIds?: string[];
  inheritedAdjustmentSubjectIds?: string[];
  alerts: StudentAlerts;
  results: Result[];
  behaviors: Behavior[];
  interventions: Intervention[];
};
export type ClassWorkspaceData = {
  council: {
    id: string;
    term: number;
    council_kind?: CouncilKind;
    status: string;
    school_year: number;
    meeting_date: string;
    offering: string;
    consider_formative_itineraries?: boolean;
    flow_target_rate?: number | null;
  };
  class: {
    id: string;
    display_name: string;
    official_code: string;
    grade_level?: 1 | 2 | 3 | null;
    status: string;
    class_strengths: string | null;
    general_difficulties: string | null;
    behavior_and_coexistence: string | null;
    learning_aspects: string | null;
    collective_strategies: string | null;
    final_summary?: string | null;
    next_year_observations?: string | null;
  };
  nextClass: { id: string; display_name: string; status: string } | null;
  readOnly: boolean;
  subjects: Array<{ id: string; display_name: string; teacher_name: string | null }>;
  participants: Array<{ id: string; name: string; role_or_subject: string | null }>;
  classInterventions: Intervention[];
  students: Student[];
  schoolFlowBaseline?: {
    otherEligible: number;
    otherFlowApproved: number;
    otherNoResult: number;
  } | null;
  visualizations: { distribution: Array<{ count: number; students: number }>; evolution: Record<"improved" | "stable" | "worsened" | "unavailable", number> };
};
