"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, AlertTriangle, Check, CheckCheck, ChevronLeft, ChevronRight, Info, Loader2, Printer, RotateCcw, Wand2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { FinalStatusBadge, FlowTargetBar } from "@/components/class-council/FinalCouncilWidgets";
import { councilFetch } from "@/lib/class-council/client";
import { finalStatusLabel, finalSubjectStatusLabel } from "@/lib/class-council/finalCouncil";
import { shortSubjectName } from "@/lib/class-council/presentation";
import type {
  AttendanceSituation,
  ClassWorkspaceData,
  FinalCouncilSummary,
  FinalResultOverride,
  FinalStudentEvaluation,
  FinalSubjectEvaluation,
  Result,
  Student,
} from "@/types/class-council";

export type FinalStudentDraft = {
  discussed: boolean;
  attendanceSituation: AttendanceSituation;
  finalResultOverride: FinalResultOverride | null;
  nextYearNotes: string;
  gradeAdjustmentSubjectIds: string[];
  allowFinalExamSubjectIds: string[];
};

type SaveState = "idle" | "saving" | "saved" | "error";

function formatGradeCell(result: Result | undefined): string {
  if (!result) return "—";
  if (result.grade !== null) return result.grade.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  return result.grade_marker ?? "—";
}

function formatNum(value: number | null, minDigits = 1, maxDigits = 2): string {
  if (value === null) return "—";
  return value.toLocaleString("pt-BR", { minimumFractionDigits: minDigits, maximumFractionDigits: maxDigits });
}

function SaveIndicator({ state, retry }: { state: SaveState; retry: () => void }) {
  if (state === "saving") return <span className="flex items-center gap-1 text-sm text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" />Salvando</span>;
  if (state === "saved") return <span className="flex items-center gap-1 text-sm text-emerald-700 dark:text-emerald-400"><Check className="h-3 w-3" />Salvo</span>;
  if (state === "error") return <button type="button" onClick={retry} className="flex items-center gap-1 text-sm text-destructive"><AlertCircle className="h-3 w-3" />Erro ao salvar · tentar novamente</button>;
  return null;
}

function interactiveSubjectStatusLabel(subject: FinalSubjectEvaluation): string {
  if (subject.needsAdjustment) {
    return subject.adjustmentSource === "itinerary" ? "Aprovado (Itinerário)" : "Aprovado (Conselho)";
  }
  if (subject.allowedFinalExam) {
    return "Final liberada";
  }
  if (subject.optimisticApproval) {
    return "Aprovado (proj.)";
  }
  return finalSubjectStatusLabel(subject);
}

function resultSelectToneClass(status: FinalStudentEvaluation["status"]): string {
  if (status === "approved") {
    return "border-emerald-400 bg-emerald-50/90 text-emerald-950 hover:bg-emerald-100/70 focus:ring-emerald-500/30 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-100";
  }
  if (status === "partial_progression") {
    return "border-amber-400 bg-amber-50/90 text-amber-950 hover:bg-amber-100/70 focus:ring-amber-500/30 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-100";
  }
  if (status === "no_result") {
    return "border-slate-400 bg-white text-slate-900 hover:bg-slate-50 focus:ring-slate-400/30 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100";
  }
  if (status === "transferred") {
    return "border-sky-400 bg-sky-50/90 text-sky-950 hover:bg-sky-100/70 focus:ring-sky-500/30 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-100";
  }
  return "border-rose-400 bg-rose-50/90 text-rose-950 hover:bg-rose-100/70 focus:ring-rose-500/30 dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-100";
}

function resultDotClass(status: FinalStudentEvaluation["status"]): string {
  if (status === "approved") return "bg-emerald-500";
  if (status === "partial_progression") return "bg-amber-500";
  if (status === "no_result") return "bg-slate-400";
  if (status === "transferred") return "bg-sky-500";
  return "bg-rose-500";
}

function subjectBadgeClass(subject: FinalSubjectEvaluation): string {
  if (subject.needsAdjustment) {
    return subject.adjustmentSource === "itinerary"
      ? "border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-200"
      : "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200";
  }
  if (subject.allowedFinalExam) {
    return "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200";
  }
  if (subject.optimisticApproval) {
    return "border-dashed border-emerald-300 bg-emerald-50/70 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300";
  }
  if (subject.rawStatus === "approved") {
    return "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300";
  }
  if (subject.rawStatus === "final_exam") {
    return subject.hardFinalExam
      ? "border-orange-300 bg-orange-50 text-orange-900 dark:border-orange-800 dark:bg-orange-950/40 dark:text-orange-200"
      : "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200";
  }
  if (subject.rawStatus === "failed") {
    return "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200";
  }
  return "border-slate-300 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300";
}

