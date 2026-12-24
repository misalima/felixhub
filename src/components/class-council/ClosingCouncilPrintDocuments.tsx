"use client";

import Image from "next/image";
import { SCHOOL_LOCATION, SCHOOL_NAME } from "@/constants/main/school";
import {
  closingEvaluationInput,
  closingStatusLabel,
  evaluateClosingStudent,
  summarizeClosingCouncil,
} from "@/lib/class-council/closingCouncil";
import { shortSubjectName } from "@/lib/class-council/presentation";
import type {
  ClassWorkspaceData,
  ClosingCouncilStatus,
  ClosingCouncilSummary,
  ClosingStudentEvaluation,
  ClosingSubjectEvaluation,
} from "@/types/class-council";

export type ClosingPrintReport = "decisions" | "recovery" | "flow" | "adjustments" | "disclosure" | "teachers";

type SubjectRef = Pick<ClosingSubjectEvaluation, "subjectId" | "subjectName">;

export type ClosingPrintStudent = {
  enrollmentId: string;
  name: string;
  enrollmentNumber: string;
  classId: string;
  className: string;
  attendanceRate: number | null;
  nextYearNotes?: string | null;
  evaluation: Pick<ClosingStudentEvaluation, "status" | "gradeLevel" | "isManualOverride" | "reasonLabel" | "needsDeliberation" | "countsAsFlowApproved" | "countsInFlowDenominator"> & {
    failedSubjects: SubjectRef[];
    pendingExamSubjects: SubjectRef[];
    approvedByDecisionSubjects: SubjectRef[];
    subjects?: ClosingSubjectEvaluation[];
  };
};

export type ClosingPrintData = {
  council: {
    school_year: number;
    meeting_date: string;
    status: string;
    council_kind?: string | null;
    consider_formative_itineraries?: boolean;
  };
  classes: Array<{
    id: string;
    display_name: string;
    official_code: string;
    grade_level: number | null;
    final_summary?: string | null;
    next_year_observations?: string | null;
    closingSummary?: ClosingCouncilSummary | null;
    participants?: Array<{ name: string; role_or_subject: string | null }>;
  }>;
  students: ClosingPrintStudent[];
  subjectTeachers?: Record<string, string | null>;
};

const statusLabels: Record<string, string> = { draft: "Rascunho", preparation: "Preparação", in_progress: "Em andamento", completed: "Concluído", reopened: "Reaberto" };

const reportTitles: Record<ClosingPrintReport, string> = {
  decisions: "Decisões do Conselho Final",
  recovery: "Estudantes em recuperação — provas pendentes",
  flow: "Relatório de fluxo do Conselho Final",
  adjustments: "Relatório de ajustes do Conselho Final",
  disclosure: "Divulgação aos alunos — Conselho Final",
  teachers: "Divulgação aos professores — Conselho Final",
};

function formatDate(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString("pt-BR");
}

function names(subjects: SubjectRef[]) {
  if (!subjects.length) return "—";
  return subjects.map((subject) => shortSubjectName(subject.subjectName)).join(", ");
}

function Header({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <header className="council-print-header mb-6 flex items-center gap-4 border-b-2 border-slate-900 pb-4">
      <Image src="/logo_escola.png" alt={`Logo da ${SCHOOL_NAME}`} width={64} height={64} className="council-print-logo h-16 w-16 object-contain" unoptimized />
      <div>
        <p className="text-sm font-bold uppercase tracking-wide">{SCHOOL_NAME}</p>
        <p className="text-xs text-slate-600">{SCHOOL_LOCATION}</p>
        <h1 className="mt-2 text-xl font-bold">{title}</h1>
        <p className="text-sm text-slate-600">{subtitle}</p>
      </div>
    </header>
  );
}

const summaryCardTone: Record<string, string> = {
  Estudantes: "border-slate-300 bg-slate-50",
  Aprovados: "border-emerald-200 bg-emerald-50",
  "Progressão parcial": "border-amber-200 bg-amber-50",
  "Em recuperação": "border-violet-200 bg-violet-50",
  "Aguardando decisão": "border-orange-200 bg-orange-50",
  Reprovados: "border-rose-200 bg-rose-50",
  Fluxo: "border-sky-200 bg-sky-50",
};

