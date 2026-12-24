"use client";

import Image from "next/image";
import { SCHOOL_LOCATION, SCHOOL_NAME } from "@/constants/main/school";
import { shortSubjectName } from "@/lib/class-council/presentation";
import {
  monitoringActionLabel,
  type ClassMonitoringReportGroup,
  type TeacherMonitoringGroup,
} from "@/lib/class-council/monitoringReports";
import type { ClosingCouncilStatus } from "@/types/class-council";
import type { MonitoringTeacherAction } from "@/types/closing-monitoring";

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatGrade(value: number | null, raw?: string | null): string {
  if (value !== null) {
    return value.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  }
  if (raw && !/^[-–—*]+$/.test(raw)) return raw;
  return "—";
}

function pluralStudents(count: number): string {
  return count === 1 ? "1 aluno" : `${count} alunos`;
}

function actionBadgeClass(action: MonitoringTeacherAction): string {
  if (action === "approve") return "border border-emerald-300 bg-emerald-50 text-emerald-900";
  if (action === "fail") return "border border-rose-300 bg-rose-50 text-rose-900";
  return "border border-amber-300 bg-amber-50 text-amber-900";
}

function overallStatusBadgeClass(status: ClosingCouncilStatus | null): string {
  if (status === "approved") return "border border-emerald-200 bg-emerald-50 text-emerald-900";
  if (status === "partial_progression") return "border border-amber-200 bg-amber-50 text-amber-900";
  if (status === "conditional_approval") return "border border-violet-200 bg-violet-50 text-violet-900";
  if (status === "pending_decision") return "border border-orange-200 bg-orange-50 text-orange-900";
  if (status === "failed_grade" || status === "failed_attendance" || status === "dropout") {
    return "border border-rose-200 bg-rose-50 text-rose-900";
  }
  return "border border-slate-200 bg-slate-50 text-slate-700";
}

function compactCouncilStatusLabel(status: ClosingCouncilStatus | null, fallback: string): string {
  if (status === "partial_progression") return "Progressão parcial";
  return fallback;
}

function shouldShowFailedSubjects(status: ClosingCouncilStatus | null): boolean {
  return status === "partial_progression" || status === "failed_grade" || status === "failed_attendance";
}

function PrintDocumentHeader({
  title,
  subtitle,
  compactHeader = false,
}: {
  title: string;
  subtitle: string;
  compactHeader?: boolean;
}) {
  return (
    <header
      className={`council-print-header flex items-center gap-4 border-b-2 border-slate-900 ${
        compactHeader ? "mb-4 pb-3" : "mb-5 pb-4"
      }`}
    >
      <Image
        src="/logo_escola.png"
        alt={`Logo da ${SCHOOL_NAME}`}
        width={compactHeader ? 48 : 60}
        height={compactHeader ? 48 : 60}
        className={`council-print-logo object-contain ${compactHeader ? "h-12 w-12" : "h-14 w-14"}`}
        unoptimized
      />
      <div>
        <p className="text-xs font-bold uppercase tracking-wide text-slate-800">{SCHOOL_NAME}</p>
        <p className="text-[11px] text-slate-600">{SCHOOL_LOCATION}</p>
        <h1 className="mt-1.5 text-lg font-bold leading-tight text-slate-950">{title}</h1>
        <p className="mt-0.5 text-xs text-slate-600">{subtitle}</p>
      </div>
    </header>
  );
}

