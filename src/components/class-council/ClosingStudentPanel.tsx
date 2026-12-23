"use client";

import Link from "next/link";
import { AlertCircle, Check, ChevronLeft, ChevronRight, Loader2, Printer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { approveDecidableSubjects, closingStatusLabel, closingSubjectSituationLabel } from "@/lib/class-council/closingCouncil";
import { shortSubjectName } from "@/lib/class-council/presentation";
import type { StudentDraft } from "@/lib/class-council/studentAutosave";
import type {
  AttendanceSituation,
  ClosingCouncilStatus,
  ClosingStudentEvaluation,
  ClosingSubjectDecision,
  ClosingSubjectEvaluation,
  FinalResultOverride,
  Result,
  Student,
} from "@/types/class-council";

type SaveState = "idle" | "saving" | "saved" | "error";

export function closingStatusClass(status: ClosingCouncilStatus, selected = false): string {
  if (selected) return "bg-primary-foreground/15 text-primary-foreground";
  if (status === "approved") return "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300";
  if (status === "partial_progression") return "bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200";
  if (status === "conditional_approval") return "bg-violet-100 text-violet-900 dark:bg-violet-950/60 dark:text-violet-200";
  if (status === "pending_decision") return "bg-orange-100 text-orange-900 dark:bg-orange-950/60 dark:text-orange-200";
  if (status === "transferred") return "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300";
  return "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300";
}

function closingOutcomeSurfaceClass(status: ClosingCouncilStatus): string {
  if (status === "approved") return "border-emerald-200 bg-emerald-50/80 dark:border-emerald-900/80 dark:bg-emerald-950/20";
  if (status === "partial_progression") return "border-amber-200 bg-amber-50/80 dark:border-amber-900/80 dark:bg-amber-950/20";
  if (status === "conditional_approval") return "border-violet-200 bg-violet-50/80 dark:border-violet-900/80 dark:bg-violet-950/20";
  if (status === "pending_decision") return "border-orange-200 bg-orange-50/80 dark:border-orange-900/80 dark:bg-orange-950/20";
  if (status === "transferred") return "border-sky-200 bg-sky-50/80 dark:border-sky-900/80 dark:bg-sky-950/20";
  return "border-rose-200 bg-rose-50/80 dark:border-rose-900/80 dark:bg-rose-950/20";
}

function closingOutcomeTitleClass(status: ClosingCouncilStatus): string {
  if (status === "approved") return "text-emerald-950 dark:text-emerald-200";
  if (status === "partial_progression") return "text-amber-950 dark:text-amber-200";
  if (status === "conditional_approval") return "text-violet-950 dark:text-violet-200";
  if (status === "pending_decision") return "text-orange-950 dark:text-orange-200";
  if (status === "transferred") return "text-sky-950 dark:text-sky-200";
  return "text-rose-950 dark:text-rose-200";
}

function subjectBadgeClass(subject: ClosingSubjectEvaluation): string {
  if (subject.situation === "approved") {
    return subject.decision === "approved"
      ? "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200"
      : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300";
  }
  if (subject.situation === "pending_exam") return "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200";
  if (subject.situation === "failed") return "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200";
  return "border-slate-300 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300";
}

function formatGradeCell(result: Result | undefined): string {
  if (!result) return "—";
  if (result.grade !== null) return result.grade.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  return result.grade_marker ?? "—";
}

function formatNum(value: number | null): string {
  if (value === null) return "—";
  return value.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
}

function SaveIndicator({ state, retry }: { state: SaveState; retry: () => void }) {
  if (state === "saving") return <span className="flex items-center gap-1 text-sm text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" />Salvando</span>;
  if (state === "saved") return <span className="flex items-center gap-1 text-sm text-emerald-700 dark:text-emerald-400"><Check className="h-3 w-3" />Salvo</span>;
  if (state === "error") return <button type="button" onClick={retry} className="flex items-center gap-1 text-sm text-destructive"><AlertCircle className="h-3 w-3" />Erro ao salvar · tentar novamente</button>;
  return null;
}

export function ClosingStudentPanel({
  student,
  evaluation,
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
  evaluation: ClosingStudentEvaluation;
  className: string;
  draft: StudentDraft;
  readOnly: boolean;
  state: SaveState;
  updateDraft: (patch: Partial<StudentDraft>) => void;
  retry: () => void;
  previous?: () => void;
  next?: () => void;
  councilId: string;
  classId: string;
}) {
  const isThirdGrade = evaluation.gradeLevel === 3;
  const inactive = evaluation.status === "dropout" || evaluation.status === "transferred";
  const printBlocked = state === "saving" || state === "error";
  const canEditOutcome = !readOnly && !inactive;

  function approveStudent() {
    updateDraft({
      finalResultOverride: "approved",
      ...approveDecidableSubjects(evaluation.subjects, draft),
    });
  }

  function setSubjectDecision(subjectId: string, decision: ClosingSubjectDecision) {
    if (readOnly) return;
    const subject = evaluation.subjects.find((item) => item.subjectId === subjectId);
    const removing = subject?.decision === decision;
    const approved = draft.gradeAdjustmentSubjectIds.filter((id) => id !== subjectId);
    const failed = draft.failedSubjectIds.filter((id) => id !== subjectId);
    const pending = draft.allowFinalExamSubjectIds.filter((id) => id !== subjectId);
    if (!removing && decision === "approved") approved.push(subjectId);
    if (!removing && decision === "failed") failed.push(subjectId);
    if (!removing && decision === "pending_exam") pending.push(subjectId);
    updateDraft({
      gradeAdjustmentSubjectIds: approved,
      failedSubjectIds: failed,
      allowFinalExamSubjectIds: pending,
    });
  }

  return (
    <article className="min-w-0 p-4 sm:p-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold">{student.name}</h2>
            {student.isPcd && <Badge variant="secondary">PCD</Badge>}
            <button
              type="button"
              role="checkbox"
              aria-checked={draft.discussed}
              disabled={readOnly}
              onClick={() => updateDraft({ discussed: !draft.discussed })}
              title={draft.discussed ? "Estudante discutido no conselho. Clique para desmarcar." : "Marcar estudante como discutido no conselho"}
              className={`ml-1 inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${
                draft.discussed
                  ? "border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  : "border-border bg-background text-muted-foreground hover:border-slate-300 hover:bg-slate-100 hover:text-slate-700 dark:hover:border-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              }`}
            >
              <span
                aria-hidden="true"
                className={`grid size-4 place-items-center rounded-full border transition-colors ${
                  draft.discussed
                    ? "border-slate-600 bg-slate-600 text-white dark:border-slate-400 dark:bg-slate-400 dark:text-slate-900"
                    : "border-muted-foreground/40 bg-transparent"
                }`}
              >
                {draft.discussed && <Check className="size-3" strokeWidth={3} />}
              </span>
              Discutido
            </button>
          </div>
          <p className="text-sm text-muted-foreground">
            Matrícula {student.enrollmentNumber} · Frequência{" "}
            <span className={typeof student.attendanceRate === "number" && student.attendanceRate < 75 ? "font-semibold text-rose-600 dark:text-rose-400" : ""}>
              {student.attendanceRate === null ? "não informada" : `${student.attendanceRate.toLocaleString("pt-BR")}%`}
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <SaveIndicator state={state} retry={retry} />
          {!printBlocked && (
            <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" asChild>
              <Link href={`/hub/conselhos/${councilId}/turmas/${classId}/estudantes/imprimir?student=${encodeURIComponent(student.enrollmentId)}`} aria-label={`Imprimir resultados de ${student.name}`}>
                <Printer className="h-4 w-4" />
              </Link>
            </Button>
          )}
          <Badge variant="outline" className="max-w-40 truncate px-3 py-1 text-sm font-semibold">{className}</Badge>
          <Button variant="outline" size="icon" disabled={!previous} onClick={previous} aria-label="Estudante anterior"><ChevronLeft className="h-4 w-4" /></Button>
          <Button variant="outline" size="icon" disabled={!next} onClick={next} aria-label="Próximo estudante"><ChevronRight className="h-4 w-4" /></Button>
        </div>
      </div>

      <section className={`mb-4 rounded-xl border px-4 py-3.5 ${closingOutcomeSurfaceClass(evaluation.status)}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {canEditOutcome ? (
              <Select
                value={draft.finalResultOverride ?? "auto"}
                onValueChange={(value) => {
                  const finalResultOverride = value === "auto" ? null : value as FinalResultOverride;
                  if (isThirdGrade && finalResultOverride === "approved") {
                    approveStudent();
                    return;
                  }
                  updateDraft({ finalResultOverride });
                }}
              >
                <SelectTrigger
                  aria-label="Alterar o resultado do conselho final"
                  className={`h-auto max-w-full gap-1.5 rounded-md border-0 bg-transparent px-1 py-0.5 shadow-none hover:bg-black/5 focus-visible:bg-black/5 dark:bg-transparent dark:hover:bg-white/10 dark:focus-visible:bg-white/10 [&_svg]:text-current [&_svg]:opacity-55 ${closingOutcomeTitleClass(evaluation.status)}`}
                >
                  <span className="text-left text-xl font-semibold tracking-tight">
                    {closingStatusLabel(evaluation.status, evaluation.gradeLevel)}
                  </span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">{closingStatusLabel(evaluation.automaticStatus, evaluation.gradeLevel)} (automático)</SelectItem>
                  <SelectItem value="approved">Aprovado</SelectItem>
                  {!isThirdGrade && <SelectItem value="partial_progression">Aprovado com progressão parcial</SelectItem>}
                  <SelectItem value="conditional_approval">Em recuperação</SelectItem>
                  <SelectItem value="failed_grade">{isThirdGrade ? "Reprovado (nota)" : "Reprovado por nota"}</SelectItem>
                  <SelectItem value="failed_attendance">{isThirdGrade ? "Reprovado (frequência)" : "Reprovado por frequência"}</SelectItem>
                </SelectContent>
              </Select>
            ) : (
              <p className={`px-1 text-xl font-semibold tracking-tight ${closingOutcomeTitleClass(evaluation.status)}`}>
                {closingStatusLabel(evaluation.status, evaluation.gradeLevel)}
              </p>
            )}
            <p className={`mt-0.5 px-1 text-sm ${closingOutcomeTitleClass(evaluation.status)} opacity-80`}>
              {[
                evaluation.reasonLabel,
                evaluation.isManualOverride ? "decisão do conselho" : "automático",
              ].filter(Boolean).join(" · ")}
            </p>
          </div>
          {isThirdGrade && canEditOutcome && (
            <Button
              type="button"
              size="sm"
              onClick={approveStudent}
              aria-label="Aprovar o estudante em todas as disciplinas"
              className="shrink-0 bg-emerald-600 text-white hover:bg-emerald-700"
            >
              Aprovar
            </Button>
          )}
        </div>
        <div className="mt-3 grid gap-3 border-t border-black/10 pt-3 dark:border-white/10 sm:grid-cols-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-rose-800 dark:text-rose-300">Reprovadas</p>
            <p className={`mt-0.5 text-sm leading-5 ${closingOutcomeTitleClass(evaluation.status)} opacity-90`}>
              {evaluation.failedSubjects.length
                ? evaluation.failedSubjects.map((subject) => shortSubjectName(subject.subjectName)).join(", ")
                : "Nenhuma"}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-amber-800 dark:text-amber-300">Provas pendentes</p>
            <p className={`mt-0.5 text-sm leading-5 ${closingOutcomeTitleClass(evaluation.status)} opacity-90`}>
              {evaluation.pendingExamSubjects.length
                ? evaluation.pendingExamSubjects.map((subject) => shortSubjectName(subject.subjectName)).join(", ")
                : "Nenhuma"}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-sky-800 dark:text-sky-300">Aprovadas pelo conselho</p>
            <p className={`mt-0.5 text-sm leading-5 ${closingOutcomeTitleClass(evaluation.status)} opacity-90`}>
              {evaluation.approvedByDecisionSubjects.length
                ? evaluation.approvedByDecisionSubjects.map((subject) => `${shortSubjectName(subject.subjectName)}${subject.inherited ? " (4º bim.)" : ""}`).join(", ")
                : "Nenhuma"}
            </p>
          </div>
        </div>
      </section>

      <div className="mb-5 overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[760px] table-fixed text-sm">
          <colgroup>
            <col />
            <col className="w-[40px]" />
            <col className="w-[40px]" />
            <col className="w-[40px]" />
            <col className="w-[40px]" />
            <col className="w-[64px]" />
            <col className="w-[150px]" />
            <col className="w-[260px]" />
          </colgroup>
          <thead className="bg-muted/60 text-xs">
            <tr>
              <th className="py-2 pl-3 pr-1.5 text-left">Disciplina</th>
              <th className="px-1 py-2 text-center">1º</th>
              <th className="px-1 py-2 text-center">2º</th>
              <th className="px-1 py-2 text-center">3º</th>
              <th className="px-1 py-2 text-center">4º</th>
              <th className="bg-primary/10 px-1 py-2 text-center">Pontos</th>
              <th className="px-1 py-2 text-center">Situação</th>
              <th className="py-2 pl-1 pr-2.5 text-right">Decisão do conselho</th>
            </tr>
          </thead>
          <tbody>
            {evaluation.subjects.map((subject) => (
              <tr key={subject.subjectId} className="border-t odd:bg-background even:bg-muted/20">
                <td className="py-2 pl-3 pr-1.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate font-medium" title={subject.subjectName}>{shortSubjectName(subject.subjectName)}</span>
                    {subject.isItinerary && <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-[10px] font-normal text-muted-foreground">Itinerário</Badge>}
                  </div>
                </td>
                {[1, 2, 3, 4].map((term) => {
                  const result = student.results.find((item) => item.subject_id === subject.subjectId && item.term === term);
                  return <td key={term} className="px-1 py-2 text-center tabular-nums">{formatGradeCell(result)}</td>;
                })}
                <td className="bg-primary/5 px-1 py-2 text-center font-semibold tabular-nums" title="Soma dos quatro bimestres; aprovação com 24,0 pontos">
                  {subject.situation === "not_assessed" ? "—" : formatNum(subject.accumulatedPoints)}
                </td>
                <td className="px-1 py-2 text-center">
                  <Badge variant="outline" className={`whitespace-nowrap px-1.5 text-[11px] font-medium ${subjectBadgeClass(subject)}`}>
                    {closingSubjectSituationLabel(subject)}
                  </Badge>
                </td>
                <td className="py-2 pl-1 pr-2.5 text-right">
                  {subject.canDecide ? (
                    <div className="inline-flex items-center justify-end gap-1">
                      {([
                        ["approved", "Aprovar", "bg-emerald-600 text-white hover:bg-emerald-700"],
                        ["failed", "Reprovar", "bg-rose-600 text-white hover:bg-rose-700"],
                        ["pending_exam", "Prova pendente", "bg-amber-500 text-white hover:bg-amber-600"],
                      ] as const).map(([decision, label, activeClass]) => (
                        <Button
                          key={decision}
                          type="button"
                          size="sm"
                          variant={subject.decision === decision ? "default" : "outline"}
                          disabled={readOnly || inactive}
                          onClick={() => setSubjectDecision(subject.subjectId, decision)}
                          title={subject.decision === decision ? "Clique novamente para voltar à situação calculada" : undefined}
                          className={`h-7 whitespace-nowrap px-2 text-[11px] ${subject.decision === decision ? activeClass : ""}`}
                        >
                          {label}
                        </Button>
                      ))}
                    </div>
                  ) : (
                    <span className="inline-block w-[88px] text-center text-xs text-muted-foreground">{subject.itineraryAdjustment ? "Automático" : "—"}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label>Situação de frequência e vínculo</Label>
          <Select disabled={readOnly} value={draft.attendanceSituation} onValueChange={(value) => updateDraft({ attendanceSituation: value as AttendanceSituation })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="regular">Regular</SelectItem>
              <SelectItem value="infrequent">Infrequente</SelectItem>
              <SelectItem value="dropout">Desistente</SelectItem>
              <SelectItem value="transferred">Transferido(a)</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor={`closing-next-year-notes-${student.enrollmentId}`}>Observações para o próximo ano</Label>
          <Textarea
            id={`closing-next-year-notes-${student.enrollmentId}`}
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