function SummaryRow({ summary, colored = false }: { summary: ClosingCouncilSummary; colored?: boolean }) {
  const items = [
    ["Estudantes", summary.total],
    ["Aprovados", summary.approved],
    ["Progressão parcial", summary.partialProgression],
    ["Em recuperação", summary.conditionalApproval],
    ["Aguardando decisão", summary.pendingDecision],
    ["Reprovados", summary.notApproved],
    ["Fluxo", summary.flowRate === null ? "—" : `${summary.flowRate.toLocaleString("pt-BR")}%`],
  ] as const;
  return (
    <div className="mb-5 grid grid-cols-4 gap-2 sm:grid-cols-7">
      {items.map(([label, value]) => (
        <div key={label} className={`print-avoid-break rounded border p-2 ${colored ? summaryCardTone[label] : "border-slate-300"}`}>
          <p className="text-lg font-bold">{value}</p>
          <p className="text-[10px] text-slate-600">{label}</p>
        </div>
      ))}
    </div>
  );
}

const statusOrder: ClosingCouncilStatus[] = ["pending_decision", "failed_grade", "failed_attendance", "conditional_approval", "partial_progression", "dropout", "approved", "transferred"];

function byStatus(a: ClosingPrintStudent, b: ClosingPrintStudent) {
  return statusOrder.indexOf(a.evaluation.status) - statusOrder.indexOf(b.evaluation.status) || a.name.localeCompare(b.name, "pt-BR");
}

function byClassThenName(a: ClosingPrintStudent, b: ClosingPrintStudent) {
  return a.className.localeCompare(b.className, "pt-BR") || a.name.localeCompare(b.name, "pt-BR");
}

function closingGradeLabel(gradeLevel: number | null) {
  if (gradeLevel === 1) return "1ª série";
  if (gradeLevel === 2) return "2ª série";
  if (gradeLevel === 3) return "3ª série";
  return "Série não informada";
}

