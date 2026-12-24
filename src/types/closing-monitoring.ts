import type { ClosingCouncilStatus } from "./class-council";

export type MonitoringDivergenceStatus =
  | "pending_entry"
  | "corrected"
  | "review_decision";

export type SystemDerivedStudentStatus =
  | "approved"
  | "partial_progression"
  | "failed_grade"
  | "incomplete"
  | "not_found";

export type SystemSubjectStatus =
  | "approved"
  | "failed"
  | "pending_exam"
  | "missing_grade"
  | "not_assessed";

export type SagealGradeCell = {
  value: number | null;
  raw: string | null;
};

export type ParsedSagealSubjectGrade = {
  subjectKey: string;
  subjectName: string;
  b1: SagealGradeCell;
  b2: SagealGradeCell;
  b3: SagealGradeCell;
  b4: SagealGradeCell;
  ma: SagealGradeCell;
  ef: SagealGradeCell;
  mf: SagealGradeCell;
};

export type ParsedSagealStudent = {
  rowNumber: number | null;
  enrollmentNumber: string | null;
  name: string;
  normalizedName: string;
  systemSituationText: string | null;
  grades: ParsedSagealSubjectGrade[];
};

export type ParsedSagealSubject = {
  key: string;
  name: string;
};

export type ParsedSagealGradeMap = {
  classCode: string | null;
  classDisplayName: string | null;
  sourceGeneratedAt: string | null;
  schoolYear: number | null;
  subjects: ParsedSagealSubject[];
  students: ParsedSagealStudent[];
  warnings: string[];
  errors: string[];
};

export type DivergenceItemKind =
  | "subject"
  | "overall"
  | "missing_in_map"
  | "extra_in_map";

export type MonitoringTeacherAction = "approve" | "fail" | "review";

export type MonitoringDivergenceItem = {
  divergenceKey: string;
  kind: DivergenceItemKind;
  subjectId: string | null;
  subjectName: string;
  teacherName: string | null;
  recommendedAction: MonitoringTeacherAction;
  adjustmentHint: string | null;
  councilSubjectLabel: string;
  systemSubjectLabel: string;
  b1: number | null;
  b2: number | null;
  b3: number | null;
  b4: number | null;
  ma: number | null;
  ef: number | null;
  mf: number | null;
  rawEf: string | null;
  rawMf: string | null;
  status: MonitoringDivergenceStatus;
  statusUpdatedAt: string | null;
  statusUpdatedByName: string | null;
  staleCorrected: boolean;
  isObservationOnly?: boolean;
  observationReason?: string | null;
};

export type MonitoringDivergentStudent = {
  studentKey: string;
  enrollmentId: string | null;
  studentId: string | null;
  enrollmentNumber: string | null;
  studentName: string;
  councilStatus: ClosingCouncilStatus | null;
  councilStatusLabel: string;
  councilReasonLabel: string | null;
  councilFailedSubjects: string[];
  systemStatus: SystemDerivedStudentStatus;
  systemStatusLabel: string;
  isCriticalApprovalMismatch: boolean;
  items: MonitoringDivergenceItem[];
};

export type MonitoringClassHistoryEntry = {
  id: string;
  version: number;
  originalFileName: string;
  sourceGeneratedAt: string | null;
  studentCount: number;
  matchedStudentCount: number;
  divergentStudentCount: number;
  resolvedDivergenceCount: number;
  uploadedAt: string;
  uploadedByName: string | null;
};

export type MonitoringClassStatus = {
  classId: string;
  officialCode: string;
  displayName: string;
  gradeLevel: 1 | 2 | 3 | null;
  councilStudentCount: number;
  hasMap: boolean;
  lastUpload: {
    originalFileName: string;
    uploadedAt: string;
    uploadedByName: string | null;
    sourceGeneratedAt: string | null;
    uploadCount: number;
    mapStudentCount: number;
    mapSubjectCount: number;
  } | null;
  matchedStudents: number;
  divergentStudents: number;
  divergenceItemsCount: number;
  observationStudents: number;
  observationItemsCount: number;
  history: MonitoringClassHistoryEntry[];
};

export type MonitoringClassDivergenceGroup = {
  classId: string;
  officialCode: string;
  displayName: string;
  gradeLevel: 1 | 2 | 3 | null;
  lastUploadedAt: string;
  originalFileName: string;
  sourceGeneratedAt: string | null;
  uploadCount: number;
  matchedStudents: number;
  totalStudents: number;
  students: MonitoringDivergentStudent[];
};

export type MonitoringSummary = {
  totalStudents: number;
  checkedStudents: number;
  matchedStudents: number;
  divergentStudents: number;
  criticalStudents: number;
  divergenceItemsCount: number;
  observationStudents: number;
  observationItemsCount: number;
  totalClasses: number;
  uploadedClassesCount: number;
  pendingClassesCount: number;
  statusCounts: Record<MonitoringDivergenceStatus, number>;
};

export type ClosingMonitoringResponse = {
  council: {
    id: string;
    schoolYear: number;
    meetingDate: string;
    status: string;
    considerFormativeItineraries: boolean;
  };
  summary: MonitoringSummary;
  classes: MonitoringClassStatus[];
  divergencesByClass: MonitoringClassDivergenceGroup[];
  observationsByClass: MonitoringClassDivergenceGroup[];
};

export type SagealUploadFileResult = {
  fileName: string;
  ok: boolean;
  classId?: string;
  classCode?: string;
  classDisplayName?: string;
  version?: number;
  studentCount?: number;
  matchedStudents?: number;
  divergentStudents?: number;
  resolvedDivergences?: number;
  warnings?: string[];
  error?: string;
};

export type SagealUploadBatchResponse = {
  uploadedCount: number;
  failedCount: number;
  resolvedDivergencesCount: number;
  results: SagealUploadFileResult[];
};