export function MonitoringSummaryPrintDocument({
  schoolYear,
  generatedLabel,
  groupBy,
  teachers,
  classes,
  pendingClassesCount,
}: {
  schoolYear: number;
  generatedLabel: string;
  groupBy: "teacher" | "class";
  teachers: readonly TeacherMonitoringGroup[];
  classes: readonly ClassMonitoringReportGroup[];
  pendingClassesCount: number;
}) {
  const totalAdjustments =
    groupBy === "teacher"
      ? teachers.reduce((sum, item) => sum + item.totalAdjustments, 0)
      : classes.reduce((sum, item) => sum + item.totalAdjustments, 0);

  return (
    <>
      <PrintDocumentHeader
        title="Resumo de Pendências de Lançamento no SAGEAL"
        subtitle={`Conselho Final ${schoolYear} · ${groupBy === "teacher" ? "Agrupado por professor" : "Agrupado por turma"} · Gerado em ${generatedLabel}`}
      />

      <p className="mb-4 text-xs text-slate-700">
        Resumo para conferência rápida (sem nomes de estudantes e sem notas). Total de{" "}
        <strong className="tabular-nums">{pluralStudents(totalAdjustments)}</strong> com ajuste pendente no SAGEAL
        {pendingClassesCount > 0
          ? ` · ainda faltam mapas de ${pendingClassesCount} ${pendingClassesCount === 1 ? "turma" : "turmas"}.`
          : "."}
      </p>

      {groupBy === "teacher" ? (
        teachers.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
            Nenhuma pendência de ajuste encontrada nos filtros selecionados.
          </p>
        ) : (
          <div className="space-y-3">
            {teachers.map((teacher) => (
              <section
                key={teacher.teacherKey}
                className="print-avoid-break overflow-hidden rounded-lg border border-slate-300"
              >
                <div className="flex items-center justify-between gap-2 border-b border-slate-300 bg-slate-100 px-3 py-2">
                  <h2 className="text-sm font-bold text-slate-950">{teacher.teacherName}</h2>
                  <span className="text-xs font-semibold text-slate-700 tabular-nums">
                    {teacher.classCount} {teacher.classCount === 1 ? "turma" : "turmas"} ·{" "}
                    {pluralStudents(teacher.totalAdjustments)}
                  </span>
                </div>
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-[11px] text-slate-600">
                      <th className="w-24 px-3 py-1.5">Turma</th>
                      <th className="px-3 py-1.5">Disciplina</th>
                      <th className="w-36 px-3 py-1.5 text-right">Faltam ajustar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {teacher.classes.flatMap((cls) =>
                      cls.subjects.map((subject, index) => (
                        <tr key={`${cls.classId}-${subject.subjectKey}`}>
                          <td className="px-3 py-1.5 font-bold text-slate-900">
                            {index === 0 ? cls.displayName : ""}
                          </td>
                          <td className="px-3 py-1.5 text-slate-800">{subject.shortName}</td>
                          <td className="px-3 py-1.5 text-right font-semibold text-slate-900 tabular-nums">
                            {pluralStudents(subject.studentCount)}
                          </td>
                        </tr>
                      )),
                    )}
                  </tbody>
                </table>
              </section>
            ))}
          </div>
        )
      ) : classes.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
          Nenhuma pendência de ajuste encontrada nos filtros selecionados.
        </p>
      ) : (
        <div className="space-y-3">
          {classes.map((cls) => (
            <section
              key={cls.classId}
              className="print-avoid-break overflow-hidden rounded-lg border border-slate-300"
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-300 bg-slate-100 px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex rounded bg-slate-900 px-2 py-0.5 text-xs font-bold text-white">
                    {cls.displayName}
                  </span>
                  <span className="font-mono text-[11px] text-slate-600">{cls.officialCode}</span>
                </div>
                <span className="text-xs font-semibold text-slate-700 tabular-nums">
                  {pluralStudents(cls.totalAdjustments)} a ajustar
                </span>
              </div>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-[11px] text-slate-600">
                    <th className="px-3 py-1.5">Disciplina</th>
                    <th className="px-3 py-1.5">Professor</th>
                    <th className="w-36 px-3 py-1.5 text-right">Faltam ajustar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {cls.subjects.map((subject) => (
                    <tr key={subject.subjectKey}>
                      <td className="px-3 py-1.5 font-medium text-slate-900">{subject.shortName}</td>
                      <td className="px-3 py-1.5 text-slate-700">{subject.teacherName}</td>
                      <td className="px-3 py-1.5 text-right font-semibold text-slate-900 tabular-nums">
                        {pluralStudents(subject.studentCount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
        </div>
      )}

      <p className="mt-5 border-t border-slate-300 pt-2.5 text-[10px] text-slate-500">
        Documento gerado pelo FélixHub.
      </p>
    </>
  );
}

export function MonitoringDetailedByTeacherPrintDocument({
  schoolYear,
  generatedLabel,
  teachers,
  pageBreakByTeacher,
  showGrades,
}: {
  schoolYear: number;
  generatedLabel: string;
  teachers: readonly TeacherMonitoringGroup[];
  pageBreakByTeacher: boolean;
  showGrades: boolean;
}) {
  if (teachers.length === 0) {
    return (
      <>
        <PrintDocumentHeader
          title="Pendências de Lançamento no SAGEAL — Detalhado por Professor"
          subtitle={`Conselho Final ${schoolYear} · Gerado em ${generatedLabel}`}
        />
        <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
          Nenhuma pendência de ajuste encontrada nos filtros selecionados.
        </p>
      </>
    );
  }

  return (
    <>
      {!pageBreakByTeacher && (
        <PrintDocumentHeader
          title="Pendências de Lançamento no SAGEAL — Detalhado por Professor"
          subtitle={`Conselho Final ${schoolYear} · ${teachers.length} ${teachers.length === 1 ? "professor" : "professores"} · Gerado em ${generatedLabel}`}
        />
      )}

      {teachers.map((teacher, teacherIndex) => (
        <div
          key={teacher.teacherKey}
          className={
            pageBreakByTeacher && teacherIndex > 0
              ? "print-break-before mt-10 border-t-2 border-dashed border-slate-300 pt-8 print:mt-0 print:border-0 print:pt-0"
              : teacherIndex > 0
                ? "mt-6"
                : ""
          }
        >
          {pageBreakByTeacher && (
            <PrintDocumentHeader
              compactHeader
              title={`Ajustes no SAGEAL — ${teacher.teacherName}`}
              subtitle={`Conselho Final ${schoolYear} · ${teacher.classCount} ${teacher.classCount === 1 ? "turma" : "turmas"} · ${pluralStudents(teacher.totalAdjustments)} a ajustar · Gerado em ${generatedLabel}`}
            />
          )}

          {!pageBreakByTeacher && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b-2 border-slate-900 pb-1.5">
              <h2 className="text-base font-bold text-slate-950">{teacher.teacherName}</h2>
              <span className="text-xs font-semibold text-slate-600 tabular-nums">
                {teacher.classCount} {teacher.classCount === 1 ? "turma" : "turmas"} ·{" "}
                {pluralStudents(teacher.totalAdjustments)}
              </span>
            </div>
          )}

          <div className="space-y-4">
            {teacher.classes.map((cls) => (
              <section key={cls.classId} className="council-print-section">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 pb-1">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex rounded bg-slate-900 px-2 py-0.5 text-xs font-bold text-white">
                      {cls.displayName}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">{cls.officialCode}</span>
                  </div>
                  <span className="text-[10px] text-slate-500 tabular-nums">
                    Mapa de {formatDateTime(cls.lastUploadedAt)}
                  </span>
                </div>

                <div className="space-y-3">
                  {cls.subjects.map((subject) => (
                    <div
                      key={subject.subjectKey}
                      className="overflow-hidden rounded-lg border border-slate-300"
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-100/80 px-3 py-1.5">
                        <h3 className="text-xs font-bold text-slate-900">{subject.subjectName}</h3>
                        <span className="text-[11px] font-semibold text-slate-700 tabular-nums">
                          {pluralStudents(subject.studentCount)}
                        </span>
                      </div>

                      <table className="w-full border-collapse text-[11px] leading-snug">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-left text-[10px] text-slate-600">
                            <th className="px-2.5 py-1.5">Estudante</th>
                            <th className="w-36 px-2 py-1.5">Resultado geral</th>
                            <th className="w-28 px-2 py-1.5">Na disciplina</th>
                            {showGrades && <th className="w-44 px-2 py-1.5">Notas no SAGEAL</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {subject.rows.map((row) => (
                            <tr key={row.item.divergenceKey} className="print-avoid-break align-top">
                              <td className="px-2.5 py-1.5 font-medium text-slate-950">
                                {row.studentName}
                              </td>
                              <td className="px-2 py-1.5">
                                <span
                                  className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-medium ${overallStatusBadgeClass(row.councilStatus)}`}
                                >
                                  {compactCouncilStatusLabel(row.councilStatus, row.councilStatusLabel)}
                                </span>
                                {shouldShowFailedSubjects(row.councilStatus) && row.councilFailedSubjects.length > 0 && (
                                  <p className="mt-0.5 text-[9px] leading-tight text-slate-600">
                                    Repr.: {row.councilFailedSubjects.map((name) => shortSubjectName(name)).join(", ")}
                                  </p>
                                )}
                              </td>
                              <td className="px-2 py-1.5">
                                <span
                                  className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${actionBadgeClass(row.item.recommendedAction)}`}
                                >
                                  {monitoringActionLabel(row.item.recommendedAction)}
                                </span>
                              </td>
                              {showGrades && (
                                <td className="px-2 py-1.5 text-[10px] text-slate-700 tabular-nums">
                                  MA {formatGrade(row.item.ma)} · EF {formatGrade(row.item.ef, row.item.rawEf)} ·{" "}
                                  <strong>MF {formatGrade(row.item.mf, row.item.rawMf)}</strong>
                                </td>
                              )}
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

          {pageBreakByTeacher && (
            <p className="mt-6 border-t border-slate-300 pt-2 text-[10px] text-slate-500">
              Documento gerado pelo FélixHub · Conferência SAGEAL ({schoolYear}).
            </p>
          )}
        </div>
      ))}

      {!pageBreakByTeacher && (
        <p className="mt-6 border-t border-slate-300 pt-2 text-[10px] text-slate-500">
          Documento gerado pelo FélixHub · Conferência SAGEAL ({schoolYear}).
        </p>
      )}
    </>
  );
}

export function MonitoringDetailedByClassPrintDocument({
  schoolYear,
  generatedLabel,
  classes,
  pageBreakByClass,
  showGrades,
}: {
  schoolYear: number;
  generatedLabel: string;
  classes: readonly ClassMonitoringReportGroup[];
  pageBreakByClass: boolean;
  showGrades: boolean;
}) {
  if (classes.length === 0) {
    return (
      <>
        <PrintDocumentHeader
          title="Pendências de Lançamento no SAGEAL — Detalhado por Turma"
          subtitle={`Conselho Final ${schoolYear} · Gerado em ${generatedLabel}`}
        />
        <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
          Nenhuma pendência de ajuste encontrada nos filtros selecionados.
        </p>
      </>
    );
  }

  return (
    <>
      {!pageBreakByClass && (
        <PrintDocumentHeader
          title="Pendências de Lançamento no SAGEAL — Detalhado por Turma"
          subtitle={`Conselho Final ${schoolYear} · ${classes.length} ${classes.length === 1 ? "turma" : "turmas"} · Gerado em ${generatedLabel}`}
        />
      )}

      {classes.map((cls, classIndex) => (
        <div
          key={cls.classId}
          className={
            pageBreakByClass && classIndex > 0
              ? "print-break-before mt-10 border-t-2 border-dashed border-slate-300 pt-8 print:mt-0 print:border-0 print:pt-0"
              : classIndex > 0
                ? "mt-6"
                : ""
          }
        >
          {pageBreakByClass && (
            <PrintDocumentHeader
              compactHeader
              title={`Ajustes no SAGEAL — Turma ${cls.displayName}`}
              subtitle={`Conselho Final ${schoolYear} · ${cls.officialCode} · ${pluralStudents(cls.totalAdjustments)} a ajustar · Mapa de ${formatDateTime(cls.lastUploadedAt)}`}
            />
          )}

          {!pageBreakByClass && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b-2 border-slate-900 pb-1.5">
              <div className="flex items-center gap-2">
                <span className="inline-flex rounded bg-slate-900 px-2.5 py-0.5 text-sm font-bold text-white">
                  {cls.displayName}
                </span>
                <span className="font-mono text-xs text-slate-600">{cls.officialCode}</span>
              </div>
              <span className="text-xs text-slate-600 tabular-nums">
                {pluralStudents(cls.totalAdjustments)} · Mapa de {formatDateTime(cls.lastUploadedAt)}
              </span>
            </div>
          )}

          <div className="space-y-3">
            {cls.subjects.map((subject) => (
              <section
                key={subject.subjectKey}
                className="overflow-hidden rounded-lg border border-slate-300"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-100/80 px-3 py-1.5">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900">{subject.subjectName}</h3>
                    <p className="text-[10px] text-slate-600">Professor(a): {subject.teacherName}</p>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-700 tabular-nums">
                    {pluralStudents(subject.studentCount)}
                  </span>
                </div>

                <table className="w-full border-collapse text-[11px] leading-snug">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left text-[10px] text-slate-600">
                      <th className="px-2.5 py-1.5">Estudante</th>
                      <th className="w-36 px-2 py-1.5">Resultado geral</th>
                      <th className="w-28 px-2 py-1.5">Na disciplina</th>
                      {showGrades && <th className="w-44 px-2 py-1.5">Notas no SAGEAL</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {subject.rows.map((row) => (
                      <tr key={row.item.divergenceKey} className="print-avoid-break align-top">
                        <td className="px-2.5 py-1.5 font-medium text-slate-950">{row.studentName}</td>
                        <td className="px-2 py-1.5">
                          <span
                            className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-medium ${overallStatusBadgeClass(row.councilStatus)}`}
                          >
                            {compactCouncilStatusLabel(row.councilStatus, row.councilStatusLabel)}
                          </span>
                          {shouldShowFailedSubjects(row.councilStatus) && row.councilFailedSubjects.length > 0 && (
                            <p className="mt-0.5 text-[9px] leading-tight text-slate-600">
                              Repr.: {row.councilFailedSubjects.map((name) => shortSubjectName(name)).join(", ")}
                            </p>
                          )}
                        </td>
                        <td className="px-2 py-1.5">
                          <span
                            className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${actionBadgeClass(row.item.recommendedAction)}`}
                          >
                            {monitoringActionLabel(row.item.recommendedAction)}
                          </span>
                        </td>
                        {showGrades && (
                          <td className="px-2 py-1.5 text-[10px] text-slate-700 tabular-nums">
                            MA {formatGrade(row.item.ma)} · EF {formatGrade(row.item.ef, row.item.rawEf)} ·{" "}
                            <strong>MF {formatGrade(row.item.mf, row.item.rawMf)}</strong>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            ))}
          </div>

          {pageBreakByClass && (
            <p className="mt-6 border-t border-slate-300 pt-2 text-[10px] text-slate-500">
              Documento gerado pelo FélixHub · Conferência SAGEAL ({schoolYear}).
            </p>
          )}
        </div>
      ))}

      {!pageBreakByClass && (
        <p className="mt-6 border-t border-slate-300 pt-2 text-[10px] text-slate-500">
          Documento gerado pelo FélixHub · Conferência SAGEAL ({schoolYear}).
        </p>
      )}
    </>
  );
}
