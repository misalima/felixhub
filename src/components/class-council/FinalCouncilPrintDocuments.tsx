"use client";

import Image from "next/image";
import { SCHOOL_LOCATION, SCHOOL_NAME } from "@/constants/main/school";
import {
  calculateSuggestedTermAdjustment,
  evaluateFinalStudent,
  finalStatusLabel,
  HARD_FINAL_EXAM_THRESHOLD,
  summarizeFinalCouncil,
  type FinalFlowMetrics,
  type FinalFlowReportData,
  type PublicDisclosureRow,
  type TeacherDisclosureStudentRow,
  type TeacherDisclosureSubjectGroup,
  type TermGradeMap,
} from "@/lib/class-council/finalCouncil";
import { classStatusLabel, shortSubjectName, subjectAbbreviation } from "@/lib/class-council/presentation";
import type { ClassWorkspaceData, FinalCouncilSummary, FinalStudentEvaluation } from "@/types/class-council";

export type GradeAdjustmentReportItem = {
  classId: string;
  className: string;
  officialCode: string;
  subjectId: string;
  subjectName: string;
  teacherName: string | null;
  enrollmentId: string;
  studentName: string;
  enrollmentNumber: string;
  adjustmentSource: "manual" | "itinerary" | "allow_final_exam";
  accumulatedPoints: number;
  annualAverage: number | null;
  termGrades?: TermGradeMap;
  fourthTermGrade?: number | null;
  missingPoints: number;
};

export type FinalCouncilGeneralPrintData = {
  council: {
    id: string;
    school_year: number;
    term: number;
    council_kind?: string | null;
    meeting_date: string;
    status: string;
    consider_formative_itineraries?: boolean;
    flow_target_rate?: number | null;
  };
  classes: Array<{
    id: string;
    official_code: string;
    display_name: string;
    grade_level?: 1 | 2 | 3 | null;
    status: string;
    studentCount?: number;
    finalSummary?: FinalCouncilSummary | null;
    final_summary?: string | null;
    next_year_observations?: string | null;
    participants: Array<{ name: string; role_or_subject: string | null }>;
  }>;
  finalSummary?: FinalCouncilSummary | null;
  gradeAdjustmentItems?: GradeAdjustmentReportItem[];
  subjectTeachers?: Record<string, string | null>;
  studentDetails?: Array<{
    enrollmentId: string;
    name: string;
    enrollmentNumber: string;
    classId: string;
    className: string;
    gradeLevel?: 1 | 2 | 3 | null;
    attendanceRate: number | null;
    nextYearNotes?: string | null;
    finalEvaluation?: FinalStudentEvaluation | null;
  }>;
};

const councilStatusLabels: Record<string, string> = {
  draft: "Rascunho",
  preparation: "Preparação",
  in_progress: "Em andamento",
  completed: "Concluído",
  reopened: "Reaberto",
};

function formatDate(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString("pt-BR");
}

function formatNum(value: number | null, minDigits = 1, maxDigits = 2) {
  if (value === null) return "-";
  return value.toLocaleString("pt-BR", { minimumFractionDigits: minDigits, maximumFractionDigits: maxDigits });
}

function PrintHeader({ title, subtitle }: { title: string; subtitle: string }) {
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

function Metric({ value, label }: { value: number | string; label: string }) {
  return (
    <div className="council-print-card print-avoid-break rounded-lg border border-slate-300 p-3">
      <p className="text-xl font-bold">{value}</p>
      <p className="text-[11px] text-slate-600">{label}</p>
    </div>
  );
}

function PendingSubjectsDetail({
  evaluation,
  attendanceRate,
}: {
  evaluation: FinalStudentEvaluation;
  attendanceRate?: number | null;
}) {
  if (evaluation.status === "dropout") {
    return <span className="text-slate-600">Desistente</span>;
  }

  if (evaluation.status === "failed_attendance") {
    const confirmedCount = evaluation.finalExamSubjects.length + evaluation.failedSubjects.length;
    return (
      <div className="space-y-0.5 text-[11px] leading-snug">
        <p className="font-medium text-rose-900">
          {attendanceRate !== null && attendanceRate !== undefined
            ? `Frequência anual: ${attendanceRate.toLocaleString("pt-BR")}% (< 75%)`
            : "Frequência anual abaixo de 75%"}
        </p>
        {confirmedCount > 0 && (
          <p className="text-[10px] text-slate-500">
            Também possui {confirmedCount} {confirmedCount === 1 ? "disciplina pendente" : "disciplinas pendentes"} por nota
          </p>
        )}
      </div>
    );
  }

  const hasFinal = evaluation.finalExamSubjects.length > 0;
  const hasFailed = evaluation.failedSubjects.length > 0;
  const hasNoResult = evaluation.noResultSubjects.length > 0;

  if (!hasFinal && !hasFailed && !hasNoResult) {
    return <span className="text-slate-400">—</span>;
  }

  return (
    <div className="space-y-1 text-[11px] leading-snug">
      {hasFinal && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="font-semibold text-amber-900">Final:</span>
          {evaluation.finalExamSubjects.map((subject) => (
            <span
              key={subject.subjectId}
              className="inline-flex items-center gap-0.5 rounded border border-amber-300 bg-amber-50 px-1.5 py-0 text-[10px] text-amber-950"
            >
              <span>{subjectAbbreviation(subject.subjectName)}</span>
              {subject.requiredFinalExamGrade !== null && (
                <strong className="tabular-nums">{formatNum(subject.requiredFinalExamGrade, 1)}</strong>
              )}
            </span>
          ))}
        </div>
      )}
      {hasFailed && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="font-semibold text-rose-900">Sem final:</span>
          {evaluation.failedSubjects.map((subject) => (
            <span
              key={subject.subjectId}
              className="inline-flex items-center rounded border border-rose-300 bg-rose-50 px-1.5 py-0 text-[10px] font-medium text-rose-900"
            >
              {subjectAbbreviation(subject.subjectName)}
            </span>
          ))}
        </div>
      )}
      {hasNoResult && (
        <p className="text-[10px] text-slate-500">
          Aguardando 4º bim.:{" "}
          {evaluation.noResultSubjects.map((subject) => subjectAbbreviation(subject.subjectName)).join(", ")}
        </p>
      )}
    </div>
  );
}

function sortFailedForReport<T extends { name: string; evaluation: FinalStudentEvaluation }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const defDiff = Number(b.evaluation.certainty === "defined") - Number(a.evaluation.certainty === "defined");
    if (defDiff !== 0) return defDiff;
    return a.name.localeCompare(b.name, "pt-BR");
  });
}

