"use client";

import Image from "next/image";
import { SCHOOL_LOCATION, SCHOOL_NAME } from "@/constants/main/school";
import { evaluateFinalStudent, finalStatusLabel, summarizeFinalCouncil } from "@/lib/class-council/finalCouncil";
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
  adjustmentSource: "manual" | "itinerary";
  accumulatedPoints: number;
  annualAverage: number | null;
  missingPoints: number;
};

export type FinalCouncilGeneralPrintData = {
  council: {
    id: string;
    school_year: number;
    term: number;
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

export function GradeAdjustmentsPrintDocument({
  title,
  subtitle,
  items,
}: {
  title: string;
  subtitle: string;
  items: GradeAdjustmentReportItem[];
}) {
  const groupedByClass = new Map<string, { className: string; officialCode: string; bySubject: Map<string, { subjectName: string; teacherName: string | null; rows: GradeAdjustmentReportItem[] }> }>();
  for (const item of items) {
    const classGroup = groupedByClass.get(item.classId) ?? { className: item.className, officialCode: item.officialCode, bySubject: new Map() };
    const subjectGroup = classGroup.bySubject.get(item.subjectId) ?? { subjectName: item.subjectName, teacherName: item.teacherName, rows: [] };
    subjectGroup.rows.push(item);
    classGroup.bySubject.set(item.subjectId, subjectGroup);
    groupedByClass.set(item.classId, classGroup);
  }

  const uniqueStudents = new Set(items.map((item) => item.enrollmentId)).size;
  const manualCount = items.filter((item) => item.adjustmentSource === "manual").length;
  const itineraryCount = items.filter((item) => item.adjustmentSource === "itinerary").length;

  return (
    <>
      <PrintHeader title={title} subtitle={subtitle} />
      <section className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        <Metric value={items.length} label="Total de ajustes" />
        <Metric value={uniqueStudents} label="Estudantes envolvidos" />
        <Metric value={manualCount} label="Deliberação do conselho" />
        <Metric value={itineraryCount} label="Itinerários formativos" />
      </section>

      {items.length === 0 ? (
        <p className="mt-6 text-sm italic text-slate-500">Nenhuma disciplina marcada para ajuste de nota.</p>
      ) : (
        <div className="mt-6 space-y-6">
          {[...groupedByClass.values()]
            .sort((a, b) => a.className.localeCompare(b.className, "pt-BR"))
            .map((classGroup) => (
              <section key={classGroup.className} className="council-print-section">
                <h2 className="border-b-2 border-slate-400 pb-1.5 font-bold">
                  Turma {classGroup.className}{classGroup.officialCode ? ` (${classGroup.officialCode})` : ""}
                </h2>
                <div className="mt-3 space-y-4">
                  {[...classGroup.bySubject.values()]
                    .sort((a, b) => a.subjectName.localeCompare(b.subjectName, "pt-BR"))
                    .map((subjectGroup) => (
                      <div key={subjectGroup.subjectName} className="print-avoid-break rounded-lg border border-slate-300">
                        <div className="flex items-center justify-between gap-3 border-b border-slate-300 bg-slate-50 px-3 py-2 text-xs">
                          <strong>{subjectGroup.subjectName}</strong>
                          <span className="text-slate-600">
                            {subjectGroup.teacherName ? `Professor(a): ${subjectGroup.teacherName}` : "Professor não informado"} · {subjectGroup.rows.length} {subjectGroup.rows.length === 1 ? "ajuste" : "ajustes"}
                          </span>
                        </div>
                        <table className="w-full border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-500">
                              <th className="px-3 py-1.5">Estudante</th>
                              <th className="px-2 py-1.5">Matrícula</th>
                              <th className="px-2 py-1.5 text-center">Soma atual</th>
                              <th className="px-2 py-1.5 text-center">Média anual</th>
                              <th className="px-2 py-1.5 text-center">Faltam p/ 24</th>
                              <th className="px-3 py-1.5 text-right">Origem</th>
                            </tr>
                          </thead>
                          <tbody>
                            {subjectGroup.rows
                              .sort((a, b) => a.studentName.localeCompare(b.studentName, "pt-BR"))
                              .map((row) => (
                                <tr key={`${row.enrollmentId}-${row.subjectId}`} className="border-b border-slate-100 last:border-0">
                                  <td className="px-3 py-1.5 font-medium">{row.studentName}</td>
                                  <td className="px-2 py-1.5 text-slate-600">{row.enrollmentNumber}</td>
                                  <td className="px-2 py-1.5 text-center tabular-nums">{formatNum(row.accumulatedPoints, 1)}</td>
                                  <td className="px-2 py-1.5 text-center tabular-nums">{formatNum(row.annualAverage, 1, 1)}</td>
                                  <td className="px-2 py-1.5 text-center font-bold tabular-nums">{formatNum(row.missingPoints, 1)}</td>
                                  <td className="px-3 py-1.5 text-right text-slate-600">
                                    {row.adjustmentSource === "itinerary" ? "Itinerário" : "Conselho"}
                                  </td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>
                    ))}
                </div>
              </section>
            ))}
        </div>
      )}

      <p className="mt-8 border-t border-slate-300 pt-2 text-[10px] text-slate-500">Documento gerado pelo Felix Hub.</p>
    </>
  );
}