export function FinalStudentPanel({
  student,
  evaluation,
  considerItineraries,
  className,
  draft,
  readOnly,
  state,
  updateDraft,
  retry,
  previous,
  next,
  councilId,
  classId,
}: {
  student: Student;
  evaluation: FinalStudentEvaluation;
  considerItineraries: boolean;
  className: string;
  draft: FinalStudentDraft;
  readOnly: boolean;
  state: SaveState;
  updateDraft: (patch: Partial<FinalStudentDraft>) => void;
  retry: () => void;
  previous?: () => void;
  next?: () => void;
  councilId: string;
  classId: string;
}) {
  const identitySentinelRef = useRef<HTMLDivElement>(null);
  const [identityIsFloating, setIdentityIsFloating] = useState(false);

  useEffect(() => {
    const sentinel = identitySentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(([entry]) => setIdentityIsFloating(!entry.isIntersecting), { rootMargin: "-96px 0px 0px 0px" });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [student.enrollmentId]);

  const isThirdGrade = evaluation.gradeLevel === 3;
  const printBlocked = state === "saving" || state === "error";
  const adjustablePendingIds = [...evaluation.finalExamSubjects, ...evaluation.failedSubjects].map((item) => item.subjectId);
  const hasManualAdjustments = draft.gradeAdjustmentSubjectIds.length > 0 || draft.allowFinalExamSubjectIds.length > 0;
  const isInactiveLink = evaluation.status === "dropout" || evaluation.status === "transferred";

  function toggleSubjectAdjustment(subjectId: string) {
    if (readOnly) return;
    const exists = draft.gradeAdjustmentSubjectIds.includes(subjectId);
    const nextApproveIds = exists
      ? draft.gradeAdjustmentSubjectIds.filter((id) => id !== subjectId)
      : [...draft.gradeAdjustmentSubjectIds, subjectId];
    const nextAllowFinalIds = exists
      ? draft.allowFinalExamSubjectIds
      : draft.allowFinalExamSubjectIds.filter((id) => id !== subjectId);
    updateDraft({
      gradeAdjustmentSubjectIds: nextApproveIds,
      allowFinalExamSubjectIds: nextAllowFinalIds,
    });
  }

  function toggleAllowFinalExam(subjectId: string) {
    if (readOnly) return;
    const exists = draft.allowFinalExamSubjectIds.includes(subjectId);
    const nextAllowFinalIds = exists
      ? draft.allowFinalExamSubjectIds.filter((id) => id !== subjectId)
      : [...draft.allowFinalExamSubjectIds, subjectId];
    const nextApproveIds = exists
      ? draft.gradeAdjustmentSubjectIds
      : draft.gradeAdjustmentSubjectIds.filter((id) => id !== subjectId);
    updateDraft({
      gradeAdjustmentSubjectIds: nextApproveIds,
      allowFinalExamSubjectIds: nextAllowFinalIds,
    });
  }

  function approveWithAdjustments() {
    if (readOnly) return;
    const merged = [...new Set([...draft.gradeAdjustmentSubjectIds, ...adjustablePendingIds])];
    const mergedSet = new Set(merged);
    updateDraft({
      gradeAdjustmentSubjectIds: merged,
      allowFinalExamSubjectIds: draft.allowFinalExamSubjectIds.filter((id) => !mergedSet.has(id)),
      finalResultOverride: evaluation.automaticStatus === "failed_attendance" ? "approved" : null,
    });
  }

  function clearManualAdjustments() {
    if (readOnly) return;
    updateDraft({ gradeAdjustmentSubjectIds: [], allowFinalExamSubjectIds: [] });
  }

  function handleOverrideChange(value: string) {
    if (readOnly) return;
    if (value === "auto") {
      updateDraft({ finalResultOverride: null });
      return;
    }
    const nextOverride = value as FinalResultOverride;
    if (nextOverride === "approved" && adjustablePendingIds.length > 0) {
      const merged = [...new Set([...draft.gradeAdjustmentSubjectIds, ...adjustablePendingIds])];
      const mergedSet = new Set(merged);
      updateDraft({
        gradeAdjustmentSubjectIds: merged,
        allowFinalExamSubjectIds: draft.allowFinalExamSubjectIds.filter((id) => !mergedSet.has(id)),
        finalResultOverride: evaluation.automaticStatus === "failed_attendance" ? "approved" : null,
      });
      return;
    }
    updateDraft({ finalResultOverride: nextOverride });
  }

  const enrollmentStatusNormalized = student.enrollmentStatus?.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("pt-BR");
  const hasExceptionalEnrollmentStatus = Boolean(student.enrollmentStatus?.trim()) && enrollmentStatusNormalized !== "matriculado";

  return (
    <article className="min-w-0 p-4 sm:p-6">
      <div ref={identitySentinelRef} className="h-px" aria-hidden="true" />
      <div className="relative sticky top-20 z-20 mb-5">
        {identityIsFloating && (
          <div aria-hidden="true" className="pointer-events-none absolute -left-px -right-px top-1/2 z-0 h-20 -translate-y-full bg-gradient-to-b from-background/80 via-background/95 to-background dark:hidden" />
        )}
        <div className={`relative z-10 flex flex-wrap items-start justify-between gap-3 transition-all duration-200 ${identityIsFloating ? "rounded-xl border bg-background p-3 shadow-lg dark:bg-card" : "bg-transparent"}`}>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold">{student.name}</h2>
              {student.isPcd && (
                <Badge variant="secondary" className="border-blue-200 bg-blue-100 text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-300">
                  PCD
                </Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              Matrícula {student.enrollmentNumber} · Frequência{" "}
              <span className={typeof student.attendanceRate === "number" && student.attendanceRate < 75 ? "font-semibold text-rose-600 dark:text-rose-400" : ""}>
                {student.attendanceRate === null ? "não informada" : `${student.attendanceRate.toLocaleString("pt-BR")}%`}
              </span>{" "}
              · Raça/cor: {student.raceColor?.trim() || "não informada"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <SaveIndicator state={state} retry={retry} />
            {printBlocked ? (
              <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" disabled aria-label="Aguarde o salvamento para imprimir">
                <Printer className="h-4 w-4" />
              </Button>
            ) : (
              <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-foreground" asChild>
                <Link href={`/hub/conselhos/${councilId}/turmas/${classId}/estudantes/imprimir?student=${encodeURIComponent(student.enrollmentId)}`} aria-label={`Imprimir resultados de ${student.name}`} title={`Imprimir resultados de ${student.name}`}>
                  <Printer className="h-4 w-4" />
                </Link>
              </Button>
            )}
            <Badge variant="outline" className="max-w-40 truncate px-3 py-1 text-sm font-semibold" title={className}>
              {className}
            </Badge>
            <Button variant="outline" size="icon" disabled={!previous} onClick={previous} aria-label="Estudante anterior">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button variant="outline" size="icon" disabled={!next} onClick={next} aria-label="Próximo estudante">
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>

      {/* Card de Projeção do Resultado Final */}
      <section className={`mb-4 rounded-xl border px-4 py-3 ${
        evaluation.status === "approved"
          ? "border-emerald-200 bg-emerald-50/50 dark:border-emerald-900 dark:bg-emerald-950/20"
          : evaluation.status === "partial_progression"
            ? "border-amber-200 bg-amber-50/50 dark:border-amber-900 dark:bg-amber-950/20"
            : evaluation.status === "no_result"
              ? "border-slate-300 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-900/50"
              : evaluation.status === "transferred"
                ? "border-sky-200 bg-sky-50/50 dark:border-sky-900 dark:bg-sky-950/20"
                : "border-rose-200 bg-rose-50/50 dark:border-rose-900 dark:bg-rose-950/20"
      }`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <FinalStatusBadge evaluation={evaluation} />
            <span className="text-xs text-muted-foreground">
              {evaluation.status === "no_result"
                ? evaluation.reasonLabel ?? "Aguardando lançamento de notas"
                : evaluation.status === "failed_attendance"
                  ? evaluation.reasonLabel ?? "Frequência abaixo de 75%"
                  : evaluation.certainty === "defined"
                    ? "Resultado definido"
                    : "Indefinido · depende da final"}
            </span>
            {evaluation.isManualOverride && (
              <Badge variant="secondary" className="px-1.5 py-0 text-[11px]">
                Manual
              </Badge>
            )}
          </div>

          {!readOnly && !isInactiveLink && (
            <div className="w-[232px] shrink-0">
              <Select
                value={draft.finalResultOverride ?? "auto"}
                onValueChange={handleOverrideChange}
              >
                <SelectTrigger
                  aria-label="Resultado final do estudante"
                  className={`h-9 w-full border-[1.5px] px-3 text-[13px] font-semibold shadow-xs transition-colors ${resultSelectToneClass(evaluation.status)}`}
                >
                  <span className="flex min-w-0 items-center gap-2 truncate">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${resultDotClass(evaluation.status)}`} aria-hidden="true" />
                    <SelectValue />
                  </span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">
                    {finalStatusLabel(evaluation.automaticStatus, evaluation.gradeLevel)} (auto)
                  </SelectItem>
                  <SelectItem value="approved">Aprovado</SelectItem>
                  {!isThirdGrade && <SelectItem value="partial_progression">Progressão Parcial</SelectItem>}
                  <SelectItem value="failed_grade">{isThirdGrade ? "Reprovado (nota)" : "Reprovado por nota"}</SelectItem>
                  <SelectItem value="failed_attendance">{isThirdGrade ? "Reprovado (frequência)" : "Reprovado por frequência"}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        <div className="mt-2.5 flex min-h-8 flex-wrap items-center justify-between gap-2 border-t border-black/5 pt-2.5 dark:border-white/10">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
            {evaluation.finalExamSubjects.length > 0 && !isInactiveLink && evaluation.status !== "failed_attendance" ? (
              <>
                <span className="font-medium text-muted-foreground">Na final:</span>
                {evaluation.finalExamSubjects.map((subject) => (
                  <span
                    key={subject.subjectId}
                    title={subject.hardFinalExam ? "Exige nota acima de 8,5 na recuperação final" : "Nota necessária na recuperação final"}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-medium ${
                      subject.hardFinalExam
                        ? "border-orange-300 bg-orange-100/80 text-orange-950 dark:border-orange-800 dark:bg-orange-950/60 dark:text-orange-200"
                        : "border-amber-300 bg-background/80 text-amber-950 dark:border-amber-800 dark:text-amber-200"
                    }`}
                  >
                    {shortSubjectName(subject.subjectName)}
                    <strong>
                      {subject.requiredFinalExamGrade !== null ? formatNum(subject.requiredFinalExamGrade, 1) : "—"}
                    </strong>
                    {subject.hardFinalExam && <AlertTriangle className="h-3 w-3 text-orange-600 dark:text-orange-300" />}
                  </span>
                ))}
              </>
            ) : (
              <span className="text-muted-foreground">
                {evaluation.approvedWithAdjustment
                  ? "Aprovação confirmada por deliberação do conselho."
                  : evaluation.status === "approved"
                    ? "Aprovação direta conforme critérios anuais."
                    : evaluation.status === "failed_attendance"
                      ? "Retenção por frequência anual inferior a 75%."
                      : evaluation.status === "no_result"
                        ? "Sem disciplinas fechadas em recuperação final."
                        : "Sem disciplinas com direito à recuperação final."}
              </span>
            )}
          </div>

          {!readOnly && !isInactiveLink && (
            <div className="flex shrink-0 items-center gap-2">
              {hasManualAdjustments && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={clearManualAdjustments}
                  className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground"
                  title="Desfazer aprovações manuais deste estudante"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Desfazer
                </Button>
              )}
              {adjustablePendingIds.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={approveWithAdjustments}
                  className="h-8 w-[232px] justify-center border-emerald-300 bg-background px-3 text-xs font-medium text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 dark:border-emerald-800 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Aprovar todas ({adjustablePendingIds.length})
                </Button>
              )}
            </div>
          )}
        </div>

        {hasExceptionalEnrollmentStatus && (
          <p className="mt-2 border-t border-black/5 pt-2 text-xs text-muted-foreground dark:border-white/10">
            Situação da matrícula no SIGEduc: <strong className="text-foreground">{student.enrollmentStatus}</strong>
          </p>
        )}
      </section>

      {/* Tabela Anual Completa */}
      <TooltipProvider delayDuration={450}>
        <div className="mb-2 overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[730px] table-fixed text-sm">
            <colgroup>
              <col />
              <col className="w-[36px]" />
              <col className="w-[36px]" />
              <col className="w-[36px]" />
              <col className="w-[36px]" />
              <col className="w-[46px]" />
              <col className="w-[48px]" />
              <col className="w-[68px]" />
              <col className="w-[140px]" />
              <col className="w-[158px]" />
            </colgroup>
            <thead className="bg-muted/60 text-xs">
              <tr>
                <th className="py-2 pl-3 pr-1.5 text-left">Disciplina</th>
                <th className="px-1 py-2 text-center">1º</th>
                <th className="px-1 py-2 text-center">2º</th>
                <th className="px-1 py-2 text-center">3º</th>
                <th className="bg-primary/10 px-1 py-2 text-center">4º</th>
                <th className="px-1 py-2 text-center">Média</th>
                <th className="px-1 py-2 text-center">Faltam</th>
                <th className="px-1 py-2 text-center leading-tight" title="Nota mínima necessária na recuperação final">Nota p/ final</th>
                <th className="px-1 py-2 text-center">Situação</th>
                <th className="py-2 pl-1 pr-2.5 text-right">Deliberação</th>
              </tr>
            </thead>
            <tbody>
              {evaluation.subjects.map((subject) => {
                const isIgnoredItineraryNoResult = !considerItineraries && subject.isItinerary && subject.rawStatus === "no_result";
                const canToggleManual = !readOnly
                  && subject.rawStatus !== "approved"
                  && subject.rawStatus !== "not_assessed"
                  && !subject.optimisticApproval
                  && (considerItineraries || !subject.isItinerary);
                const isAutoItinerary = !considerItineraries && subject.isItinerary && subject.needsAdjustment;

                return (
                  <tr key={subject.subjectId} className="group border-t transition-colors odd:bg-background even:bg-muted/20 hover:bg-primary/5">
                    <td className="py-2 pl-3 pr-1.5">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate font-medium leading-tight" title={subject.subjectName}>{shortSubjectName(subject.subjectName)}</span>
                        {subject.isItinerary && (
                          <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-[10px] font-normal text-muted-foreground">
                            Itinerário
                          </Badge>
                        )}
                      </div>
                    </td>
                    {[1, 2, 3, 4].map((termNum) => {
                      const res = student.results.find((item) => item.subject_id === subject.subjectId && item.term === termNum);
                      const low = typeof res?.grade === "number" && res.grade < 6;
                      return (
                        <td
                          key={termNum}
                          className={`px-1 py-2 text-center tabular-nums ${termNum === 4 ? "bg-primary/5 font-semibold" : ""} ${low ? "text-destructive" : ""}`}
                        >
                          {formatGradeCell(res)}
                        </td>
                      );
                    })}
                    <td className="px-1 py-2 text-center tabular-nums font-medium">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="cursor-help underline decoration-dotted underline-offset-2">
                            {subject.rawStatus === "not_assessed" ? "—" : formatNum(subject.annualAverage, 1, 1)}
                          </span>
                        </TooltipTrigger>
                        <TooltipContent side="top">
                          Soma acumulada: {formatNum(subject.accumulatedPoints, 1)} / 24,0 pts
                        </TooltipContent>
                      </Tooltip>
                    </td>
                    <td className="px-1 py-2 text-center tabular-nums text-muted-foreground">
                      {subject.rawStatus === "not_assessed" || subject.missingPoints === 0
                        ? "—"
                        : formatNum(subject.missingPoints, 1)}
                    </td>
                    <td className="px-1 py-2 text-center tabular-nums">
                      {subject.rawStatus === "final_exam" && subject.requiredFinalExamGrade !== null ? (
                        <span
                          title={`Precisa tirar pelo menos ${formatNum(subject.requiredFinalExamGrade, 1)} na recuperação final`}
                          className={subject.hardFinalExam ? "font-bold text-orange-700 dark:text-orange-300" : "font-semibold text-amber-800 dark:text-amber-300"}
                        >
                          {formatNum(subject.requiredFinalExamGrade, 1)}
                        </span>
                      ) : subject.rawStatus === "failed" ? (
                        subject.allowedFinalExam ? (
                          <span
                            title="Recuperação final liberada pelo conselho mesmo com soma abaixo de 12,0 pontos"
                            className="cursor-help text-xs font-semibold text-amber-800 dark:text-amber-300"
                          >
                            Liberada
                          </span>
                        ) : (
                          <span
                            title="Não atingiu o mínimo de 12,0 pontos acumulados para ir à recuperação final"
                            className="cursor-help text-xs font-medium text-rose-700 dark:text-rose-400"
                          >
                            Sem final
                          </span>
                        )
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-1 py-2 text-center">
                      <Badge variant="outline" className={`whitespace-nowrap px-1.5 text-[11px] font-medium ${subjectBadgeClass(subject)}`}>
                        {interactiveSubjectStatusLabel(subject)}
                      </Badge>
                    </td>
                    <td className="py-2 pl-1 pr-2.5 text-right">
                      {subject.rawStatus === "approved" || subject.rawStatus === "not_assessed" || subject.optimisticApproval || isIgnoredItineraryNoResult ? (
                        <span className="inline-block w-[88px] text-center text-xs text-muted-foreground">—</span>
                      ) : isAutoItinerary ? (
                        <span className="inline-flex h-7 w-[88px] items-center justify-center gap-1 rounded-md bg-violet-100 px-2 text-xs font-medium text-violet-800 dark:bg-violet-950/60 dark:text-violet-200">
                          <Wand2 className="h-3 w-3" />
                          Auto
                        </span>
                      ) : subject.rawStatus === "failed" ? (
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant={subject.allowedFinalExam ? "default" : "outline"}
                            disabled={!canToggleManual}
                            onClick={() => toggleAllowFinalExam(subject.subjectId)}
                            title="Permitir que o estudante faça a recuperação final nesta disciplina mesmo com menos de 12 pontos"
                            className={`h-7 whitespace-nowrap px-1.5 text-[11px] ${
                              subject.allowedFinalExam
                                ? "bg-amber-500 text-white hover:bg-amber-600"
                                : "border-amber-300 text-amber-900 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-200 dark:hover:bg-amber-950/50"
                            }`}
                          >
                            {subject.allowedFinalExam ? (
                              <>
                                <Check className="h-3 w-3 shrink-0" />
                                Final
                              </>
                            ) : subject.adjustmentSource === "manual" ? (
                              "Final"
                            ) : (
                              "Liberar final"
                            )}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant={subject.adjustmentSource === "manual" ? "default" : "outline"}
                            disabled={!canToggleManual}
                            onClick={() => toggleSubjectAdjustment(subject.subjectId)}
                            className={`h-7 whitespace-nowrap px-1.5 text-[11px] ${
                              subject.adjustmentSource === "manual"
                                ? "bg-emerald-600 text-white hover:bg-emerald-700"
                                : ""
                            }`}
                          >
                            {subject.adjustmentSource === "manual" ? (
                              <>
                                <Check className="h-3 w-3 shrink-0" />
                                Aprovar
                              </>
                            ) : (
                              "Aprovar"
                            )}
                          </Button>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant={subject.adjustmentSource === "manual" ? "default" : "outline"}
                          disabled={!canToggleManual}
                          onClick={() => toggleSubjectAdjustment(subject.subjectId)}
                          className={`h-7 w-[88px] justify-center px-2 text-xs ${
                            subject.adjustmentSource === "manual"
                              ? "bg-emerald-600 text-white hover:bg-emerald-700"
                              : ""
                          }`}
                        >
                          {subject.adjustmentSource === "manual" ? (
                            <>
                              <Check className="h-3.5 w-3.5 shrink-0" />
                              Aprovar
                            </>
                          ) : (
                            "Aprovar"
                          )}
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Info className="h-3.5 w-3.5 text-foreground" />
            <span>
              <strong>Nota p/ final:</strong> nota mínima necessária pela fórmula (Soma + 3 × Final) / 7 ≥ 6,0 · mínimo 12,0 pts ·{" "}
              <strong className="font-mono text-foreground">*</strong> pendente ·{" "}
              <strong className="font-mono text-foreground">s/n</strong> sem nota
            </span>
          </span>
        </div>
      </TooltipProvider>

      {/* Campos simplificados do 4º bimestre */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label>Situação de frequência e vínculo</Label>
          <Select
            disabled={readOnly}
            value={draft.attendanceSituation}
            onValueChange={(value) => updateDraft({ attendanceSituation: value as AttendanceSituation })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="regular">Regular</SelectItem>
              <SelectItem value="infrequent">Infrequente</SelectItem>
              <SelectItem value="dropout">Desistente</SelectItem>
              <SelectItem value="transferred">Transferido(a)</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-xs leading-4 text-muted-foreground">
            Desistentes contam como reprovados no fluxo; transferidos ficam fora do fluxo.
          </p>
        </div>

        <div className="flex items-end">
          <label className="flex w-full items-center gap-2 rounded-lg border p-3 text-sm">
            <Checkbox
              disabled={readOnly}
              checked={draft.discussed}
              onCheckedChange={(value) => updateDraft({ discussed: value === true })}
            />
            Estudante discutido no conselho
          </label>
        </div>

        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor={`next-year-notes-${student.enrollmentId}`}>Observações para o próximo ano</Label>
          <Textarea
            id={`next-year-notes-${student.enrollmentId}`}
            disabled={readOnly}
            rows={3}
            value={draft.nextYearNotes}
            onChange={(event) => updateDraft({ nextYearNotes: event.target.value })}
            placeholder="Ex.: sugestão de mudança de turma, turno ou modalidade, ou encaminhamentos pedagógicos para o próximo ano letivo."
          />
        </div>
      </div>
    </article>
  );
}

function SimpleAutosaveField({
  id,
  label,
  placeholder,
  initial,
  disabled,
  operationKey,
  setOperationPending,
  save,
}: {
  id: string;
  label: string;
  placeholder: string;
  initial: string;
  disabled: boolean;
  operationKey: string;
  setOperationPending: (operation: string, pending: boolean) => void;
  save: (value: string) => Promise<unknown>;
}) {
  const [value, setValue] = useState(initial);
  const previousInitialRef = useRef(initial);
  const [state, setState] = useState<SaveState>("idle");
  const mounted = useRef(false);
  const sequenceRef = useRef(0);
  const saveRef = useRef(save);
  useEffect(() => { saveRef.current = save; }, [save]);
  useEffect(() => {
    setValue((current) => (current === previousInitialRef.current ? initial : current));
    previousInitialRef.current = initial;
  }, [initial]);
  useEffect(() => {
    if (state !== "saved") return;
    const timer = window.setTimeout(() => setState("idle"), 1800);
    return () => window.clearTimeout(timer);
  }, [state]);

  const persist = useCallback(async (currentValue: string, operationId: string) => {
    setState("saving");
    setOperationPending(operationId, true);
    try {
      await saveRef.current(currentValue);
      setState("saved");
    } catch {
      setState("error");
    } finally {
      setOperationPending(operationId, false);
    }
  }, [setOperationPending]);

  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    if (disabled) return;
    const operationId = `${operationKey}-${++sequenceRef.current}`;
    let started = false;
    setState("saving");
    setOperationPending(operationId, true);
    const timer = window.setTimeout(() => {
      started = true;
      void persist(value, operationId);
    }, 650);
    return () => {
      window.clearTimeout(timer);
      if (!started) setOperationPending(operationId, false);
    };
  }, [disabled, operationKey, persist, setOperationPending, value]);

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        <SaveIndicator state={state} retry={() => void persist(value, `${operationKey}-retry-${++sequenceRef.current}`)} />
      </div>
      <Textarea
        id={id}
        rows={4}
        maxLength={2000}
        disabled={disabled}
        value={value}
        placeholder={placeholder}
        onChange={(event) => setValue(event.target.value)}
        className="mt-2 bg-background/50"
      />
      <p className="mt-1 text-right text-xs tabular-nums text-muted-foreground">{value.length}/2000</p>
    </div>
  );
}

export function FinalClassAnalysisEditor({
  data,
  councilId,
  classId,
  setOperationPending,
}: {
  data: ClassWorkspaceData;
  councilId: string;
  classId: string;
  setOperationPending: (operation: string, pending: boolean) => void;
}) {
  return (
    <div className="rounded-2xl border bg-white p-5 dark:bg-card">
      <h2 className="font-semibold">Fechamento da turma</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Registre a síntese de encerramento e orientações coletivas para o ano seguinte. Todos os campos são opcionais e salvos automaticamente.
      </p>
      <div className="mt-5 grid gap-5">
        <SimpleAutosaveField
          id={`final-summary-${classId}`}
          operationKey="final-summary"
          label="Síntese final da turma"
          placeholder="Ex.: balanço geral de aprendizagem, avanços consolidados e principais desafios do ano letivo."
          initial={data.class.final_summary ?? ""}
          disabled={data.readOnly}
          setOperationPending={setOperationPending}
          save={(value) => councilFetch(`/api/class-councils/${councilId}/classes/${classId}`, { method: "PATCH", body: JSON.stringify({ final_summary: value }) })}
        />
        <SimpleAutosaveField
          id={`next-year-observations-${classId}`}
          operationKey="next-year-observations"
          label="Observações da turma para o próximo ano"
          placeholder="Ex.: recomendações de enturmação, redistribuição de grupos, acompanhamento prioritário na abertura do próximo ano."
          initial={data.class.next_year_observations ?? ""}
          disabled={data.readOnly}
          setOperationPending={setOperationPending}
          save={(value) => councilFetch(`/api/class-councils/${councilId}/classes/${classId}`, { method: "PATCH", body: JSON.stringify({ next_year_observations: value }) })}
        />
      </div>
    </div>
  );
}

export function FinalClassVisualizations({
  summary,
  evaluations,
  isThirdGrade,
}: {
  summary: FinalCouncilSummary;
  evaluations: FinalStudentEvaluation[];
  isThirdGrade: boolean;
}) {
  const distributionRows = useMemo(() => {
    const rows = [
      { label: "Aprovados direto", count: summary.approvedDirect, color: "bg-emerald-500" },
      { label: "Aprovados com ajuste", count: summary.approvedWithAdjustment, color: "bg-teal-500" },
      ...(!isThirdGrade ? [{ label: "Progressão Parcial", count: summary.partialProgression, color: "bg-amber-500" }] : []),
      { label: isThirdGrade ? "Reprovados (nota)" : "Reprovados por nota", count: summary.failedGrade, color: "bg-rose-500" },
      { label: isThirdGrade ? "Reprovados (frequência)" : "Reprovados por frequência", count: summary.failedAttendance, color: "bg-rose-700" },
      { label: "Sem resultado (aguardando notas)", count: summary.noResult, color: "bg-slate-400" },
      { label: "Desistentes", count: summary.dropout, color: "bg-red-800" },
      { label: "Transferidos (fora do fluxo)", count: summary.transferred, color: "bg-sky-400" },
    ];
    return rows.filter((row) => row.count > 0 || row.label.startsWith("Aprovados direto"));
  }, [isThirdGrade, summary]);

  const subjectBreakdown = useMemo(() => {
    const map = new Map<string, { name: string; finalExam: number; failed: number; adjustments: number }>();
    for (const evaluation of evaluations) {
      if (evaluation.status === "transferred" || evaluation.status === "dropout") continue;
      for (const subject of evaluation.subjects) {
        if (subject.rawStatus === "approved" || subject.rawStatus === "not_assessed" || subject.rawStatus === "no_result") continue;
        const item = map.get(subject.subjectId) ?? { name: subject.subjectName, finalExam: 0, failed: 0, adjustments: 0 };
        if (subject.needsAdjustment) item.adjustments += 1;
        else if (subject.rawStatus === "final_exam") item.finalExam += 1;
        else item.failed += 1;
        map.set(subject.subjectId, item);
      }
    }
    return [...map.values()].sort((a, b) => (b.finalExam + b.failed + b.adjustments) - (a.finalExam + a.failed + a.adjustments));
  }, [evaluations]);

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="rounded-2xl border bg-white p-5 dark:bg-card">
        <h2 className="font-semibold">Distribuição do resultado final</h2>
        <p className="mt-1 text-sm text-muted-foreground">Atualizada em tempo real conforme as deliberações da turma.</p>
        <div className="mt-4 space-y-3">
          {distributionRows.map((row) => {
            const pct = summary.total > 0 ? Math.round((row.count / summary.total) * 1000) / 10 : 0;
            return (
              <div key={row.label}>
                <div className="mb-1 flex justify-between text-sm">
                  <span>{row.label}</span>
                  <strong>{row.count} · {pct.toLocaleString("pt-BR")}%</strong>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-muted">
                  <div className={`h-full rounded-full ${row.color}`} style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-6 border-t pt-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Fluxo projetado da turma</p>
          <FlowTargetBar summary={summary} />
          <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
            <span><strong className="text-foreground">{summary.definedCount}</strong> definidos</span>
            <span><strong className="text-foreground">{summary.undefinedCount}</strong> indefinidos (na final)</span>
            <span><strong className="text-foreground">{summary.inFinalExam}</strong> estudantes com Rec. Final</span>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border bg-white p-5 dark:bg-card">
        <h2 className="font-semibold">Disciplinas com pendências e ajustes</h2>
        <p className="mt-1 text-sm text-muted-foreground">Comparativo entre recuperação final, reprovação direta (&lt; 12 pts) e ajustes marcados.</p>
        <div className="mt-4 space-y-3">
          {subjectBreakdown.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma disciplina com pendências ou ajustes nesta turma.</p>
          ) : (
            subjectBreakdown.map((item) => (
              <div key={item.name} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
                <span className="font-medium">{shortSubjectName(item.name)}</span>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {item.finalExam > 0 && <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">{item.finalExam} na final</Badge>}
                  {item.failed > 0 && <Badge variant="outline" className="border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">{item.failed} reprov.</Badge>}
                  {item.adjustments > 0 && <Badge variant="outline" className="border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200">{item.adjustments} ajustes</Badge>}
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