export function FinalCouncilGeneralPrintDocument({ data }: { data: FinalCouncilGeneralPrintData }) {
  const summary = data.finalSummary;
  const students = data.studentDetails ?? [];
  const studentsByClass = new Map<string, typeof students>();
  for (const student of students) {
    const list = studentsByClass.get(student.classId) ?? [];
    list.push(student);
    studentsByClass.set(student.classId, list);
  }
  const hasAnyNoResult = Boolean(summary && summary.noResult > 0);
  const itineraryNote = data.council.consider_formative_itineraries
    ? "Itinerários formativos considerados na reprovação"
    : "Itinerários formativos não reprovam (marcados para ajuste)";

  return (
    <>
      <PrintHeader
        title="Relatório de Decisões — Conselho de Classe Final"
        subtitle={`${data.council.school_year} · 4º bimestre · ${formatDate(data.council.meeting_date)} · ${councilStatusLabels[data.council.status] ?? data.council.status} · ${itineraryNote}`}
      />

      {summary && (
        <section className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          <Metric value={summary.approved} label={`Aprovados (${summary.approvedWithAdjustment} c/ ajuste)`} />
          <Metric value={summary.partialProgression} label="Progressão Parcial" />
          <Metric
            value={summary.totalFailed}
            label={summary.failedUndefined > 0 ? `Reprovados (${summary.failedDefined} def. · ${summary.failedUndefined} final)` : `Reprovados (${summary.dropout} desist.)`}
          />
          {hasAnyNoResult ? (
            <Metric value={summary.noResult} label="Sem resultado (4º bim.)" />
          ) : (
            <Metric value={summary.transferred} label="Transferidos (fora do fluxo)" />
          )}
          <Metric value={summary.inFinalExam} label="Estudantes na final" />
          <Metric value={summary.totalAdjustments} label="Ajustes de nota" />
          <Metric
            value={summary.flowRate === null ? "-" : `${summary.flowRate.toLocaleString("pt-BR")}%`}
            label={summary.targetRate !== null ? `Fluxo (${summary.flowApproved}/${summary.eligible} · meta ${summary.targetRate.toLocaleString("pt-BR")}%)` : `Fluxo (${summary.flowApproved}/${summary.eligible})`}
          />
          <Metric value={summary.total} label={summary.transferred > 0 ? `Total (${summary.transferred} transf.)` : "Total de estudantes"} />
        </section>
      )}

      <section className="council-print-section mt-6">
        <h2 className="border-b border-slate-300 pb-2 font-bold">Resumo por turma</h2>
        <table className="mt-2 w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-400 bg-slate-50 text-left">
              <th className="px-2 py-1.5">Turma</th>
              <th className="px-2 py-1.5 text-center">Status</th>
              <th className="px-2 py-1.5 text-center">Aprov.</th>
              <th className="px-2 py-1.5 text-center">Prog. Parcial</th>
              <th className="px-2 py-1.5 text-center">Reprov.</th>
              {hasAnyNoResult && <th className="px-2 py-1.5 text-center">Sem result.</th>}
              <th className="px-2 py-1.5 text-center">Na final</th>
              <th className="px-2 py-1.5 text-center">Ajustes</th>
              <th className="px-2 py-1.5 text-right">Fluxo</th>
            </tr>
          </thead>
          <tbody>
            {data.classes.map((item) => (
              <tr key={item.id} className="border-b border-slate-200">
                <td className="px-2 py-1.5 font-semibold">{item.display_name} <span className="font-normal text-slate-500">({item.official_code})</span></td>
                <td className="px-2 py-1.5 text-center">{classStatusLabel(item.status)}</td>
                <td className="px-2 py-1.5 text-center tabular-nums">{item.finalSummary?.approved ?? 0}</td>
                <td className="px-2 py-1.5 text-center tabular-nums">{item.grade_level === 3 ? "-" : (item.finalSummary?.partialProgression ?? 0)}</td>
                <td className="px-2 py-1.5 text-center tabular-nums">
                  {item.finalSummary?.totalFailed ?? 0}
                  {item.finalSummary && item.finalSummary.failedUndefined > 0 ? (
                    <span className="ml-1 text-[10px] text-slate-500">({item.finalSummary.failedDefined} def.)</span>
                  ) : null}
                </td>
                {hasAnyNoResult && <td className="px-2 py-1.5 text-center tabular-nums text-slate-600">{item.finalSummary?.noResult ?? 0}</td>}
                <td className="px-2 py-1.5 text-center tabular-nums">{item.finalSummary?.inFinalExam ?? 0}</td>
                <td className="px-2 py-1.5 text-center tabular-nums">{item.finalSummary?.totalAdjustments ?? 0}</td>
                <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{item.finalSummary?.flowRate !== null && item.finalSummary?.flowRate !== undefined ? `${item.finalSummary.flowRate.toLocaleString("pt-BR")}%` : "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="council-print-section mt-7 space-y-5">
        <h2 className="border-b border-slate-300 pb-2 font-bold">Decisões por turma</h2>
        {data.classes.map((item) => {
          const classStudents = (studentsByClass.get(item.id) ?? []).filter((s) => s.finalEvaluation);
          const approved = classStudents
            .filter((s) => s.finalEvaluation!.status === "approved")
            .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
          const partial = classStudents
            .filter((s) => s.finalEvaluation!.status === "partial_progression")
            .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
          const failed = sortFailedForReport(
            classStudents
              .filter((s) => s.finalEvaluation!.countsAsFailed)
              .map((s) => ({ ...s, evaluation: s.finalEvaluation! })),
          );
          const noResultCount = classStudents.filter((s) => s.finalEvaluation!.status === "no_result").length;
          const withNextYear = classStudents.filter((s) => s.nextYearNotes?.trim());

          return (
            <div key={item.id} className="council-print-card rounded-lg border border-slate-300 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-2.5">
                <div>
                  <h3 className="text-sm font-bold">Turma {item.display_name} <span className="font-normal text-slate-500">· {item.official_code}</span></h3>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                    <span><strong className="text-emerald-800">{approved.length}</strong> aprov.</span>
                    {item.grade_level !== 3 && <span><strong className="text-amber-800">{partial.length}</strong> PP</span>}
                    <span>
                      <strong className="text-rose-800">{failed.length}</strong> reprov.
                      {item.finalSummary && item.finalSummary.failedUndefined > 0 ? ` (${item.finalSummary.failedDefined} def.)` : ""}
                    </span>
                    {noResultCount > 0 && <span><strong>{noResultCount}</strong> sem result.</span>}
                    <span>Fluxo <strong className="text-slate-900">{item.finalSummary?.flowRate !== null && item.finalSummary?.flowRate !== undefined ? `${item.finalSummary.flowRate.toLocaleString("pt-BR")}%` : "-"}</strong></span>
                  </div>
                </div>
                <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">{classStatusLabel(item.status)}</span>
              </div>

              {(item.final_summary || item.next_year_observations) && (
                <div className="mt-2.5 grid gap-2 rounded border border-slate-200 bg-slate-50/70 p-2.5 text-xs sm:grid-cols-2">
                  {item.final_summary && <div><strong className="block text-[11px] uppercase tracking-wide text-slate-500">Síntese final</strong><p className="mt-0.5 whitespace-pre-wrap text-slate-700">{item.final_summary}</p></div>}
                  {item.next_year_observations && <div><strong className="block text-[11px] uppercase tracking-wide text-slate-500">Observações para o próximo ano</strong><p className="mt-0.5 whitespace-pre-wrap text-slate-700">{item.next_year_observations}</p></div>}
                </div>
              )}

              <div className="mt-3 space-y-4 text-xs">
                {approved.length > 0 && (
                  <div>
                    <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-emerald-900">Aprovados ({approved.length})</p>
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-300 bg-emerald-50/60 text-left text-[11px] text-slate-600">
                          <th className="px-2 py-1">Estudante</th>
                          <th className="w-[160px] px-2 py-1 text-right">Condição</th>
                        </tr>
                      </thead>
                      <tbody>
                        {approved.map((s) => (
                          <tr key={s.enrollmentId} className="border-b border-slate-100 last:border-0">
                            <td className="px-2 py-1 font-medium text-slate-900">{s.name}</td>
                            <td className="px-2 py-1 text-right text-[11px] text-slate-600">
                              {s.finalEvaluation!.approvedWithAdjustment
                                ? `Com ajuste (${s.finalEvaluation!.adjustmentSubjects.length})`
                                : "Direto"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {item.grade_level !== 3 && partial.length > 0 && (
                  <div>
                    <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-amber-900">Progressão Parcial ({partial.length})</p>
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-300 bg-amber-50/60 text-left text-[11px] text-slate-600">
                          <th className="w-[34%] px-2 py-1">Estudante</th>
                          <th className="w-[18%] px-2 py-1">Situação</th>
                          <th className="px-2 py-1">Pendências</th>
                        </tr>
                      </thead>
                      <tbody>
                        {partial.map((s) => (
                          <tr key={s.enrollmentId} className="border-b border-slate-100 align-top last:border-0">
                            <td className="px-2 py-1.5 font-medium text-slate-900">{s.name}</td>
                            <td className="px-2 py-1.5 text-[11px] text-slate-600">
                              {s.finalEvaluation!.certainty === "undefined" ? "Indefinido (final)" : "Definido"}
                            </td>
                            <td className="px-2 py-1.5">
                              <PendingSubjectsDetail evaluation={s.finalEvaluation!} attendanceRate={s.attendanceRate} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {failed.length > 0 && (
                  <div>
                    <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-rose-900">Reprovados e desistentes ({failed.length})</p>
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-300 bg-rose-50/60 text-left text-[11px] text-slate-600">
                          <th className="w-[34%] px-2 py-1">Estudante</th>
                          <th className="w-[22%] px-2 py-1">Resultado</th>
                          <th className="px-2 py-1">Detalhamento</th>
                        </tr>
                      </thead>
                      <tbody>
                        {failed.map((s) => (
                          <tr key={s.enrollmentId} className="border-b border-slate-100 align-top last:border-0">
                            <td className="px-2 py-1.5 font-medium text-slate-900">{s.name}</td>
                            <td className="px-2 py-1.5">
                              <p className="font-medium text-slate-900">{finalStatusLabel(s.evaluation.status, s.gradeLevel)}</p>
                              <p className={`text-[10px] ${s.evaluation.certainty === "undefined" ? "text-amber-800" : "text-slate-500"}`}>
                                {s.evaluation.certainty === "undefined" ? "Indefinido · na final" : "Definido"}
                              </p>
                            </td>
                            <td className="px-2 py-1.5">
                              <PendingSubjectsDetail evaluation={s.evaluation} attendanceRate={s.attendanceRate} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {approved.length === 0 && partial.length === 0 && failed.length === 0 && (
                  <p className="text-xs italic text-slate-500">
                    {noResultCount > 0
                      ? `Todos os ${noResultCount} estudantes desta turma aguardam lançamento de notas do 4º bimestre.`
                      : "Nenhum estudante com resultado fechado nesta turma."}
                  </p>
                )}

                {withNextYear.length > 0 && (
                  <div className="border-t border-slate-200 pt-2.5">
                    <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-slate-600">Observações individuais para o próximo ano</p>
                    <table className="w-full border-collapse text-xs">
                      <tbody>
                        {withNextYear.map((s) => (
                          <tr key={s.enrollmentId} className="border-b border-slate-100 align-top last:border-0">
                            <td className="w-[34%] px-2 py-1 font-medium text-slate-900">{s.name}</td>
                            <td className="px-2 py-1 whitespace-pre-wrap text-slate-700">{s.nextYearNotes}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </section>

      <p className="mt-8 border-t border-slate-300 pt-2 text-[10px] text-slate-500">Documento gerado pelo Felix Hub.</p>
    </>
  );
}

export function FinalCouncilClassPrintDocument({ data }: { data: ClassWorkspaceData }) {
  const considerItineraries = Boolean(data.council.consider_formative_itineraries);
  const gradeLevel = data.class.grade_level ?? null;
  const isThirdGrade = gradeLevel === 3;

  const evaluated = data.students
    .map((student) => ({
      student,
      evaluation: evaluateFinalStudent({
        gradeLevel,
        attendanceRate: student.attendanceRate,
        enrollmentStatus: student.enrollmentStatus,
        attendanceSituation: student.attendanceSituation,
        finalResultOverride: student.finalResultOverride ?? null,
        manualAdjustmentSubjectIds: student.gradeAdjustmentSubjectIds ?? [],
        manualAllowFinalExamSubjectIds: student.allowFinalExamSubjectIds ?? [],
        results: student.results.map((item) => ({
          subjectId: item.subject_id,
          subjectName: item.subjectName,
          term: item.term,
          grade: item.grade,
          gradeMarker: item.grade_marker,
        })),
      }, { considerFormativeItineraries: considerItineraries }),
    }))
    .sort((a, b) => a.student.name.localeCompare(b.student.name, "pt-BR"));

  const summary = summarizeFinalCouncil(evaluated.map((item) => item.evaluation), data.council.flow_target_rate ?? null);
  const approved = evaluated.filter((item) => item.evaluation.status === "approved");
  const partial = evaluated.filter((item) => item.evaluation.status === "partial_progression");
  const failed = sortFailedForReport(
    evaluated
      .filter((item) => item.evaluation.countsAsFailed)
      .map((item) => ({ ...item, name: item.student.name })),
  );
  const noResult = evaluated.filter((item) => item.evaluation.status === "no_result");
  const transferred = evaluated.filter((item) => item.evaluation.status === "transferred");
  const nextYearNotes = evaluated.filter((item) => item.student.nextYearNotes?.trim());

  const itineraryNote = considerItineraries
    ? "Itinerários formativos considerados"
    : "Itinerários formativos não reprovam (ajuste automático)";

  return (
    <>
      <PrintHeader
        title={`Decisões do Conselho Final — Turma ${data.class.display_name}`}
        subtitle={`${data.council.school_year} · 4º bimestre · ${formatDate(data.council.meeting_date)} · ${data.class.official_code} · ${itineraryNote}`}
      />

      <section className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        <Metric value={summary.approved} label={`Aprovados (${summary.approvedWithAdjustment} aj.)`} />
        {!isThirdGrade && <Metric value={summary.partialProgression} label="Prog. Parcial" />}
        <Metric value={summary.totalFailed} label="Reprovados" />
        <Metric value={summary.inFinalExam} label="Na final" />
        <Metric value={summary.totalAdjustments} label="Ajustes de nota" />
        <Metric value={summary.flowRate === null ? "-" : `${summary.flowRate.toLocaleString("pt-BR")}%`} label={summary.targetRate !== null ? `Fluxo (meta ${summary.targetRate}%)` : "Fluxo"} />
      </section>

      <section className="council-print-section print-avoid-break mt-6">
        <h2 className="border-b border-slate-300 pb-2 font-bold">Participantes e professores</h2>
        <p className="mt-2 text-xs text-slate-700">
          {data.participants.length
            ? data.participants.map((p) => `${p.name}${p.role_or_subject ? ` (${p.role_or_subject})` : ""}`).join(" · ")
            : "Nenhum participante registrado."}
        </p>
      </section>

      {(data.class.final_summary || data.class.next_year_observations) && (
        <section className="council-print-section print-avoid-break mt-5">
          <h2 className="border-b border-slate-300 pb-2 font-bold">Fechamento da turma</h2>
          <dl className="mt-2 grid gap-3 text-xs sm:grid-cols-2">
            {data.class.final_summary && (
              <div><dt className="font-semibold">Síntese final</dt><dd className="mt-1 whitespace-pre-wrap text-slate-700">{data.class.final_summary}</dd></div>
            )}
            {data.class.next_year_observations && (
              <div><dt className="font-semibold">Observações para o próximo ano</dt><dd className="mt-1 whitespace-pre-wrap text-slate-700">{data.class.next_year_observations}</dd></div>
            )}
          </dl>
        </section>
      )}

      <section className="council-print-section mt-6">
        <h2 className="border-b border-slate-300 pb-2 font-bold">Aprovados ({approved.length})</h2>
        {approved.length ? (
          <table className="mt-2 w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-400 bg-slate-50 text-left">
                <th className="px-2 py-1">Estudante</th>
                <th className="px-2 py-1">Matrícula</th>
                <th className="px-2 py-1">Situação</th>
                <th className="px-2 py-1">Disciplinas para ajuste</th>
              </tr>
            </thead>
            <tbody>
              {approved.map(({ student, evaluation }) => (
                <tr key={student.enrollmentId} className="border-b border-slate-200">
                  <td className="px-2 py-1 font-medium">{student.name}</td>
                  <td className="px-2 py-1 text-slate-600">{student.enrollmentNumber}</td>
                  <td className="px-2 py-1">{evaluation.approvedWithAdjustment ? "Aprovado com ajuste" : "Aprovado direto"}</td>
                  <td className="px-2 py-1 text-slate-700">
                    {evaluation.adjustmentSubjects.length
                      ? evaluation.adjustmentSubjects.map((s) => `${shortSubjectName(s.subjectName)} (+${formatNum(s.missingPoints, 1)})`).join(" · ")
                      : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="mt-2 text-xs italic text-slate-500">Nenhum estudante aprovado nesta turma.</p>
        )}
      </section>

      {!isThirdGrade && (
        <section className="council-print-section mt-6">
          <h2 className="border-b border-slate-300 pb-2 font-bold">Progressão Parcial ({partial.length})</h2>
          {partial.length ? (
            <table className="mt-2 w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-400 bg-slate-50 text-left">
                  <th className="px-2 py-1">Estudante</th>
                  <th className="px-2 py-1">Status</th>
                  <th className="px-2 py-1">Disciplinas em progressão / final</th>
                </tr>
              </thead>
              <tbody>
                {partial.map(({ student, evaluation }) => (
                  <tr key={student.enrollmentId} className="border-b border-slate-200 align-top">
                    <td className="px-2 py-1.5 font-medium">{student.name}</td>
                    <td className="px-2 py-1.5">{evaluation.certainty === "undefined" ? "Indefinido (na final)" : "Definido"}</td>
                    <td className="px-2 py-1.5">
                      <PendingSubjectsDetail evaluation={evaluation} attendanceRate={student.attendanceRate} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="mt-2 text-xs italic text-slate-500">Nenhum estudante em Progressão Parcial.</p>
          )}
        </section>
      )}

      <section className="council-print-section mt-6">
        <h2 className="border-b border-slate-300 pb-2 font-bold">Reprovados e desistentes ({failed.length})</h2>
        {failed.length ? (
          <table className="mt-2 w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-400 bg-slate-50 text-left">
                <th className="px-2 py-1">Estudante</th>
                <th className="px-2 py-1">Resultado</th>
                <th className="px-2 py-1">Frequência</th>
                <th className="px-2 py-1">Disciplinas pendentes / reprovadas</th>
              </tr>
            </thead>
            <tbody>
              {failed.map(({ student, evaluation }) => (
                <tr key={student.enrollmentId} className="border-b border-slate-200 align-top">
                  <td className="px-2 py-1.5 font-medium">{student.name}</td>
                  <td className="px-2 py-1.5">
                    <p className="font-medium text-slate-900">{finalStatusLabel(evaluation.status, gradeLevel)}</p>
                    <p className={`text-[10px] ${evaluation.certainty === "undefined" ? "text-amber-800" : "text-slate-500"}`}>
                      {evaluation.certainty === "undefined" ? "Indefinido · na final" : "Definido"}
                      {evaluation.reasonLabel && isThirdGrade ? ` · ${evaluation.reasonLabel}` : ""}
                    </p>
                  </td>
                  <td className="px-2 py-1.5 text-slate-600 tabular-nums">{student.attendanceRate === null ? "-" : `${student.attendanceRate.toLocaleString("pt-BR")}%`}</td>
                  <td className="px-2 py-1.5">
                    <PendingSubjectsDetail evaluation={evaluation} attendanceRate={student.attendanceRate} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="mt-2 text-xs italic text-slate-500">Nenhum estudante reprovado ou desistente.</p>
        )}
      </section>

      {noResult.length > 0 && (
        <section className="council-print-section mt-6">
          <h2 className="border-b border-slate-300 pb-2 font-bold">Sem resultado — aguardando notas ({noResult.length})</h2>
          <p className="mt-2 text-xs text-slate-700">
            {noResult.map(({ student, evaluation }) => `${student.name} (${evaluation.noResultSubjects.length} pendente${evaluation.noResultSubjects.length === 1 ? "" : "s"})`).join(" · ")}
          </p>
        </section>
      )}

      {transferred.length > 0 && (
        <section className="council-print-section print-avoid-break mt-6">
          <h2 className="border-b border-slate-300 pb-2 font-bold">Transferidos — fora do fluxo ({transferred.length})</h2>
          <p className="mt-2 text-xs text-slate-700">{transferred.map((item) => item.student.name).join(" · ")}</p>
        </section>
      )}

      {nextYearNotes.length > 0 && (
        <section className="council-print-section mt-6">
          <h2 className="border-b border-slate-300 pb-2 font-bold">Observações individuais para o próximo ano</h2>
          <ul className="mt-2 space-y-2 text-xs">
            {nextYearNotes.map(({ student }) => (
              <li key={student.enrollmentId} className="print-avoid-break rounded border border-slate-200 p-2.5">
                <strong>{student.name}</strong>
                <p className="mt-0.5 whitespace-pre-wrap text-slate-700">{student.nextYearNotes}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="mt-8 border-t border-slate-300 pt-2 text-[10px] text-slate-500">Documento gerado pelo Felix Hub.</p>
    </>
  );
}

export type GradeAdjustmentsGroupBy = "class" | "subject";

const ADJUSTMENT_ACTION_SORT_ORDER: Record<GradeAdjustmentReportItem["adjustmentSource"], number> = {
  manual: 0,
  itinerary: 1,
  allow_final_exam: 2,
};

function AdjustmentTableCard({
  heading,
  teacherName,
  rows,
  showEnrollmentNumber,
}: {
  heading: string;
  teacherName: string | null;
  rows: GradeAdjustmentReportItem[];
  showEnrollmentNumber: boolean;
}) {
  const sortedRows = [...rows].sort(
    (a, b) =>
      ADJUSTMENT_ACTION_SORT_ORDER[a.adjustmentSource] - ADJUSTMENT_ACTION_SORT_ORDER[b.adjustmentSource]
      || a.studentName.localeCompare(b.studentName, "pt-BR"),
  );
  const approveCount = sortedRows.filter((item) => item.adjustmentSource !== "allow_final_exam").length;
  const allowFinalCount = sortedRows.length - approveCount;
  const countParts = [
    ...(approveCount > 0 ? [`${approveCount} p/ aprovar`] : []),
    ...(allowFinalCount > 0 ? [`${allowFinalCount} p/ liberar final`] : []),
  ];

  return (
    <div className="rounded-lg border border-slate-300">
      <div className="council-intervention-group-header flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 bg-slate-50 px-3 py-2 text-xs">
        <div>
          <strong className="text-slate-950">{heading}</strong>
          <span className="ml-2 text-slate-600">
            · {teacherName ? `Prof.: ${teacherName}` : "Professor não informado"}
          </span>
        </div>
        <span className="text-[11px] text-slate-600">{countParts.join(" · ")}</span>
      </div>
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-b border-slate-200 text-left text-[10px] uppercase tracking-wide text-slate-500">
            <th className="w-[26px] pl-2.5 pr-1 py-1.5 text-center" aria-label="Conferência">✓</th>
            <th className="px-2 py-1.5">Estudante</th>
            <th className="w-[62px] px-1.5 py-1.5 text-center">Soma</th>
            <th className="w-[94px] px-1.5 py-1.5 text-center">Dar pontos</th>
            <th className="w-[156px] px-1.5 py-1.5 text-center">Sugestão</th>
            <th className="w-[126px] px-2.5 py-1.5 text-right">Ação</th>
          </tr>
        </thead>
        <tbody>
          {sortedRows.map((row) => {
            const effectiveTermGrades = row.termGrades ?? (row.fourthTermGrade !== undefined ? { 4: row.fourthTermGrade } : undefined);
            const suggestion = calculateSuggestedTermAdjustment(effectiveTermGrades, row.missingPoints);
            const isAllowFinal = row.adjustmentSource === "allow_final_exam";
            return (
              <tr key={`${row.enrollmentId}-${row.subjectId}-${row.adjustmentSource}`} className="print-avoid-break border-b border-slate-100 align-middle last:border-0">
                <td className="pl-2.5 pr-1 py-1.5 text-center">
                  <span className="inline-block h-3.5 w-3.5 rounded-[3px] border border-slate-400 align-middle" aria-hidden="true" />
                </td>
                <td className="px-2 py-1.5">
                  <span className="font-medium text-slate-950">{row.studentName}</span>
                  {showEnrollmentNumber && (
                    <span className="block text-[10px] text-slate-500">Mat. {row.enrollmentNumber}</span>
                  )}
                </td>
                <td className="px-1.5 py-1.5 text-center tabular-nums text-slate-700">
                  {formatNum(row.accumulatedPoints, 1)}
                </td>
                <td className="px-1.5 py-1.5 text-center tabular-nums">
                  <strong className={isAllowFinal ? "text-amber-950" : "text-emerald-950"}>
                    +{formatNum(row.missingPoints, 1)}
                  </strong>
                  <span className="ml-1 text-[10px] text-slate-500">
                    {isAllowFinal ? "(p/ 12)" : "(p/ 24)"}
                  </span>
                </td>
                <td className="px-1.5 py-1.5 text-center tabular-nums leading-tight">
                  {suggestion.term !== null && suggestion.currentGrade !== null && suggestion.suggestedGrade !== null ? (
                    <span className="whitespace-nowrap">
                      <span className="font-semibold text-slate-600">{suggestion.term}º bim.:</span>{" "}
                      <span className="text-slate-500">{formatNum(suggestion.currentGrade, 1)}</span>
                      <span className="mx-0.5 text-slate-400">→</span>
                      <strong className={isAllowFinal ? "text-amber-950" : "text-emerald-950"}>
                        {formatNum(suggestion.suggestedGrade, 1)}
                      </strong>
                    </span>
                  ) : (
                    <span className="text-[11px] font-medium text-amber-800">Distribuir</span>
                  )}
                </td>
                <td className="px-2.5 py-1.5 text-right">
                  {isAllowFinal ? (
                    <span className="inline-block whitespace-nowrap rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-950">
                      Liberar final
                    </span>
                  ) : row.adjustmentSource === "itinerary" ? (
                    <span className="inline-block whitespace-nowrap rounded border border-violet-300 bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-900">
                      Itinerário
                    </span>
                  ) : (
                    <span className="inline-block whitespace-nowrap rounded border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-900">
                      Aprovar (Conselho)
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function GradeAdjustmentsPrintDocument({
  title,
  subtitle,
  items,
  groupBy = "class",
  pageBreakByGroup = false,
  showEnrollmentNumber = false,
}: {
  title: string;
  subtitle: string;
  items: GradeAdjustmentReportItem[];
  groupBy?: GradeAdjustmentsGroupBy;
  pageBreakByGroup?: boolean;
  showEnrollmentNumber?: boolean;
}) {
  const uniqueStudents = new Set(items.map((item) => item.enrollmentId)).size;
  const manualCount = items.filter((item) => item.adjustmentSource === "manual").length;
  const allowFinalCount = items.filter((item) => item.adjustmentSource === "allow_final_exam").length;
  const itineraryCount = items.filter((item) => item.adjustmentSource === "itinerary").length;

  type TopGroup = {
    key: string;
    heading: string;
    subHeading?: string;
    cards: Array<{ key: string; heading: string; teacherName: string | null; rows: GradeAdjustmentReportItem[] }>;
  };

  const topGroups: TopGroup[] = [];
  if (groupBy === "subject") {
    const bySubject = new Map<string, { subjectName: string; byClass: Map<string, { className: string; teacherName: string | null; rows: GradeAdjustmentReportItem[] }> }>();
    for (const item of items) {
      const subjectEntry = bySubject.get(item.subjectName) ?? { subjectName: item.subjectName, byClass: new Map() };
      const classEntry = subjectEntry.byClass.get(item.classId) ?? { className: item.className, teacherName: item.teacherName, rows: [] };
      classEntry.rows.push(item);
      subjectEntry.byClass.set(item.classId, classEntry);
      bySubject.set(item.subjectName, subjectEntry);
    }
    for (const entry of [...bySubject.values()].sort((a, b) => a.subjectName.localeCompare(b.subjectName, "pt-BR"))) {
      topGroups.push({
        key: entry.subjectName,
        heading: entry.subjectName,
        cards: [...entry.byClass.values()]
          .sort((a, b) => a.className.localeCompare(b.className, "pt-BR"))
          .map((classEntry) => ({
            key: `${entry.subjectName}-${classEntry.className}`,
            heading: `Turma ${classEntry.className}`,
            teacherName: classEntry.teacherName,
            rows: classEntry.rows,
          })),
      });
    }
  } else {
    const byClass = new Map<string, { classId: string; className: string; officialCode: string; bySubject: Map<string, { subjectName: string; teacherName: string | null; rows: GradeAdjustmentReportItem[] }> }>();
    for (const item of items) {
      const classEntry = byClass.get(item.classId) ?? { classId: item.classId, className: item.className, officialCode: item.officialCode, bySubject: new Map() };
      const subjectEntry = classEntry.bySubject.get(item.subjectId) ?? { subjectName: item.subjectName, teacherName: item.teacherName, rows: [] };
      subjectEntry.rows.push(item);
      classEntry.bySubject.set(item.subjectId, subjectEntry);
      byClass.set(item.classId, classEntry);
    }
    for (const entry of [...byClass.values()].sort((a, b) => a.className.localeCompare(b.className, "pt-BR"))) {
      topGroups.push({
        key: entry.classId,
        heading: `Turma ${entry.className}`,
        subHeading: entry.officialCode || undefined,
        cards: [...entry.bySubject.values()]
          .sort((a, b) => a.subjectName.localeCompare(b.subjectName, "pt-BR"))
          .map((subjectEntry) => ({
            key: `${entry.classId}-${subjectEntry.subjectName}`,
            heading: subjectEntry.subjectName,
            teacherName: subjectEntry.teacherName,
            rows: subjectEntry.rows,
          })),
      });
    }
  }

  const coordinationNotice = "Caso não consiga realizar algum ajuste no SIGEduc (por exemplo, quando os pontos não couberem apenas no 4º bimestre e for necessário ajustar a nota bimestral de bimestres anteriores), envie os nomes dos estudantes à coordenação para que ela realize o ajuste.";
  const footerNote = `Os pontos em 'Dar pontos' correspondem ao mínimo necessário para atingir 24,0 pts (aprovação) ou 12,0 pts (liberar recuperação final). A coluna 'Sugestão' indica o ajuste no 4º bimestre quando fica abaixo de 10,0; quando aparece 'Distribuir', o ajuste deve ser distribuído via recuperação de bimestres anteriores no SIGEduc. ${coordinationNotice}`;

  if (items.length === 0) {
    return (
      <>
        <PrintHeader title={title} subtitle={subtitle} />
        <p className="mt-6 text-sm italic text-slate-500">Nenhuma disciplina marcada para ajuste de nota neste filtro.</p>
      </>
    );
  }

  if (pageBreakByGroup && topGroups.length > 1) {
    return (
      <>
        {topGroups.map((group, index) => (
          <div key={group.key} className={index > 0 ? "print-break-before mt-10 print:mt-0" : ""}>
            <PrintHeader
              title={`${title} — ${group.heading}`}
              subtitle={subtitle}
            />
            <p className="council-intervention-group-header mt-3 rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-[11px] leading-snug text-slate-700">
              <strong className="text-slate-900">Orientação:</strong> {coordinationNotice}
            </p>
            <div className="mt-4 space-y-4">
              {group.cards.map((card) => (
                <AdjustmentTableCard
                  key={card.key}
                  heading={card.heading}
                  teacherName={card.teacherName}
                  rows={card.rows}
                  showEnrollmentNumber={showEnrollmentNumber}
                />
              ))}
            </div>
            <p className="mt-6 border-t border-slate-300 pt-2 text-[10px] leading-relaxed text-slate-600">{footerNote}</p>
          </div>
        ))}
      </>
    );
  }

  return (
    <>
      <PrintHeader title={title} subtitle={subtitle} />
      <section className={`grid gap-2 ${allowFinalCount > 0 ? "grid-cols-3 sm:grid-cols-5" : "grid-cols-3 sm:grid-cols-4"}`}>
        <Metric value={items.length} label="Total de ajustes" />
        <Metric value={uniqueStudents} label="Estudantes envolvidos" />
        <Metric value={manualCount} label="Aprovação (conselho)" />
        {allowFinalCount > 0 && <Metric value={allowFinalCount} label="Liberar final" />}
        <Metric value={itineraryCount} label="Itinerários formativos" />
      </section>

      <div className="mt-6 space-y-6">
        {topGroups.map((group) => (
          <section key={group.key} className="council-print-section">
            <h2 className="council-intervention-group-header border-b-2 border-slate-400 pb-1.5 font-bold">
              {group.heading}{group.subHeading ? ` (${group.subHeading})` : ""}
            </h2>
            <p className="council-intervention-group-header mt-2 rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 text-[11px] leading-snug text-slate-700">
              <strong className="text-slate-900">Orientação:</strong> {coordinationNotice}
            </p>
            <div className="mt-3 space-y-4">
              {group.cards.map((card) => (
                <AdjustmentTableCard
                  key={card.key}
                  heading={card.heading}
                  teacherName={card.teacherName}
                  rows={card.rows}
                  showEnrollmentNumber={showEnrollmentNumber}
                />
              ))}
            </div>
          </section>
        ))}
      </div>

      <p className="mt-8 border-t border-slate-300 pt-2 text-[10px] leading-relaxed text-slate-600">{footerNote}</p>
    </>
  );
}

export type PublicDisclosureClassSection = {
  classId: string;
  className: string;
  officialCode: string;
  rows: PublicDisclosureRow[];
};

function disclosureSituationBadgeClass(situation: PublicDisclosureRow["situation"]) {
  if (situation === "final_exam") return "border-amber-300 bg-amber-50 text-amber-950";
  return "border-rose-300 bg-rose-50 text-rose-900";
}

function DisclosureClassTable({
  section,
  showClassHeading,
  showRequiredGrade,
  showSituation,
  omitDirectFailures,
}: {
  section: PublicDisclosureClassSection;
  showClassHeading: boolean;
  showRequiredGrade: boolean;
  showSituation: boolean;
  omitDirectFailures: boolean;
}) {
  return (
    <section className={showClassHeading ? "council-print-section mt-6" : "mt-4"}>
      {showClassHeading && (
        <div className="mb-2 flex items-baseline justify-between gap-2 border-b-2 border-slate-400 pb-1.5">
          <h2 className="text-base font-bold">Turma {section.className}</h2>
          <span className="text-xs text-slate-600">
            {section.rows.length} {section.rows.length === 1 ? "estudante" : "estudantes"}
          </span>
        </div>
      )}

      {section.rows.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-xs italic text-slate-600">
          {omitDirectFailures
            ? "Nenhum estudante em recuperação final nesta turma."
            : "Nenhum estudante em recuperação final ou reprovado nesta turma."}
        </p>
      ) : (
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b-2 border-slate-300 bg-slate-50 text-left align-middle text-[11px] uppercase tracking-wide text-slate-700">
              <th className="w-[30%] px-2.5 py-2">Estudante</th>
              <th className="px-2.5 py-2">Recuperação Final</th>
              {!omitDirectFailures && (
                <th className="w-[24%] px-2.5 py-2 leading-tight">
                  <span className="block">Reprovado direto</span>
                  <span className="block text-[9px] font-normal normal-case tracking-normal text-slate-500">
                    nota insuficiente para final
                  </span>
                </th>
              )}
              {showSituation && <th className="w-[18%] px-2.5 py-2 text-right">Situação</th>}
            </tr>
          </thead>
          <tbody>
            {section.rows.map((row) => {
              const isFailedFinal = row.situation === "failed_grade" || row.situation === "failed_attendance" || row.situation === "dropout";
              return (
              <tr key={row.enrollmentId} className="print-avoid-break border-b border-slate-200 align-top last:border-slate-300">
                <td className={`px-2.5 py-2 font-medium ${isFailedFinal ? "bg-rose-50 text-rose-950" : "text-slate-950"}`}>{row.studentName}</td>
                <td className="px-2.5 py-2">
                  {row.finalExamSubjects.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {row.finalExamSubjects.map((subject) => (
                        <span
                          key={subject.subjectId}
                          className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-950"
                        >
                          <span>{shortSubjectName(subject.subjectName)}</span>
                          {showRequiredGrade && subject.requiredFinalExamGrade !== null && (
                            <strong className="tabular-nums">({formatNum(subject.requiredFinalExamGrade, 1)})</strong>
                          )}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
                {!omitDirectFailures && (
                  <td className="px-2.5 py-2">
                    {row.failedSubjects.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {row.failedSubjects.map((subject) => (
                          <span
                            key={subject.subjectId}
                            className="inline-flex items-center rounded border border-rose-300 bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-900"
                          >
                            {shortSubjectName(subject.subjectName)}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                )}
                {showSituation && (
                  <td className="px-2.5 py-2 text-right">
                    <span
                      className={`inline-block whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-semibold ${disclosureSituationBadgeClass(row.situation)}`}
                    >
                      {row.situationLabel}
                    </span>
                  </td>
                )}
              </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

export type PublicDisclosureLayout = "summary" | "matrix";

function DisclosureClassMatrixTable({
  section,
  showClassHeading,
  showRequiredGrade,
  showSituation,
  omitDirectFailures,
}: {
  section: PublicDisclosureClassSection;
  showClassHeading: boolean;
  showRequiredGrade: boolean;
  showSituation: boolean;
  omitDirectFailures: boolean;
}) {
  const subjectMap = new Map<string, { subjectId: string; subjectName: string; abbreviation: string }>();
  for (const row of section.rows) {
    for (const subject of row.subjects) {
      if (subject.rawStatus === "not_assessed") continue;
      if (!subjectMap.has(subject.subjectId)) {
        subjectMap.set(subject.subjectId, {
          subjectId: subject.subjectId,
          subjectName: subject.subjectName,
          abbreviation: subjectAbbreviation(subject.subjectName),
        });
      }
    }
  }
  const columns = [...subjectMap.values()].sort((a, b) => a.subjectName.localeCompare(b.subjectName, "pt-BR"));
  const hasPendingCells = section.rows.some((row) => row.subjects.some((subject) => subject.rawStatus === "no_result" && subject.countsAsPending));

  return (
    <section className={showClassHeading ? "council-print-section mt-6" : "mt-4"}>
      {showClassHeading && (
        <div className="mb-2 flex items-baseline justify-between gap-2 border-b-2 border-slate-400 pb-1.5">
          <h2 className="text-base font-bold">Turma {section.className}</h2>
          <span className="text-xs text-slate-600">
            {section.rows.length} {section.rows.length === 1 ? "estudante" : "estudantes"}
          </span>
        </div>
      )}

      {section.rows.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-xs italic text-slate-600">
          {omitDirectFailures
            ? "Nenhum estudante em recuperação final nesta turma."
            : "Nenhum estudante em recuperação final ou reprovado nesta turma."}
        </p>
      ) : omitDirectFailures ? (
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b-2 border-slate-300 bg-slate-50 text-left align-middle text-[11px] uppercase tracking-wide text-slate-700">
              <th className="w-[30%] border-r border-slate-200 px-2.5 py-2">Estudante</th>
              <th className="px-2.5 py-2">Disciplinas</th>
              {showSituation && (
                <th className="w-[150px] border-l border-slate-200 px-2.5 py-2 text-right">Situação</th>
              )}
            </tr>
          </thead>
          <tbody>
            {section.rows.map((row) => (
              <tr key={row.enrollmentId} className="print-avoid-break border-b border-slate-200 align-middle last:border-slate-300">
                <td className="border-r border-slate-200 px-2.5 py-2 font-medium text-slate-950">
                  {row.studentName}
                </td>
                <td className="px-2.5 py-2">
                  <div className="flex flex-wrap gap-1.5">
                    {row.finalExamSubjects.map((subject) => (
                      <span
                        key={subject.subjectId}
                        className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-950"
                      >
                        <span>{shortSubjectName(subject.subjectName)}</span>
                        {showRequiredGrade && subject.requiredFinalExamGrade !== null && (
                          <strong className="tabular-nums">({formatNum(subject.requiredFinalExamGrade, 1)})</strong>
                        )}
                      </span>
                    ))}
                  </div>
                </td>
                {showSituation && (
                  <td className="border-l border-slate-200 px-2.5 py-2 text-right">
                    <span
                      className={`inline-block whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-semibold ${disclosureSituationBadgeClass(row.situation)}`}
                    >
                      {row.situationLabel}
                    </span>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <>
          <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full border-collapse text-[10px]">
              <thead>
                <tr className="border-b-2 border-slate-300 bg-slate-50 text-slate-700">
                  <th className="min-w-[150px] border-r border-slate-200 px-2 py-1.5 text-left text-[10px] uppercase tracking-wide">
                    Estudante
                  </th>
                  {columns.map((col) => (
                    <th
                      key={col.subjectId}
                      title={col.subjectName}
                      className="border-r border-slate-200 px-1 py-1.5 text-center text-[9.5px] font-bold uppercase tracking-tight last:border-r-0"
                    >
                      {col.abbreviation}
                    </th>
                  ))}
                  {showSituation && (
                    <th className="w-[108px] border-l border-slate-200 px-2 py-1.5 text-right text-[10px] uppercase tracking-wide">
                      Situação
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {section.rows.map((row) => {
                  const bySubject = new Map(row.subjects.map((subject) => [subject.subjectId, subject]));
                  const isFailedFinal = row.situation === "failed_grade" || row.situation === "failed_attendance" || row.situation === "dropout";
                  return (
                    <tr key={row.enrollmentId} className="print-avoid-break border-b border-slate-200 align-middle last:border-slate-300">
                      <td className={`border-r border-slate-200 px-2 py-1.5 text-[11px] font-medium ${isFailedFinal ? "bg-rose-50 text-rose-950" : "text-slate-950"}`}>
                        {row.studentName}
                      </td>
                      {columns.map((col) => {
                        const subject = bySubject.get(col.subjectId);
                        if (!subject || subject.rawStatus === "not_assessed") {
                          return (
                            <td key={col.subjectId} className="border-r border-slate-200 px-1 py-1.5 text-center text-slate-400">
                              —
                            </td>
                          );
                        }
                        if (
                          subject.rawStatus === "approved"
                          || subject.needsAdjustment
                          || subject.optimisticApproval
                          || (subject.rawStatus === "no_result" && !subject.countsAsPending)
                        ) {
                          return (
                            <td key={col.subjectId} className="border-r border-slate-200 bg-emerald-50/40 px-1 py-1.5 text-center font-medium text-emerald-800">
                              Aprov.
                            </td>
                          );
                        }
                        if (subject.rawStatus === "final_exam" || subject.allowedFinalExam) {
                          return (
                            <td key={col.subjectId} className="border-r border-slate-200 bg-amber-50 px-1 py-1 text-center leading-tight text-amber-950">
                              <span className="block font-semibold">Final</span>
                              {showRequiredGrade && subject.requiredFinalExamGrade !== null && (
                                <span className="block text-[9px] font-bold tabular-nums">({formatNum(subject.requiredFinalExamGrade, 1)})</span>
                              )}
                            </td>
                          );
                        }
                        if (subject.rawStatus === "failed") {
                          return (
                            <td key={col.subjectId} className="border-r border-slate-200 bg-rose-50 px-1 py-1.5 text-center font-semibold text-rose-900">
                              Repr.
                            </td>
                          );
                        }
                        return (
                          <td key={col.subjectId} className="border-r border-slate-200 bg-slate-50 px-1 py-1.5 text-center text-slate-600">
                            Pend.
                          </td>
                        );
                      })}
                      {showSituation && (
                        <td className="border-l border-slate-200 px-2 py-1.5 text-right">
                          <span
                            className={`inline-block whitespace-nowrap rounded border px-1.5 py-0.5 text-[9.5px] font-semibold ${disclosureSituationBadgeClass(row.situation)}`}
                          >
                            {row.situationLabel}
                          </span>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {columns.length > 0 && (
            <div className="mt-2.5 space-y-1 text-[9.5px] leading-snug text-slate-600">
              <p>
                <strong className="text-slate-800">Legenda:</strong> Aprov. = Aprovado · Final = Recuperação Final · Repr. = Reprovado direto (nota insuficiente para final){hasPendingCells ? " · Pend. = Nota pendente (ainda não atualizada pelo professor)" : ""}
              </p>
              {hasPendingCells && (
                <p className="text-slate-700">
                  <strong className="text-slate-900">Atenção (Pend.):</strong> Indica que o professor ainda não atualizou a nota desta disciplina no sistema. Para confirmar se precisará fazer a recuperação final ou não, o estudante deve entrar em contato com o professor.
                </p>
              )}
              <p>
                <strong className="text-slate-800">Disciplinas:</strong>{" "}
                {columns.map((col) => `${col.abbreviation}: ${shortSubjectName(col.subjectName)}`).join(" · ")}
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function PublicFinalDisclosurePrintDocument({
  schoolYear,
  meetingDate,
  sections,
  layout = "summary",
  showRequiredGrade,
  showSituation,
  omitDirectFailures = false,
  pageBreakByClass,
}: {
  schoolYear: number;
  meetingDate: string;
  sections: PublicDisclosureClassSection[];
  layout?: PublicDisclosureLayout;
  showRequiredGrade: boolean;
  showSituation: boolean;
  omitDirectFailures?: boolean;
  pageBreakByClass: boolean;
}) {
  const baseTitle = omitDirectFailures ? "Recuperação Final" : "Recuperação Final e Reprovados";
  const footerNote = (
    <>
      Estudantes não listados nesta relação não possuem provas de recuperação final pendentes.
      {omitDirectFailures && (
        <>
          {" "}Atenção: esta relação exibe apenas as provas de recuperação final.{" "}
          <strong className="text-slate-900">O fato de uma disciplina não estar listada não significa que o estudante foi aprovado nela</strong>, podendo haver reprovação direta ou nota pendente.
        </>
      )}
      {showRequiredGrade && (
        <> Os valores entre parênteses indicam a nota mínima necessária na prova final.</>
      )}
    </>
  );
  const attendanceFootnote = "* Estudante sujeito à reprovação por frequência. Procurar a direção da escola para orientação e justificativa das faltas.";

  const TableComponent = layout === "matrix" ? DisclosureClassMatrixTable : DisclosureClassTable;

  if (sections.length === 0) {
    return (
      <>
        <PrintHeader
          title={baseTitle}
          subtitle={`Ano letivo ${schoolYear} · Conselho Final (${formatDate(meetingDate)})`}
        />
        <p className="mt-6 text-sm italic text-slate-500">Nenhuma turma selecionada para divulgação.</p>
      </>
    );
  }

  if (pageBreakByClass || sections.length === 1) {
    return (
      <>
        {sections.map((section, index) => {
          const hasAttendanceWarning = section.rows.some((row) => row.attendanceWarning);
          return (
            <div key={section.classId} className={index > 0 ? "print-break-before mt-10 print:mt-0" : ""}>
              <PrintHeader
                title={`${baseTitle} — Turma ${section.className}`}
                subtitle={`Ano letivo ${schoolYear} · 4º bimestre · ${formatDate(meetingDate)}`}
              />
              <TableComponent
                section={section}
                showClassHeading={false}
                showRequiredGrade={showRequiredGrade}
                showSituation={showSituation}
                omitDirectFailures={omitDirectFailures}
              />
              <div className="mt-5 space-y-1 border-t border-slate-300 pt-2 text-[10px] leading-relaxed text-slate-600">
                {hasAttendanceWarning && <p className="font-medium text-slate-700">{attendanceFootnote}</p>}
                <p>{footerNote}</p>
              </div>
            </div>
          );
        })}
      </>
    );
  }

  const hasAnyAttendanceWarning = sections.some((section) => section.rows.some((row) => row.attendanceWarning));

  return (
    <>
      <PrintHeader
        title={baseTitle}
        subtitle={`Ano letivo ${schoolYear} · 4º bimestre · ${formatDate(meetingDate)}`}
      />
      {sections.map((section) => (
        <TableComponent
          key={section.classId}
          section={section}
          showClassHeading={true}
          showRequiredGrade={showRequiredGrade}
          showSituation={showSituation}
          omitDirectFailures={omitDirectFailures}
        />
      ))}
      <div className="mt-6 space-y-1 border-t border-slate-300 pt-2 text-[10px] leading-relaxed text-slate-600">
        {hasAnyAttendanceWarning && <p className="font-medium text-slate-700">{attendanceFootnote}</p>}
        <p>{footerNote}</p>
      </div>
    </>
  );
}

export type TeacherDisclosureClassSection = {
  classId: string;
  className: string;
  officialCode: string;
  subjects: TeacherDisclosureSubjectGroup[];
};

function teacherStatusBadgeClass(status: TeacherDisclosureStudentRow["status"]) {
  if (status === "final_exam") return "border-amber-300 bg-amber-50 text-amber-950";
  if (status === "failed") return "border-rose-300 bg-rose-50 text-rose-900";
  if (status === "approved") return "border-emerald-300 bg-emerald-50 text-emerald-900";
  return "border-slate-300 bg-slate-100 text-slate-700";
}

function TeacherDisclosureSectionContent({
  section,
  showClassHeading,
  showRequiredGrade,
  includeApproved,
}: {
  section: TeacherDisclosureClassSection;
  showClassHeading: boolean;
  showRequiredGrade: boolean;
  includeApproved: boolean;
}) {
  return (
    <section className={showClassHeading ? "council-print-section mt-6" : "mt-4"}>
      {showClassHeading && (
        <div className="mb-3 flex items-baseline justify-between gap-2 border-b-2 border-slate-400 pb-1.5">
          <h2 className="text-base font-bold">Turma {section.className}</h2>
          <span className="text-xs text-slate-600">
            {section.subjects.length} {section.subjects.length === 1 ? "disciplina" : "disciplinas"}
          </span>
        </div>
      )}

      {section.subjects.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-xs italic text-slate-600">
          {includeApproved
            ? "Nenhuma disciplina com estudantes ativos nesta turma."
            : "Nenhuma disciplina com estudantes em recuperação final ou reprovados direto nesta turma."}
        </p>
      ) : (
        <div className="space-y-4">
          {section.subjects.map((subject) => {
            const hasOnlyPendingRows = !includeApproved && subject.finalExamCount === 0 && subject.failedCount === 0 && subject.pendingGradeCount > 0;
            const summaryParts = hasOnlyPendingRows
              ? [subject.allGradesPending ? "Notas pendentes de lançamento" : `${subject.pendingGradeCount} nota pend.`]
              : [
                  `${subject.finalExamCount} na final`,
                  ...(subject.failedCount > 0 ? [`${subject.failedCount} reprov. direto`] : []),
                  ...(subject.pendingGradeCount > 0 ? [`${subject.pendingGradeCount} nota pend.`] : []),
                  `${subject.approvedCount} ${subject.approvedCount === 1 ? "aprovado" : "aprovados"}`,
                ];
            return (
              <div key={`${section.classId}-${subject.subjectId}`} className="print-avoid-break rounded-lg border border-slate-300">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 bg-slate-50 px-3 py-2 text-xs">
                  <div>
                    <strong className="text-slate-950">{subject.subjectName}</strong>
                    {subject.teacherName && (
                      <span className="ml-2 text-slate-600">· Prof.: {subject.teacherName}</span>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-600">{summaryParts.join(" · ")}</span>
                </div>
                {hasOnlyPendingRows ? (
                  <p className="px-3 py-2.5 text-xs italic text-slate-600">
                    {subject.allGradesPending
                      ? `Notas do 4º bimestre ainda não lançadas para esta turma (${subject.pendingGradeCount} ${subject.pendingGradeCount === 1 ? "estudante aguardando lançamento" : "estudantes aguardando lançamento"}${subject.approvedCount > 0 ? ` · ${subject.approvedCount} já com aprovação projetada` : ""}).`
                      : `Nenhum estudante em recuperação final ou reprovado direto (${subject.pendingGradeCount} ${subject.pendingGradeCount === 1 ? "estudante ainda com nota pendente" : "estudantes ainda com nota pendente"}).`}
                  </p>
                ) : (
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-[10px] uppercase tracking-wide text-slate-500">
                      <th className="px-3 py-1.5">Estudante</th>
                      <th className="w-[74px] px-2 py-1.5 text-center">Soma</th>
                      {showRequiredGrade && <th className="w-[100px] px-2 py-1.5 text-center">Nota p/ final</th>}
                      <th className="w-[148px] px-3 py-1.5 text-right">Situação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {subject.rows.map((row) => (
                      <tr key={`${subject.subjectId}-${row.enrollmentId}`} className="border-b border-slate-100 last:border-0">
                        <td className={`px-3 py-1.5 font-medium ${row.status === "failed" ? "bg-rose-50/70 text-rose-950" : "text-slate-950"}`}>
                          <span>{row.studentName}</span>
                          {row.failedByAttendance && (
                            <span className="ml-1.5 text-[10px] font-normal text-rose-700">(reprov. frequência)</span>
                          )}
                          {row.isDropout && (
                            <span className="ml-1.5 text-[10px] font-normal text-rose-700">(reprov. · desistente)</span>
                          )}
                        </td>
                        {row.allowedFinalExam ? (
                          <td colSpan={showRequiredGrade ? 2 : 1} className="px-2 py-1.5 text-center">
                            <span className="inline-block whitespace-nowrap rounded border border-sky-300 bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-900">
                              Notas a ajustar
                            </span>
                          </td>
                        ) : (
                          <>
                            <td className="px-2 py-1.5 text-center tabular-nums text-slate-700">
                              {formatNum(row.accumulatedPoints, 1)}
                            </td>
                            {showRequiredGrade && (
                              <td className="px-2 py-1.5 text-center tabular-nums">
                                {row.status === "final_exam" ? (
                                  row.requiredFinalExamGrade !== null ? (
                                    <strong className="text-amber-950">{formatNum(row.requiredFinalExamGrade, 1)}</strong>
                                  ) : (
                                    "—"
                                  )
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                            )}
                          </>
                        )}
                        <td className="px-3 py-1.5 text-right">
                          <span className={`inline-block whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-semibold ${teacherStatusBadgeClass(row.status)}`}>
                            {row.statusLabel}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function TeacherFinalDisclosurePrintDocument({
  schoolYear,
  meetingDate,
  sections,
  showRequiredGrade,
  includeApproved,
  pageBreakByClass,
}: {
  schoolYear: number;
  meetingDate: string;
  sections: TeacherDisclosureClassSection[];
  showRequiredGrade: boolean;
  includeApproved: boolean;
  pageBreakByClass: boolean;
}) {
  const footerNote = includeApproved
    ? "Relação por turma e disciplina para professores (inclui estudantes em recuperação final, reprovados direto e aprovados)."
    : "Relação por turma e disciplina para professores. Estudantes não listados em cada disciplina encontram-se aprovados.";

  if (sections.length === 0) {
    return (
      <>
        <PrintHeader
          title="Resultado - Conselho de Classe do 4º Bimestre"
          subtitle={`Ano letivo ${schoolYear} · Conselho Final (${formatDate(meetingDate)})`}
        />
        <p className="mt-6 text-sm italic text-slate-500">Nenhuma turma ou disciplina selecionada para este filtro.</p>
      </>
    );
  }

  if (pageBreakByClass || sections.length === 1) {
    return (
      <>
        {sections.map((section, index) => (
          <div key={section.classId} className={index > 0 ? "print-break-before mt-10 print:mt-0" : ""}>
            <PrintHeader
              title={`Resultado - Conselho de Classe do 4º Bimestre — Turma ${section.className}`}
              subtitle={`Ano letivo ${schoolYear} · ${formatDate(meetingDate)}`}
            />
            <TeacherDisclosureSectionContent
              section={section}
              showClassHeading={false}
              showRequiredGrade={showRequiredGrade}
              includeApproved={includeApproved}
            />
            <p className="mt-6 border-t border-slate-300 pt-2 text-[10px] leading-relaxed text-slate-600">{footerNote}</p>
          </div>
        ))}
      </>
    );
  }

  return (
    <>
      <PrintHeader
        title="Resultado - Conselho de Classe do 4º Bimestre"
        subtitle={`Ano letivo ${schoolYear} · ${formatDate(meetingDate)}`}
      />
      {sections.map((section) => (
        <TeacherDisclosureSectionContent
          key={section.classId}
          section={section}
          showClassHeading={true}
          showRequiredGrade={showRequiredGrade}
          includeApproved={includeApproved}
        />
      ))}
      <p className="mt-8 border-t border-slate-300 pt-2 text-[10px] leading-relaxed text-slate-600">{footerNote}</p>
    </>
  );
}

function formatPercent(value: number | null): string {
  if (value === null) return "—";
  return `${value.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

function formatEffectiveFailureBreakdown(metrics: FinalFlowMetrics): string {
  if (metrics.effectivelyFailedTotal === 0) return "Nenhuma retenção definitiva";
  const parts: string[] = [];
  if (metrics.failedGradeDefined > 0) parts.push(`Nota: ${metrics.failedGradeDefined}`);
  if (metrics.failedAttendance > 0) parts.push(`Freq.: ${metrics.failedAttendance}`);
  if (metrics.dropout > 0) parts.push(`Desist.: ${metrics.dropout}`);
  return parts.join(" · ");
}

function formatEffectiveFailureShort(metrics: FinalFlowMetrics): string {
  if (metrics.effectivelyFailedTotal === 0) return "";
  const parts: string[] = [];
  if (metrics.failedGradeDefined > 0) parts.push(`${metrics.failedGradeDefined}N`);
  if (metrics.failedAttendance > 0) parts.push(`${metrics.failedAttendance}F`);
  if (metrics.dropout > 0) parts.push(`${metrics.dropout}D`);
  return parts.join(" · ");
}

function FlowMetricsCells({ metrics }: { metrics: FinalFlowMetrics }) {
  const failShort = formatEffectiveFailureShort(metrics);
  return (
    <>
      <td className="px-2 py-1.5 text-center tabular-nums font-medium">{metrics.eligible}</td>
      <td className="px-2 py-1.5 text-center tabular-nums text-emerald-900">
        <strong>{metrics.approved}</strong>
        {metrics.approvedWithAdjustment > 0 && (
          <span className="block text-[9px] font-normal text-slate-500">({metrics.approvedWithAdjustment} aj.)</span>
        )}
      </td>
      <td className="px-2 py-1.5 text-center tabular-nums text-sky-900">{metrics.partialProgression}</td>
      <td className="px-2 py-1.5 text-center tabular-nums text-amber-950">
        <strong>{metrics.retentionRiskTotal}</strong>
        {metrics.retentionRiskHigh > 0 && (
          <span className="block text-[9px] font-semibold text-amber-800">({metrics.retentionRiskHigh} alto)</span>
        )}
      </td>
      <td className="px-2 py-1.5 text-center tabular-nums text-rose-900">
        <strong>{metrics.effectivelyFailedTotal}</strong>
        {failShort && (
          <span className="block text-[9px] font-normal text-slate-500">{failShort}</span>
        )}
      </td>
      <td className="px-2 py-1.5 text-center tabular-nums font-semibold text-slate-900">
        {formatPercent(metrics.guaranteedFlowRate)}
      </td>
      <td className="px-2 py-1.5 text-center tabular-nums font-semibold text-emerald-900">
        {formatPercent(metrics.maxPossibleFlowRate)}
      </td>
    </>
  );
}

export function FinalFlowPrintDocument({
  schoolYear,
  meetingDate,
  considerFormativeItineraries,
  scopeLabel,
  report,
  mode,
  showRetentionRiskList,
  showEffectivelyFailedList,
  showPartialProgressionList,
  showApprovedList,
}: {
  schoolYear: number;
  meetingDate: string;
  considerFormativeItineraries: boolean;
  scopeLabel?: string | null;
  report: FinalFlowReportData;
  mode: "general" | "class";
  showRetentionRiskList: boolean;
  showEffectivelyFailedList: boolean;
  showPartialProgressionList: boolean;
  showApprovedList: boolean;
}) {
  const { overall } = report;
  const itineraryNote = considerFormativeItineraries
    ? "Itinerários formativos considerados na reprovação"
    : "Itinerários formativos não reprovam (marcados para ajuste)";
  const title = scopeLabel
    ? `Relatório de Fluxo Escolar — ${scopeLabel}`
    : "Relatório de Fluxo Escolar";
  const subtitle = `Ano letivo ${schoolYear} · 4º bimestre · Conselho de Classe (${formatDate(meetingDate)}) · ${itineraryNote}`;

  const guaranteedPct = overall.eligible > 0 ? (overall.flowGuaranteedCount / overall.eligible) * 100 : 0;
  const riskPct = overall.eligible > 0 ? (overall.retentionRiskTotal / overall.eligible) * 100 : 0;
  const failedPct = overall.eligible > 0 ? (overall.effectivelyFailedTotal / overall.eligible) * 100 : 0;
  const showClassColumn = mode === "general" && report.byClass.length > 1;

  return (
    <>
      <PrintHeader title={title} subtitle={subtitle} />

      <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="council-print-card print-avoid-break rounded-lg border border-emerald-300 bg-emerald-50/40 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-900">Aprovados</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-950">{overall.approved}</p>
          <p className="mt-0.5 text-[10px] text-slate-600">
            {overall.approvedDirect} {overall.approvedDirect === 1 ? "direto" : "diretos"} · {overall.approvedWithAdjustment} c/ ajuste
          </p>
        </div>

        <div className="council-print-card print-avoid-break rounded-lg border border-sky-300 bg-sky-50/40 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-sky-900">Progressão Parcial</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-sky-950">{overall.partialProgression}</p>
          <p className="mt-0.5 text-[10px] text-slate-600">Contam como aprovados no fluxo</p>
        </div>

        <div className="council-print-card print-avoid-break rounded-lg border border-amber-300 bg-amber-50/50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-950">Risco de Retenção</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-amber-950">{overall.retentionRiskTotal}</p>
          <p className="mt-0.5 text-[10px] text-amber-900">
            {overall.retentionRiskHigh} alto risco (&gt; {formatNum(HARD_FINAL_EXAM_THRESHOLD, 1)}) · {overall.retentionRiskModerate} moderado
          </p>
        </div>

        <div className="council-print-card print-avoid-break rounded-lg border border-rose-300 bg-rose-50/50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-rose-900">Efetiv. Reprovados</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-rose-950">{overall.effectivelyFailedTotal}</p>
          <p className="mt-0.5 text-[10px] text-rose-900">{formatEffectiveFailureBreakdown(overall)}</p>
        </div>
      </section>

      <section className="council-print-card print-avoid-break mt-3 rounded-lg border border-slate-300 bg-slate-50/60 p-3.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wide text-slate-800">Panorama do Fluxo Escolar (Total)</h2>
            <p className="text-[11px] text-slate-600">
              Base elegível: <strong>{overall.eligible}</strong> {overall.eligible === 1 ? "estudante" : "estudantes"}
              {overall.total !== overall.eligible ? ` (de ${overall.total} matriculados)` : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span>
              Fluxo garantido: <strong className="tabular-nums text-slate-950">{formatPercent(overall.guaranteedFlowRate)}</strong>{" "}
              <span className="text-[11px] text-slate-600">({overall.flowGuaranteedCount}/{overall.eligible})</span>
            </span>
            <span>
              Fluxo máx. possível: <strong className="tabular-nums text-emerald-900">{formatPercent(overall.maxPossibleFlowRate)}</strong>{" "}
              <span className="text-[11px] text-slate-600">({overall.flowGuaranteedCount + overall.retentionRiskTotal}/{overall.eligible})</span>
            </span>
            <span>
              Retenção efetiva: <strong className="tabular-nums text-rose-900">{formatPercent(overall.effectiveRetentionRate)}</strong>{" "}
              <span className="text-[11px] text-slate-600">({overall.effectivelyFailedTotal}/{overall.eligible})</span>
            </span>
          </div>
        </div>

        {overall.eligible > 0 && (
          <div className="mt-2.5">
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-200">
              {guaranteedPct > 0 && (
                <div className="bg-emerald-600" style={{ width: `${guaranteedPct}%` }} title={`Fluxo garantido: ${formatPercent(overall.guaranteedFlowRate)}`} />
              )}
              {riskPct > 0 && (
                <div className="bg-amber-400" style={{ width: `${riskPct}%` }} title={`Risco de retenção: ${overall.retentionRiskTotal}`} />
              )}
              {failedPct > 0 && (
                <div className="bg-rose-600" style={{ width: `${failedPct}%` }} title={`Efetivamente reprovados: ${overall.effectivelyFailedTotal}`} />
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-slate-600">
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-2 w-2 rounded-full bg-emerald-600" />
                Fluxo garantido ({overall.flowGuaranteedCount})
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-2 w-2 rounded-full bg-amber-400" />
                Risco de retenção — reversível na final ({overall.retentionRiskTotal})
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-2 w-2 rounded-full bg-rose-600" />
                Efetivamente reprovados ({overall.effectivelyFailedTotal})
              </span>
            </div>
          </div>
        )}

        {overall.targetRate !== null && overall.eligible > 0 && (
          <div className="mt-2.5 border-t border-slate-200 pt-2 text-[11px] text-slate-700">
            <strong>Meta de fluxo ({formatPercent(overall.targetRate)}): </strong>
            {overall.studentsNeededForTarget === 0 ? (
              <span className="font-semibold text-emerald-800">
                Meta já atingida com o fluxo garantido ({overall.flowGuaranteedCount}/{overall.requiredApprovedForTarget} estudantes).
              </span>
            ) : overall.targetAchievable ? (
              <span>
                Faltam <strong className="text-amber-950">{overall.studentsNeededForTarget}</strong>{" "}
                {overall.studentsNeededForTarget === 1 ? "estudante" : "estudantes"} do grupo de{" "}
                <strong>Risco de Retenção ({overall.retentionRiskTotal})</strong> avançarem na final para atingir a meta.
              </span>
            ) : (
              <span className="text-rose-900">
                Meta acima do teto máximo atual ({formatPercent(overall.maxPossibleFlowRate)}), pois há {overall.effectivelyFailedTotal}{" "}
                {overall.effectivelyFailedTotal === 1 ? "estudante efetivamente reprovado" : "estudantes efetivamente reprovados"} (necessários {overall.requiredApprovedForTarget}/{overall.eligible}).
              </span>
            )}
          </div>
        )}

        {(overall.noResultTotal > 0 || overall.transferred > 0) && (
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-0.5 border-t border-slate-200 pt-1.5 text-[10px] text-slate-600">
            {overall.noResultPending > 0 && (
              <span>
                <strong>Sem resultado (aguardando 4º bim.):</strong> {overall.noResultPending} (fora do denominador até fechamento)
              </span>
            )}
            {overall.guaranteedFlowNoResult > 0 && (
              <span>
                <strong>Sem resultado já garantido no fluxo:</strong> {overall.guaranteedFlowNoResult} (1ª/2ª série com ≤ 4 pendências)
              </span>
            )}
            {overall.transferred > 0 && (
              <span>
                <strong>Transferidos:</strong> {overall.transferred} (fora do cálculo de fluxo)
              </span>
            )}
          </div>
        )}
      </section>

      {showEffectivelyFailedList && (
        <section className="council-print-section mt-6">
          <div className="border-b border-slate-300 pb-1.5">
            <h2 className="text-sm font-bold text-rose-950">
              Efetivamente Reprovados ({report.effectivelyFailedStudents.length})
            </h2>
            <p className="mt-0.5 text-[10px] text-slate-600">
              Estudantes com retenção definitiva no fluxo escolar (nota insuficiente sem possibilidade de reversão, frequência anual abaixo de 75% ou desistência).
            </p>
          </div>

          {report.effectivelyFailedStudents.length === 0 ? (
            <p className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs italic text-slate-600">
              Nenhum estudante efetivamente reprovado neste recorte.
            </p>
          ) : (
            <table className="mt-2 w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-400 bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-600">
                  <th className="px-2 py-1.5">Estudante</th>
                  {showClassColumn && <th className="w-[74px] px-2 py-1.5">Turma</th>}
                  <th className="w-[128px] px-2 py-1.5 text-center">Motivo</th>
                  <th className="px-2 py-1.5">Detalhamento</th>
                </tr>
              </thead>
              <tbody>
                {report.effectivelyFailedStudents.map((student) => (
                  <tr key={student.enrollmentId} className="print-avoid-break border-b border-slate-200 align-top">
                    <td className="px-2 py-1.5 font-medium text-slate-950">{student.studentName}</td>
                    {showClassColumn && <td className="px-2 py-1.5 text-slate-700">{student.className}</td>}
                    <td className="px-2 py-1.5 text-center">
                      <span
                        className={`inline-block whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                          student.reason === "dropout"
                            ? "border-slate-300 bg-slate-100 text-slate-800"
                            : "border-rose-300 bg-rose-50 text-rose-900"
                        }`}
                      >
                        {student.reasonLabel}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-[11px] leading-snug text-slate-700">
                      {student.reason === "dropout" ? (
                        <span>Desistente / abandono</span>
                      ) : student.reason === "failed_attendance" ? (
                        <div>
                          <span className="font-medium text-rose-900">
                            {student.attendanceRate !== null
                              ? `Frequência anual: ${student.attendanceRate.toLocaleString("pt-BR")}% (< 75%)`
                              : "Frequência anual abaixo de 75%"}
                          </span>
                          {student.failedSubjects.length + student.finalExamSubjects.length > 0 && (
                            <span className="ml-1.5 text-[10px] text-slate-500">
                              ({student.failedSubjects.length + student.finalExamSubjects.length}{" "}
                              {student.failedSubjects.length + student.finalExamSubjects.length === 1 ? "disciplina pendente" : "disciplinas pendentes"} por nota)
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-1">
                          {student.failedSubjects.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="font-semibold text-rose-900">Sem final ({student.failedSubjects.length}):</span>
                              {student.failedSubjects.map((subject) => (
                                <span
                                  key={subject.subjectId}
                                  className="inline-flex items-center rounded border border-rose-300 bg-rose-50 px-1.5 py-0 text-[10px] font-medium text-rose-900"
                                >
                                  {subjectAbbreviation(subject.subjectName)}
                                </span>
                              ))}
                            </div>
                          )}
                          {student.finalExamSubjects.length > 0 && (
                            <p className="text-[10px] text-slate-500">
                              Finais ainda disponíveis: {student.finalExamSubjects.map((s) => subjectAbbreviation(s.subjectName)).join(", ")}
                            </p>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {showRetentionRiskList && (
        <section className="council-print-section mt-6">
          <div className="border-b border-slate-300 pb-1.5">
            <h2 className="text-sm font-bold text-amber-950">
              Risco de Retenção — Estudantes na Recuperação Final ({report.retentionRiskStudents.length})
            </h2>
            <p className="mt-0.5 text-[10px] text-slate-600">
              Retenção ainda reversível via recuperação final. <strong>Alto risco:</strong> precisa de nota &gt; {formatNum(HARD_FINAL_EXAM_THRESHOLD, 1)} na prova crítica ou depende de final liberada; <strong>Moderado:</strong> nota crítica ≤ {formatNum(HARD_FINAL_EXAM_THRESHOLD, 1)}.
            </p>
          </div>

          {report.retentionRiskStudents.length === 0 ? (
            <p className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs italic text-slate-600">
              Nenhum estudante em risco de retenção na recuperação final neste recorte.
            </p>
          ) : (
            <table className="mt-2 w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-400 bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-600">
                  <th className="px-2 py-1.5">Estudante</th>
                  {showClassColumn && <th className="w-[74px] px-2 py-1.5">Turma</th>}
                  <th className="w-[88px] px-2 py-1.5 text-center">Nível</th>
                  <th className="w-[150px] px-2 py-1.5">Condição para avançar</th>
                  <th className="px-2 py-1.5">Disciplinas na final / sem final</th>
                </tr>
              </thead>
              <tbody>
                {report.retentionRiskStudents.map((student) => (
                  <tr key={student.enrollmentId} className="print-avoid-break border-b border-slate-200 align-top">
                    <td className="px-2 py-1.5 font-medium text-slate-950">{student.studentName}</td>
                    {showClassColumn && <td className="px-2 py-1.5 text-slate-700">{student.className}</td>}
                    <td className="px-2 py-1.5 text-center">
                      <span
                        className={`inline-block whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                          student.highRisk
                            ? "border-rose-300 bg-rose-50 text-rose-900"
                            : "border-amber-300 bg-amber-50 text-amber-950"
                        }`}
                      >
                        {student.highRisk ? "Alto risco" : "Moderado"}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-[11px] leading-snug text-slate-700">
                      <p className="font-medium text-slate-900">
                        Vencer {student.neededPasses} de {student.totalFinalExams} {student.totalFinalExams === 1 ? "final" : "finais"}
                      </p>
                      <p className="text-[10px] text-slate-600">
                        {student.criticalIsAllowedFinal
                          ? "Depende de final liberada"
                          : student.criticalRequiredGrade !== null
                            ? `Nota crítica: ${formatNum(student.criticalRequiredGrade, 1)}`
                            : "—"}
                      </p>
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="space-y-1 text-[11px] leading-snug">
                        {student.finalExamSubjects.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="font-semibold text-amber-900">Final:</span>
                            {student.finalExamSubjects.map((subject) => (
                              <span
                                key={subject.subjectId}
                                className="inline-flex items-center gap-0.5 rounded border border-amber-300 bg-amber-50 px-1.5 py-0 text-[10px] text-amber-950"
                              >
                                <span>{subjectAbbreviation(subject.subjectName)}</span>
                                {subject.allowedFinalExam ? (
                                  <strong>lib.</strong>
                                ) : subject.requiredFinalExamGrade !== null ? (
                                  <strong className="tabular-nums">{formatNum(subject.requiredFinalExamGrade, 1)}</strong>
                                ) : null}
                              </span>
                            ))}
                          </div>
                        )}
                        {student.failedSubjects.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="font-semibold text-rose-900">Sem final:</span>
                            {student.failedSubjects.map((subject) => (
                              <span
                                key={subject.subjectId}
                                className="inline-flex items-center rounded border border-rose-300 bg-rose-50 px-1.5 py-0 text-[10px] font-medium text-rose-900"
                              >
                                {subjectAbbreviation(subject.subjectName)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {showPartialProgressionList && (
        <section className="council-print-section mt-6">
          <div className="border-b border-slate-300 pb-1.5">
            <h2 className="text-sm font-bold text-sky-950">
              Aprovados com Progressão Parcial ({report.partialProgressionStudents.length})
            </h2>
            <p className="mt-0.5 text-[10px] text-slate-600">
              Estudantes da 1ª e 2ª séries com até 4 pendências. Já contam como aprovados no fluxo escolar.
            </p>
          </div>
          {report.partialProgressionStudents.length === 0 ? (
            <p className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs italic text-slate-600">
              Nenhum estudante em progressão parcial neste recorte.
            </p>
          ) : (
            <table className="mt-2 w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-400 bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-600">
                  <th className="px-2 py-1.5">Estudante</th>
                  {showClassColumn && <th className="w-[74px] px-2 py-1.5">Turma</th>}
                  <th className="px-2 py-1.5">Pendências (finais / sem final)</th>
                </tr>
              </thead>
              <tbody>
                {report.partialProgressionStudents.map((student) => (
                  <tr key={student.enrollmentId} className="print-avoid-break border-b border-slate-200 align-top">
                    <td className="px-2 py-1.5 font-medium text-slate-950">{student.studentName}</td>
                    {showClassColumn && <td className="px-2 py-1.5 text-slate-700">{student.className}</td>}
                    <td className="px-2 py-1.5 text-[11px]">
                      <div className="flex flex-wrap items-center gap-1">
                        {student.finalExamSubjects.map((subject) => (
                          <span
                            key={subject.subjectId}
                            className="inline-flex items-center gap-0.5 rounded border border-amber-300 bg-amber-50 px-1.5 py-0 text-[10px] text-amber-950"
                          >
                            <span>{subjectAbbreviation(subject.subjectName)}</span>
                            {subject.requiredFinalExamGrade !== null && (
                              <strong className="tabular-nums">{formatNum(subject.requiredFinalExamGrade, 1)}</strong>
                            )}
                          </span>
                        ))}
                        {student.failedSubjects.map((subject) => (
                          <span
                            key={subject.subjectId}
                            className="inline-flex items-center rounded border border-rose-300 bg-rose-50 px-1.5 py-0 text-[10px] font-medium text-rose-900"
                          >
                            {subjectAbbreviation(subject.subjectName)} (sem final)
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {showApprovedList && (
        <section className="council-print-section mt-6">
          <div className="border-b border-slate-300 pb-1.5">
            <h2 className="text-sm font-bold text-emerald-950">
              Aprovados ({report.approvedStudents.length})
            </h2>
          </div>
          {report.approvedStudents.length === 0 ? (
            <p className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs italic text-slate-600">
              Nenhum estudante aprovado neste recorte.
            </p>
          ) : (
            <table className="mt-2 w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-400 bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-600">
                  <th className="px-2 py-1.5">Estudante</th>
                  {showClassColumn && <th className="w-[74px] px-2 py-1.5">Turma</th>}
                  <th className="w-[180px] px-2 py-1.5 text-right">Situação</th>
                </tr>
              </thead>
              <tbody>
                {report.approvedStudents.map((student) => (
                  <tr key={student.enrollmentId} className="print-avoid-break border-b border-slate-200">
                    <td className="px-2 py-1.5 font-medium text-slate-950">{student.studentName}</td>
                    {showClassColumn && <td className="px-2 py-1.5 text-slate-700">{student.className}</td>}
                    <td className="px-2 py-1.5 text-right text-[11px]">
                      {student.approvedWithAdjustment ? (
                        <span className="inline-block rounded border border-sky-300 bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-900">
                          Aprovado com ajuste ({student.adjustmentCount})
                        </span>
                      ) : (
                        <span className="inline-block rounded border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-900">
                          Aprovado direto
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {mode === "general" && report.byGrade.length > 0 && (
        <section className="council-print-section mt-6">
          <h2 className="border-b border-slate-300 pb-1.5 text-sm font-bold">Resumo de Fluxo por Série</h2>
          <table className="mt-2 w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-400 bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-600">
                <th className="px-2 py-1.5">Série</th>
                <th className="px-2 py-1.5 text-center">Turmas</th>
                <th className="px-2 py-1.5 text-center">Elegíveis</th>
                <th className="px-2 py-1.5 text-center">Aprovados</th>
                <th className="px-2 py-1.5 text-center">Prog. Parcial</th>
                <th className="px-2 py-1.5 text-center">Risco Retenção</th>
                <th className="px-2 py-1.5 text-center">Efetiv. Reprov.</th>
                <th className="px-2 py-1.5 text-center">Fluxo Garantido</th>
                <th className="px-2 py-1.5 text-center">Fluxo Máx.</th>
              </tr>
            </thead>
            <tbody>
              {report.byGrade.map((grade) => (
                <tr key={String(grade.gradeLevel)} className="print-avoid-break border-b border-slate-200">
                  <td className="px-2 py-1.5 font-semibold text-slate-900">{grade.label}</td>
                  <td className="px-2 py-1.5 text-center tabular-nums text-slate-600">{grade.classCount}</td>
                  <FlowMetricsCells metrics={grade.metrics} />
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="print-avoid-break border-t-2 border-slate-400 bg-slate-100/80 font-semibold">
                <td className="px-2 py-1.5 text-slate-950">Total Geral</td>
                <td className="px-2 py-1.5 text-center tabular-nums text-slate-700">{report.byClass.length}</td>
                <FlowMetricsCells metrics={overall} />
              </tr>
            </tfoot>
          </table>
          <p className="mt-1 text-[10px] text-slate-500">
            Legenda de Efetiv. Reprov.: <strong>N</strong> = Nota (definitivo), <strong>F</strong> = Frequência (&lt; 75%), <strong>D</strong> = Desistente.
          </p>
        </section>
      )}

      {mode === "general" && report.byClass.length > 1 && (
        <section className="council-print-section mt-6">
          <h2 className="border-b border-slate-300 pb-1.5 text-sm font-bold">Resumo de Fluxo por Turma</h2>
          <table className="mt-2 w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-400 bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-600">
                <th className="px-2 py-1.5">Turma</th>
                <th className="px-2 py-1.5">Série</th>
                <th className="px-2 py-1.5 text-center">Elegíveis</th>
                <th className="px-2 py-1.5 text-center">Aprovados</th>
                <th className="px-2 py-1.5 text-center">Prog. Parcial</th>
                <th className="px-2 py-1.5 text-center">Risco Retenção</th>
                <th className="px-2 py-1.5 text-center">Efetiv. Reprov.</th>
                <th className="px-2 py-1.5 text-center">Fluxo Garantido</th>
                <th className="px-2 py-1.5 text-center">Fluxo Máx.</th>
              </tr>
            </thead>
            <tbody>
              {report.byClass.map((cls) => (
                <tr key={cls.classId} className="print-avoid-break border-b border-slate-200">
                  <td className="px-2 py-1.5 font-semibold text-slate-900">{cls.className}</td>
                  <td className="px-2 py-1.5 text-slate-600">{cls.gradeLabel}</td>
                  <FlowMetricsCells metrics={cls.metrics} />
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="print-avoid-break border-t-2 border-slate-400 bg-slate-100/80 font-semibold">
                <td className="px-2 py-1.5 text-slate-950" colSpan={2}>Total Geral ({report.byClass.length} turmas)</td>
                <FlowMetricsCells metrics={overall} />
              </tr>
            </tfoot>
          </table>
        </section>
      )}

      <p className="mt-8 border-t border-slate-300 pt-2 text-[10px] leading-relaxed text-slate-600">
        Documento gerencial do Conselho de Classe do 4º Bimestre. Fluxo garantido considera Aprovados, Progressão Parcial (1ª e 2ª séries) e estudantes sem resultado já garantidos no limite de 4 pendências. Estudantes em Risco de Retenção ainda podem avançar por meio da recuperação final e não são contabilizados como reprovação definitiva.
      </p>
    </>
  );
}
