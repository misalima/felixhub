import { describe, expect, it } from "vitest";
import {
  formatMonitoringSummaryWhatsApp,
  groupMonitoringByClassForReport,
  groupMonitoringByTeacher,
  mergeMonitoringGroups,
} from "./monitoringReports";
import type { MonitoringClassDivergenceGroup } from "@/types/closing-monitoring";

const sampleGroups: MonitoringClassDivergenceGroup[] = [
  {
    classId: "c1",
    officialCode: "EMMAT1A",
    displayName: "1MA",
    gradeLevel: 1,
    lastUploadedAt: "2026-12-24T10:15:00Z",
    originalFileName: "1ma.xls",
    sourceGeneratedAt: null,
    uploadCount: 1,
    matchedStudents: 36,
    totalStudents: 39,
    students: [
      {
        studentKey: "enr-1",
        enrollmentId: "enr-1",
        studentId: "stu-1",
        enrollmentNumber: "2026001",
        studentName: "MARIA ELAYNE",
        councilStatus: "approved",
        councilStatusLabel: "Aprovado",
        councilReasonLabel: null,
        councilFailedSubjects: [],
        systemStatus: "partial_progression",
        systemStatusLabel: "Progressão parcial",
        isCriticalApprovalMismatch: true,
        items: [
          {
            divergenceKey: "enr-1:soc",
            kind: "subject",
            subjectId: "sub-soc-1",
            subjectName: "SOCIOLOGIA",
            teacherName: "Prof. Ana Paula",
            recommendedAction: "approve",
            adjustmentHint: "Lançar EF ≥ 6,2 ou ajustar bimestre (MF ≥ 6,0)",
            councilSubjectLabel: "Aprovado (Conselho)",
            systemSubjectLabel: "Sem nota de rec. final (MA 5,9 · MF 0,0)",
            b1: 7.7,
            b2: 7.7,
            b3: 0,
            b4: 8,
            ma: 5.9,
            ef: 0,
            mf: 0,
            rawEf: "0,0",
            rawMf: "0,0",
            status: "pending_entry",
            statusUpdatedAt: null,
            statusUpdatedByName: null,
            staleCorrected: false,
          },
        ],
      },
      {
        studentKey: "enr-2",
        enrollmentId: "enr-2",
        studentId: "stu-2",
        enrollmentNumber: "2026002",
        studentName: "JOÃO PEDRO",
        councilStatus: "partial_progression",
        councilStatusLabel: "Aprovado com progressão parcial",
        councilReasonLabel: null,
        councilFailedSubjects: ["FÍSICA"],
        systemStatus: "approved",
        systemStatusLabel: "Aprovado",
        isCriticalApprovalMismatch: false,
        items: [
          {
            divergenceKey: "enr-2:fis",
            kind: "subject",
            subjectId: "sub-fis-1",
            subjectName: "FÍSICA",
            teacherName: "Carlos Alberto",
            recommendedAction: "fail",
            adjustmentHint: "Ajustar notas lançadas para manter MF abaixo de 6,0",
            councilSubjectLabel: "Reprovado",
            systemSubjectLabel: "Aprovado (MF 6,5)",
            b1: 6,
            b2: 6,
            b3: 7,
            b4: 7,
            ma: 6.5,
            ef: 0,
            mf: 6.5,
            rawEf: "0,0",
            rawMf: "6,5",
            status: "corrected",
            statusUpdatedAt: "2026-12-24T10:20:00Z",
            statusUpdatedByName: "Coordenação",
            staleCorrected: false,
          },
        ],
      },
    ],
  },
  {
    classId: "c2",
    officialCode: "EMMAT2A",
    displayName: "2MA",
    gradeLevel: 2,
    lastUploadedAt: "2026-12-24T10:20:00Z",
    originalFileName: "2ma.xls",
    sourceGeneratedAt: null,
    uploadCount: 1,
    matchedStudents: 38,
    totalStudents: 39,
    students: [
      {
        studentKey: "enr-3",
        enrollmentId: "enr-3",
        studentId: "stu-3",
        enrollmentNumber: "2026003",
        studentName: "LUCAS MENDES",
        councilStatus: "approved",
        councilStatusLabel: "Aprovado",
        councilReasonLabel: null,
        councilFailedSubjects: [],
        systemStatus: "partial_progression",
        systemStatusLabel: "Progressão parcial",
        isCriticalApprovalMismatch: true,
        items: [
          {
            divergenceKey: "enr-3:soc",
            kind: "subject",
            subjectId: "sub-soc-2",
            subjectName: "SOCIOLOGIA",
            teacherName: "Prof. Ana Paula",
            recommendedAction: "approve",
            adjustmentHint: "Lançar EF ≥ 7,0 ou ajustar bimestre (MF ≥ 6,0)",
            councilSubjectLabel: "Aprovado (Conselho)",
            systemSubjectLabel: "Sem nota de rec. final (MA 5,3 · MF 0,0)",
            b1: 5,
            b2: 5,
            b3: 5,
            b4: 6,
            ma: 5.3,
            ef: 0,
            mf: 0,
            rawEf: "0,0",
            rawMf: "0,0",
            status: "pending_entry",
            statusUpdatedAt: null,
            statusUpdatedByName: null,
            staleCorrected: false,
          },
        ],
      },
    ],
  },
];