function FlowGradeStats({ data }: { data: ClosingPrintData }) {
  const grades = [1, 2, 3, null].flatMap((gradeLevel) => {
    const classes = data.classes.filter((item) => (item.grade_level ?? null) === gradeLevel);
    if (!classes.length) return [];
    const classIds = new Set(classes.map((item) => item.id));
    const summary = summarizeClosingCouncil(
      data.students
        .filter((student) => classIds.has(student.classId))
        .map((student) => student.evaluation as ClosingStudentEvaluation),
    );
    return [{ gradeLevel, label: closingGradeLabel(gradeLevel), classCount: classes.length, summary }];
  });
  if (!grades.length) return null;
  return (
    <section className="mt-5">
      <h2 className="border-b border-sky-200 pb-1 font-bold text-sky-950">Estatísticas por série</h2>
      <table className="mt-2 w-full border-collapse text-[11px]">
        <thead>
          <tr className="border-b border-slate-400 bg-slate-50 text-left">
            <th className="px-1.5 py-1">Série</th>
            <th className="px-1.5 py-1 text-right">Turmas</th>
            <th className="px-1.5 py-1 text-right">Elegíveis</th>
            <th className="px-1.5 py-1 text-right">Aprovados no fluxo</th>
            <th className="px-1.5 py-1 text-right">Progressão parcial</th>
            <th className="px-1.5 py-1 text-right">Em recuperação</th>
            <th className="px-1.5 py-1 text-right">Aguardando decisão</th>
            <th className="px-1.5 py-1 text-right">Reprovados</th>
            <th className="px-1.5 py-1 text-right">Fluxo</th>
          </tr>
        </thead>
        <tbody>
          {grades.map((grade) => (
            <tr key={grade.label} className="print-avoid-break border-b border-slate-200">
              <td className="px-1.5 py-1 font-medium">{grade.label}</td>
              <td className="px-1.5 py-1 text-right">{grade.classCount}</td>
              <td className="px-1.5 py-1 text-right">{grade.summary.eligible}</td>
              <td className="px-1.5 py-1 text-right text-emerald-800">{grade.summary.flowApproved}</td>
              <td className="px-1.5 py-1 text-right text-amber-800">{grade.gradeLevel === 3 ? "—" : grade.summary.partialProgression}</td>
              <td className="px-1.5 py-1 text-right text-violet-800">{grade.summary.conditionalApproval}</td>
              <td className="px-1.5 py-1 text-right text-orange-800">{grade.summary.pendingDecision}</td>
              <td className="px-1.5 py-1 text-right text-rose-800">{grade.summary.notApproved}</td>
              <td className="px-1.5 py-1 text-right font-semibold text-sky-900">{grade.summary.flowRate === null ? "—" : `${grade.summary.flowRate.toLocaleString("pt-BR")}%`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function FlowOutsideApprovalTable({ students }: { students: ClosingPrintStudent[] }) {
  if (!students.length) return <p className="mt-2 text-xs italic text-slate-500">Nenhum estudante nesta lista.</p>;
  return (
    <table className="mt-2 w-full border-collapse text-[10px] leading-snug">
      <thead>
        <tr className="border-b border-rose-200 bg-rose-50 text-left">
          <th className="px-1.5 py-1">Turma</th>
          <th className="px-1.5 py-1">Estudante</th>
          <th className="px-1.5 py-1">Decisão</th>
          <th className="px-1.5 py-1">Reprovadas</th>
        </tr>
      </thead>
      <tbody>
        {[...students].sort(byClassThenName).map((student) => (
          <tr key={student.enrollmentId} className="print-avoid-break border-b border-slate-200 align-top">
            <td className="px-1.5 py-1 font-medium">{student.className}</td>
            <td className="px-1.5 py-1 font-medium">{student.name}<span className="block text-[9px] font-normal text-slate-500">{student.enrollmentNumber}</span></td>
            <td className="px-1.5 py-1">
              <strong className="text-rose-800">{closingStatusLabel(student.evaluation.status, student.evaluation.gradeLevel)}</strong>
              {student.evaluation.isManualOverride && <span className="block text-[9px] text-slate-500">decisão manual</span>}
            </td>
            <td className="px-1.5 py-1">{names(student.evaluation.failedSubjects)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function disclosureSituation(student: ClosingPrintStudent) {
  const status = student.evaluation.status;
  if (status === "approved") return { label: "Aprovado", subjects: [] as string[], tone: "bg-emerald-100 text-emerald-800" };
  if (status === "partial_progression") {
    return {
      label: "Aprovado com progressão parcial",
      subjects: student.evaluation.failedSubjects.map((subject) => shortSubjectName(subject.subjectName)),
      tone: "bg-amber-100 text-amber-900",
    };
  }
  if (status === "conditional_approval" || status === "pending_decision") {
    return { label: "Procurar a coordenação", subjects: [] as string[], tone: "bg-violet-100 text-violet-900" };
  }
  return {
    label: "Reprovado",
    subjects: student.evaluation.failedSubjects.map((subject) => shortSubjectName(subject.subjectName)),
    tone: "bg-rose-100 text-rose-800",
  };
}

function StudentDisclosureTable({ students }: { students: ClosingPrintStudent[] }) {
  const rows = students
    .filter((student) => student.evaluation.status !== "transferred")
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  if (!rows.length) return <p className="mt-2 text-xs italic text-slate-500">Nenhum estudante nesta turma.</p>;
  return (
    <table className="mt-2 w-full border-collapse text-[10px] leading-snug">
      <thead>
        <tr className="border-b border-slate-400 bg-slate-50 text-left">
          <th className="px-1.5 py-1">Aluno</th>
          <th className="px-1.5 py-1">Situação</th>
          <th className="px-1.5 py-1">Disciplinas</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((student) => {
          const situation = disclosureSituation(student);
          return (
            <tr key={student.enrollmentId} className="print-avoid-break border-b border-slate-200 align-top">
              <td className="px-1.5 py-1 font-medium">{student.name}</td>
              <td className="px-1.5 py-1">
                <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${situation.tone}`}>{situation.label}</span>
              </td>
              <td className="px-1.5 py-1">{situation.subjects.length ? situation.subjects.join(", ") : "—"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function StudentDecisionTable({ students, showNotes = false }: { students: ClosingPrintStudent[]; showNotes?: boolean }) {
  if (!students.length) return <p className="mt-2 text-xs italic text-slate-500">Nenhum estudante nesta lista.</p>;
  return (
    <table className="mt-2 w-full border-collapse text-[10px] leading-snug">
      <thead>
        <tr className="border-b border-slate-400 text-left">
          <th className="px-1.5 py-1">Estudante</th>
          <th className="px-1.5 py-1">Decisão</th>
          <th className="px-1.5 py-1">Reprovadas</th>
          <th className="px-1.5 py-1">Provas pendentes</th>
          <th className="px-1.5 py-1">Aprovadas pelo conselho</th>
          {showNotes && <th className="px-1.5 py-1">Observações</th>}
        </tr>
      </thead>
      <tbody>
        {[...students].sort(byStatus).map((student) => (
          <tr key={student.enrollmentId} className="print-avoid-break border-b border-slate-200 align-top">
            <td className="px-1.5 py-1 font-medium">{student.name}<span className="block text-[9px] font-normal text-slate-500">{student.enrollmentNumber}</span></td>
            <td className="px-1.5 py-1">
              <strong>{closingStatusLabel(student.evaluation.status, student.evaluation.gradeLevel)}</strong>
              {student.evaluation.isManualOverride && <span className="block text-[9px] text-slate-500">decisão manual</span>}
            </td>
            <td className="px-1.5 py-1">{names(student.evaluation.failedSubjects)}</td>
            <td className="px-1.5 py-1">{names(student.evaluation.pendingExamSubjects)}</td>
            <td className="px-1.5 py-1">{names(student.evaluation.approvedByDecisionSubjects)}</td>
            {showNotes && <td className="whitespace-pre-wrap px-1.5 py-1">{student.nextYearNotes || "—"}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function groupByClass(data: ClosingPrintData, students: ClosingPrintStudent[]) {
  return data.classes
    .map((item) => ({ item, students: students.filter((student) => student.classId === item.id) }))
    .filter((group) => group.students.length > 0 || data.classes.length === 1);
}

export type ClosingAdjustmentsGroupBy = "class" | "subject" | "teacher";

type ClosingAdjustmentRow = {
  key: string;
  studentName: string;
  classId: string;
  className: string;
  officialCode: string;
  subjectId: string;
  subjectName: string;
  teacherName: string | null;
  accumulatedPoints: number;
  decision: "approved" | "failed" | "pending_exam";
};

function decisionLabel(decision: ClosingAdjustmentRow["decision"]) {
  if (decision === "approved") return "Aprovado";
  if (decision === "failed") return "Reprovado";
  return "Prova pendente";
}

function ClosingAdjustmentsReport({ data, groupBy }: { data: ClosingPrintData; groupBy: ClosingAdjustmentsGroupBy }) {
  const classById = new Map(data.classes.map((item) => [item.id, item]));
  const rows: ClosingAdjustmentRow[] = data.students.flatMap((student) =>
    (student.evaluation.subjects ?? [])
      .filter((subject) => subject.decision !== null)
      .map((subject) => ({
        key: `${student.enrollmentId}-${subject.subjectId}`,
        studentName: student.name,
        classId: student.classId,
        className: student.className,
        officialCode: classById.get(student.classId)?.official_code ?? "",
        subjectId: subject.subjectId,
        subjectName: subject.subjectName,
        teacherName: data.subjectTeachers?.[subject.subjectId] ?? null,
        accumulatedPoints: subject.accumulatedPoints,
        decision: subject.decision as ClosingAdjustmentRow["decision"],
      })),
  );

  if (!rows.length) {
    return <p className="mt-5 text-xs italic text-slate-500">Nenhuma decisão por disciplina registrada.</p>;
  }

  type Card = { key: string; heading: string; teacherName: string | null; showTeacher?: boolean; rows: ClosingAdjustmentRow[] };
  type Group = { key: string; heading: string; subHeading?: string; cards: Card[] };
  const groups: Group[] = [];

  if (groupBy === "teacher") {
    const byTeacher = new Map<string, Map<string, Card>>();
    for (const row of rows) {
      const teacher = row.teacherName?.trim() || "Professor não informado";
      const cards = byTeacher.get(teacher) ?? new Map<string, Card>();
      const key = `${row.subjectName}-${row.classId}`;
      const card = cards.get(key) ?? {
        key: `${teacher}-${key}`,
        heading: `${row.subjectName} · Turma ${row.className}`,
        teacherName: row.teacherName,
        showTeacher: false,
        rows: [],
      };
      card.rows.push(row);
      cards.set(key, card);
      byTeacher.set(teacher, cards);
    }
    const unknown = "Professor não informado";
    for (const [teacher, cards] of [...byTeacher.entries()].sort(([a], [b]) => Number(a === unknown) - Number(b === unknown) || a.localeCompare(b, "pt-BR"))) {
      groups.push({
        key: `teacher-${teacher}`,
        heading: teacher === unknown ? unknown : `Prof. ${teacher}`,
        cards: [...cards.values()].sort((a, b) => a.heading.localeCompare(b.heading, "pt-BR")),
      });
    }
  } else if (groupBy === "subject") {
    const bySubject = new Map<string, Map<string, Card>>();
    for (const row of rows) {
      const classes = bySubject.get(row.subjectName) ?? new Map<string, Card>();
      const card = classes.get(row.classId) ?? { key: `${row.subjectName}-${row.classId}`, heading: `Turma ${row.className}`, teacherName: row.teacherName, rows: [] };
      card.rows.push(row);
      classes.set(row.classId, card);
      bySubject.set(row.subjectName, classes);
    }
    for (const [subjectName, classes] of [...bySubject.entries()].sort(([a], [b]) => a.localeCompare(b, "pt-BR"))) {
      groups.push({
        key: subjectName,
        heading: subjectName,
        cards: [...classes.values()].sort((a, b) => a.heading.localeCompare(b.heading, "pt-BR")),
      });
    }
  } else {
    const byClass = new Map<string, { className: string; officialCode: string; subjects: Map<string, Card> }>();
    for (const row of rows) {
      const entry = byClass.get(row.classId) ?? { className: row.className, officialCode: row.officialCode, subjects: new Map<string, Card>() };
      const card = entry.subjects.get(row.subjectName) ?? { key: `${row.classId}-${row.subjectName}`, heading: row.subjectName, teacherName: row.teacherName, rows: [] };
      card.rows.push(row);
      entry.subjects.set(row.subjectName, card);
      byClass.set(row.classId, entry);
    }
    for (const [classId, entry] of [...byClass.entries()].sort(([, a], [, b]) => a.className.localeCompare(b.className, "pt-BR"))) {
      groups.push({
        key: classId,
        heading: `Turma ${entry.className}`,
        subHeading: entry.officialCode || undefined,
        cards: [...entry.subjects.values()].sort((a, b) => a.heading.localeCompare(b.heading, "pt-BR")),
      });
    }
  }

  return (
    <div className="mt-5 space-y-6">
      {groups.map((group) => (
        <section key={group.key} className="council-print-section">
          <h2 className="border-b-2 border-slate-400 pb-1.5 font-bold">
            {group.heading}{group.subHeading ? ` (${group.subHeading})` : ""}
          </h2>
          <div className="mt-3 space-y-4">
            {group.cards.map((card) => {
              const sorted = [...card.rows].sort((a, b) => a.studentName.localeCompare(b.studentName, "pt-BR"));
              return (
                <div key={card.key} className="rounded-lg border border-slate-300">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 bg-slate-50 px-3 py-2 text-xs">
                    <div>
                      <strong>{card.heading}</strong>
                      {card.showTeacher !== false && <span className="ml-2 text-slate-600">· {card.teacherName ? `Prof.: ${card.teacherName}` : "Professor não informado"}</span>}
                    </div>
                    <span className="text-[11px] text-slate-600">{sorted.length} {sorted.length === 1 ? "decisão" : "decisões"}</span>
                  </div>
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-[10px] uppercase tracking-wide text-slate-500">
                        <th className="px-3 py-1.5">Estudante</th>
                        <th className="w-24 px-2 py-1.5 text-center">Pontos</th>
                        <th className="w-36 px-3 py-1.5 text-right">Decisão</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sorted.map((row) => (
                        <tr key={row.key} className="print-avoid-break border-b border-slate-100 last:border-0">
                          <td className="px-3 py-1.5 font-medium">{row.studentName}</td>
                          <td className="px-2 py-1.5 text-center tabular-nums">{row.accumulatedPoints.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 })}</td>
                          <td className="px-3 py-1.5 text-right font-medium">{decisionLabel(row.decision)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

export function ClosingCouncilPrintDocument({ data, report, className, adjustmentGroupBy = "class", pageBreakByClass = false }: { data: ClosingPrintData; report: ClosingPrintReport; className?: string; adjustmentGroupBy?: ClosingAdjustmentsGroupBy; pageBreakByClass?: boolean }) {
  const itinerary = data.council.consider_formative_itineraries ? "Itinerários considerados" : "Itinerários sem reprovação";
  const subtitle = `${data.council.school_year} · Conselho final · ${formatDate(data.council.meeting_date)}${className ? ` · Turma ${className}` : ""} · ${statusLabels[data.council.status] ?? data.council.status} · ${itinerary}`;
  const allEvaluations = data.students.map((student) => student.evaluation as ClosingStudentEvaluation);
  const disclosureGroups = report === "disclosure"
    ? groupByClass(data, data.students.filter((student) => student.evaluation.status !== "transferred"))
    : [];
  const breakDisclosureByClass = report === "disclosure" && pageBreakByClass && !className && disclosureGroups.length > 1;
  const disclosureIntro = "Resultado de cada aluno. Quem estiver como Procurar a coordenação deve comparecer à coordenação.";

  return (
    <>
      {!breakDisclosureByClass && <Header title={`${reportTitles[report]}${className ? ` — Turma ${className}` : ""}`} subtitle={subtitle} />}

      {report === "decisions" && (
        <>
          <SummaryRow summary={summarizeClosingCouncil(allEvaluations)} />
          {groupByClass(data, data.students).map(({ item, students }) => (
            <section key={item.id} className="council-print-section mt-5">
              <div className="flex items-end justify-between border-b border-slate-300 pb-1">
                <h2 className="font-bold">Turma {item.display_name}</h2>
                <span className="text-xs text-slate-500">{item.official_code} · {students.length} estudantes</span>
              </div>
              <StudentDecisionTable students={students} showNotes />
              {(item.final_summary || item.next_year_observations) && (
                <div className="mt-2 grid gap-1 text-[10px]">
                  {item.final_summary && <p><strong>Síntese final da turma:</strong> {item.final_summary}</p>}
                  {item.next_year_observations && <p><strong>Observações para o próximo ano:</strong> {item.next_year_observations}</p>}
                </div>
              )}
              {item.participants && item.participants.length > 0 && (
                <p className="mt-1 text-[10px] text-slate-600"><strong>Participantes:</strong> {item.participants.map((participant) => participant.name).join(", ")}</p>
              )}
            </section>
          ))}
        </>
      )}

      {report === "recovery" && (
        <>
          <p className="mb-3 text-xs text-slate-700">
            Estudantes marcados pelo conselho como <strong>Em recuperação</strong>: aprovação condicionada ao comparecimento na escola para realizar a prova pendente, segundo a chamada.
          </p>
          {groupByClass(data, data.students.filter((student) => student.evaluation.status === "conditional_approval")).map(({ item, students }) => (
            <section key={item.id} className="council-print-section mt-5">
              <h2 className="border-b border-slate-300 pb-1 font-bold">Turma {item.display_name} <span className="text-xs font-normal text-slate-500">· {students.length} em recuperação</span></h2>
              {students.length ? (
                <table className="mt-2 w-full border-collapse text-[10px]">
                  <thead><tr className="border-b border-slate-400 text-left"><th className="px-1.5 py-1">Estudante</th><th className="px-1.5 py-1">Matrícula</th><th className="px-1.5 py-1">Provas pendentes</th><th className="w-28 px-1.5 py-1">Compareceu</th></tr></thead>
                  <tbody>
                    {[...students].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")).map((student) => (
                      <tr key={student.enrollmentId} className="print-avoid-break border-b border-slate-200">
                        <td className="px-1.5 py-1.5 font-medium">{student.name}</td>
                        <td className="px-1.5 py-1.5">{student.enrollmentNumber}</td>
                        <td className="px-1.5 py-1.5">{names(student.evaluation.pendingExamSubjects)}</td>
                        <td className="px-1.5 py-1.5">☐</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className="mt-2 text-xs italic text-slate-500">Nenhum estudante em recuperação nesta turma.</p>}
            </section>
          ))}
          {!data.students.some((student) => student.evaluation.status === "conditional_approval") && (
            <p className="text-xs italic text-slate-500">Nenhum estudante foi marcado como em recuperação.</p>
          )}
        </>
      )}

      {report === "flow" && (
        <>
          <SummaryRow summary={summarizeClosingCouncil(allEvaluations)} colored />
          {data.classes.length > 1 && <FlowGradeStats data={data} />}
          <table className="mt-5 w-full border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-slate-400 bg-slate-50 text-left">
                <th className="px-1.5 py-1">Turma</th>
                <th className="px-1.5 py-1 text-right">Elegíveis</th>
                <th className="px-1.5 py-1 text-right">Aprovados no fluxo</th>
                <th className="px-1.5 py-1 text-right">Em recuperação</th>
                <th className="px-1.5 py-1 text-right">Aguardando decisão</th>
                <th className="px-1.5 py-1 text-right">Reprovados</th>
                <th className="px-1.5 py-1 text-right">Fluxo</th>
              </tr>
            </thead>
            <tbody>
              {data.classes.map((item) => {
                const summary = summarizeClosingCouncil(data.students.filter((student) => student.classId === item.id).map((student) => student.evaluation as ClosingStudentEvaluation));
                return (
                  <tr key={item.id} className="border-b border-slate-200">
                    <td className="px-1.5 py-1 font-medium">{item.display_name}</td>
                    <td className="px-1.5 py-1 text-right">{summary.eligible}</td>
                    <td className="px-1.5 py-1 text-right text-emerald-800">{summary.flowApproved}</td>
                    <td className="px-1.5 py-1 text-right text-violet-800">{summary.conditionalApproval}</td>
                    <td className="px-1.5 py-1 text-right text-orange-800">{summary.pendingDecision}</td>
                    <td className="px-1.5 py-1 text-right text-rose-800">{summary.notApproved}</td>
                    <td className="px-1.5 py-1 text-right font-semibold text-sky-900">{summary.flowRate === null ? "—" : `${summary.flowRate.toLocaleString("pt-BR")}%`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-2 text-[10px] text-slate-600">
            Entram como aprovados no fluxo os estudantes aprovados, os aprovados com progressão parcial, quem aguarda decisão e quem está em recuperação. Só reprovação ou desistência ficam fora da aprovação. Transferidos ficam fora da base.
          </p>
          <section className="mt-5">
            <h2 className="border-b border-violet-200 pb-1 font-bold text-violet-950">Estudantes em recuperação</h2>
            <p className="mt-2 rounded border border-violet-200 bg-violet-50 px-2 py-1.5 text-[10px] text-violet-950">
              A aprovação destes estudantes é condicionada a eles irem à escola e/ou realizarem atividades. Enquanto essa condição estiver registrada, eles contam como aprovados no fluxo.
            </p>
            {data.students.some((student) => student.evaluation.status === "conditional_approval") ? (
              <table className="mt-2 w-full border-collapse text-[10px] leading-snug">
                <thead>
                  <tr className="border-b border-violet-200 bg-violet-50 text-left">
                    <th className="px-1.5 py-1">Turma</th>
                    <th className="px-1.5 py-1">Estudante</th>
                    <th className="px-1.5 py-1">Provas pendentes</th>
                  </tr>
                </thead>
                <tbody>
                  {[...data.students]
                    .filter((student) => student.evaluation.status === "conditional_approval")
                    .sort(byClassThenName)
                    .map((student) => (
                      <tr key={student.enrollmentId} className="print-avoid-break border-b border-slate-200 align-top">
                        <td className="px-1.5 py-1 font-medium">{student.className}</td>
                        <td className="px-1.5 py-1 font-medium">{student.name}<span className="block text-[9px] font-normal text-slate-500">{student.enrollmentNumber}</span></td>
                        <td className="px-1.5 py-1">{names(student.evaluation.pendingExamSubjects)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            ) : (
              <p className="mt-2 text-xs italic text-slate-500">Nenhum estudante foi marcado como em recuperação.</p>
            )}
          </section>
          <section className="mt-5">
            <h2 className="border-b border-rose-200 pb-1 font-bold text-rose-950">Estudantes fora da aprovação no fluxo</h2>
            <FlowOutsideApprovalTable students={data.students.filter((student) => student.evaluation.countsInFlowDenominator && !student.evaluation.countsAsFlowApproved)} />
          </section>
        </>
      )}

      {report === "adjustments" && <ClosingAdjustmentsReport data={data} groupBy={adjustmentGroupBy} />}

      {(report === "disclosure" || report === "teachers") && (
        <>
          {!breakDisclosureByClass && (
            <p className="mb-3 text-xs text-slate-700">
              {report === "disclosure"
                ? disclosureIntro
                : "Pendências do conselho final organizadas por turma e disciplina."}
            </p>
          )}
          {report === "disclosure" && disclosureGroups.map(({ item, students }, index) => (
            <div key={item.id} className={breakDisclosureByClass && index > 0 ? "print-break-before mt-10 print:mt-0" : ""}>
              {breakDisclosureByClass && (
                <>
                  <Header
                    title={`${reportTitles.disclosure} — Turma ${item.display_name}`}
                    subtitle={`${data.council.school_year} · Conselho final · ${formatDate(data.council.meeting_date)} · Turma ${item.display_name} · ${statusLabels[data.council.status] ?? data.council.status} · ${itinerary}`}
                  />
                  <p className="mb-3 text-xs text-slate-700">{disclosureIntro}</p>
                </>
              )}
              <section className={breakDisclosureByClass ? "council-print-section" : "council-print-section mt-5"}>
                {!breakDisclosureByClass && <h2 className="border-b border-slate-300 pb-1 font-bold">Turma {item.display_name}</h2>}
                <StudentDisclosureTable students={students} />
              </section>
              {breakDisclosureByClass && <p className="mt-8 border-t border-slate-300 pt-2 text-[10px] text-slate-500">Documento gerado pelo Felix Hub.</p>}
            </div>
          ))}
          {report === "teachers" && groupByClass(data, data.students).map(({ item, students }) => {
            const subjects = new Map<string, { name: string; pending: string[]; failed: string[] }>();
            for (const student of students) {
              if (student.evaluation.status === "transferred") continue;
              for (const subject of student.evaluation.pendingExamSubjects) {
                const entry = subjects.get(subject.subjectId) ?? { name: subject.subjectName, pending: [], failed: [] };
                entry.pending.push(student.name);
                subjects.set(subject.subjectId, entry);
              }
              for (const subject of student.evaluation.failedSubjects) {
                const entry = subjects.get(subject.subjectId) ?? { name: subject.subjectName, pending: [], failed: [] };
                entry.failed.push(student.name);
                subjects.set(subject.subjectId, entry);
              }
            }
            const rows = [...subjects.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name, "pt-BR"));
            return (
              <section key={item.id} className="council-print-section mt-5">
                <h2 className="border-b border-slate-300 pb-1 font-bold">Turma {item.display_name}</h2>
                {rows.length ? (
                  <table className="mt-2 w-full border-collapse text-[10px]">
                    <thead><tr className="border-b border-slate-400 text-left"><th className="px-1.5 py-1">Disciplina</th><th className="px-1.5 py-1">Professor</th><th className="px-1.5 py-1">Prova pendente</th><th className="px-1.5 py-1">Reprovados</th></tr></thead>
                    <tbody>
                      {rows.map(([subjectId, subject]) => (
                        <tr key={subjectId} className="print-avoid-break border-b border-slate-200 align-top">
                          <td className="px-1.5 py-1 font-medium">{subject.name}</td>
                          <td className="px-1.5 py-1">{data.subjectTeachers?.[subjectId] || "—"}</td>
                          <td className="px-1.5 py-1">{subject.pending.length ? `${subject.pending.sort((a, b) => a.localeCompare(b, "pt-BR")).join(", ")}` : "—"}</td>
                          <td className="px-1.5 py-1">{subject.failed.length ? subject.failed.sort((a, b) => a.localeCompare(b, "pt-BR")).join(", ") : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : <p className="mt-2 text-xs italic text-slate-500">Nenhuma pendência nesta turma.</p>}
              </section>
            );
          })}
        </>
      )}

      {!breakDisclosureByClass && <p className="mt-8 border-t border-slate-300 pt-2 text-[10px] text-slate-500">Documento gerado pelo Felix Hub.</p>}
    </>
  );
}

type OverviewLike = {
  council: ClosingPrintData["council"];
  classes: ClosingPrintData["classes"];
  subjectTeachers?: Record<string, string | null>;
  studentDetails: Array<{
    enrollmentId: string;
    name: string;
    enrollmentNumber: string;
    classId: string;
    className: string;
    attendanceRate: number | null;
    nextYearNotes?: string | null;
    closingEvaluation?: ClosingPrintStudent["evaluation"] | null;
  }>;
};

export function closingPrintDataFromOverview(data: OverviewLike): ClosingPrintData {
  return {
    council: data.council,
    classes: data.classes,
    subjectTeachers: data.subjectTeachers,
    students: data.studentDetails.flatMap((student) => student.closingEvaluation ? [{
      enrollmentId: student.enrollmentId,
      name: student.name,
      enrollmentNumber: student.enrollmentNumber,
      classId: student.classId,
      className: student.className,
      attendanceRate: student.attendanceRate,
      nextYearNotes: student.nextYearNotes,
      evaluation: student.closingEvaluation,
    }] : []),
  };
}

export function closingPrintDataFromWorkspace(data: ClassWorkspaceData): ClosingPrintData {
  const gradeLevel = (data.class.grade_level ?? null) as 1 | 2 | 3 | null;
  return {
    council: data.council,
    classes: [{
      id: data.class.id,
      display_name: data.class.display_name,
      official_code: data.class.official_code,
      grade_level: data.class.grade_level ?? null,
      final_summary: data.class.final_summary,
      next_year_observations: data.class.next_year_observations,
      participants: data.participants,
    }],
    subjectTeachers: Object.fromEntries(data.subjects.map((subject) => [subject.id, subject.teacher_name])),
    students: data.students.map((student) => ({
      enrollmentId: student.enrollmentId,
      name: student.name,
      enrollmentNumber: student.enrollmentNumber,
      classId: data.class.id,
      className: data.class.display_name,
      attendanceRate: student.attendanceRate,
      nextYearNotes: student.nextYearNotes,
      evaluation: evaluateClosingStudent(closingEvaluationInput(student, gradeLevel), {
        considerFormativeItineraries: Boolean(data.council.consider_formative_itineraries),
      }),
    })),
  };
}