describe("monitoringReports", () => {
  it("agrupa pendências por professor reunindo todas as suas turmas e disciplinas", () => {
    const teachers = groupMonitoringByTeacher(sampleGroups, {
      includeStatuses: new Set(["pending_entry", "review_decision"]),
    });

    expect(teachers).toHaveLength(1);
    expect(teachers[0].teacherName).toBe("Prof. Ana Paula");
    expect(teachers[0].totalAdjustments).toBe(2);
    expect(teachers[0].classCount).toBe(2);
    expect(teachers[0].classes.map((item) => item.displayName)).toEqual(["1MA", "2MA"]);
    expect(teachers[0].classes[0].subjects[0].studentCount).toBe(1);
    expect(teachers[0].classes[0].subjects[0].approveCount).toBe(1);
  });

  it("agrupa por turma e disciplina mantendo ação Aprovar/Reprovar", () => {
    const classes = groupMonitoringByClassForReport(sampleGroups);
    expect(classes).toHaveLength(2);
    expect(classes[0].displayName).toBe("1MA");
    expect(classes[0].subjects.map((item) => item.subjectName)).toEqual(["FÍSICA", "SOCIOLOGIA"]);
    expect(classes[0].subjects[0].failCount).toBe(1);
    expect(classes[0].subjects[1].approveCount).toBe(1);
  });

  it("gera resumo para WhatsApp sem nome de aluno e sem notas", () => {
    const text = formatMonitoringSummaryWhatsApp(
      {
        council: {
          id: "council-1",
          schoolYear: 2026,
          meetingDate: "2026-12-23",
          status: "completed",
          considerFormativeItineraries: false,
        },
        summary: {
          totalStudents: 611,
          checkedStudents: 78,
          matchedStudents: 74,
          divergentStudents: 3,
          criticalStudents: 2,
          divergenceItemsCount: 3,
          observationStudents: 0,
          observationItemsCount: 0,
          totalClasses: 16,
          uploadedClassesCount: 2,
          pendingClassesCount: 14,
          statusCounts: { pending_entry: 2, corrected: 1, review_decision: 0 },
        },
        divergencesByClass: sampleGroups,
      },
      {
        groupBy: "teacher",
        includeStatuses: new Set(["pending_entry", "review_decision"]),
      },
    );

    expect(text).toContain("*Prof. Ana Paula*");
    expect(text).toContain("*1MA*: SOCIOLOGIA (1 aluno)");
    expect(text).toContain("*2MA*: SOCIOLOGIA (1 aluno)");
    // Garante que não vaza nome de aluno nem nota numérica no resumo rápido.
    expect(text).not.toContain("MARIA ELAYNE");
    expect(text).not.toContain("LUCAS MENDES");
    expect(text).not.toContain("5,9");
    expect(text).not.toContain("MF");
  });

  it("mescla divergências com observações de retidos ao optar por incluir observações nos relatórios", () => {
    const observations: MonitoringClassDivergenceGroup[] = [
      {
        ...sampleGroups[0],
        students: [
          {
            studentKey: "enr-99",
            enrollmentId: "enr-99",
            studentId: "stu-99",
            enrollmentNumber: "2026099",
            studentName: "PEDRO RETIDO",
            councilStatus: "failed_grade",
            councilStatusLabel: "Reprovado por nota",
            councilReasonLabel: null,
            councilFailedSubjects: ["MATEMÁTICA", "FÍSICA", "QUÍMICA", "BIOLOGIA", "HISTÓRIA"],
            systemStatus: "failed_grade",
            systemStatusLabel: "Reprovado por nota",
            isCriticalApprovalMismatch: false,
            items: [
              {
                divergenceKey: "enr-99:geo",
                kind: "subject",
                subjectId: "sub-geo-1",
                subjectName: "GEOGRAFIA",
                teacherName: "Prof. Ana Paula",
                recommendedAction: "approve",
                adjustmentHint: "",
                councilSubjectLabel: "Aprovado (Conselho)",
                systemSubjectLabel: "Reprovado (MF 4,5)",
                b1: 4,
                b2: 5,
                b3: 4,
                b4: 5,
                ma: 4.5,
                ef: 0,
                mf: 4.5,
                rawEf: "0,0",
                rawMf: "4,5",
                status: "pending_entry",
                statusUpdatedAt: null,
                statusUpdatedByName: null,
                staleCorrected: false,
                isObservationOnly: true,
                observationReason: "Estudante já retido no Conselho e no SAGEAL.",
              },
            ],
          },
        ],
      },
    ];

    const merged = mergeMonitoringGroups(sampleGroups, observations);
    const teachers = groupMonitoringByTeacher(merged, {
      includeStatuses: new Set(["pending_entry", "review_decision"]),
    });

    expect(teachers).toHaveLength(1);
    expect(teachers[0].teacherName).toBe("Prof. Ana Paula");
    expect(teachers[0].totalAdjustments).toBe(3);
    expect(teachers[0].classes[0].subjects.map((item) => item.subjectName)).toEqual([
      "GEOGRAFIA",
      "SOCIOLOGIA",
    ]);
  });
});
