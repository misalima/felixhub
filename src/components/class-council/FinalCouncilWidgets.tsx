"use client";

import { useState } from "react";
import { AlertTriangle, Check, CheckCircle2, HelpCircle, Loader2, Pencil, SlidersHorizontal, Target, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { finalStatusLabel } from "@/lib/class-council/finalCouncil";
import { shortSubjectName } from "@/lib/class-council/presentation";
import type { FinalCouncilSummary, FinalStudentEvaluation, FinalStudentStatus, FinalSubjectEvaluation } from "@/types/class-council";

const STATUS_STYLE: Record<FinalStudentStatus, string> = {
  approved: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200",
  partial_progression: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200",
  failed_grade: "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200",
  failed_attendance: "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200",
  no_result: "border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200",
  dropout: "border-rose-300 bg-rose-50/70 text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300",
  transferred: "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200",
};

type FinalStatusBadgeEvaluation = Pick<FinalStudentEvaluation,
  "status" | "gradeLevel" | "certainty" | "approvedWithAdjustment" | "hasHardFinal" | "isManualOverride" | "reasonLabel"
> & {
  adjustmentSubjects: Pick<FinalSubjectEvaluation, "subjectId">[];
  finalExamSubjects: Pick<FinalSubjectEvaluation, "subjectId" | "subjectName" | "requiredFinalExamGrade">[];
};

export function FinalStatusBadge({
  evaluation,
  compact = false,
}: {
  evaluation: FinalStatusBadgeEvaluation;
  compact?: boolean;
}) {
  const label = finalStatusLabel(evaluation.status, evaluation.gradeLevel);
  const isUndefined = evaluation.certainty === "undefined";
  const borderStyle = isUndefined ? "border-dashed border-2" : "border";
  const Icon = isUndefined ? HelpCircle : CheckCircle2;

  const badge = (
    <Badge
      variant="outline"
      className={`inline-flex items-center gap-1.5 font-semibold ${borderStyle} ${STATUS_STYLE[evaluation.status]} ${compact ? "px-2 py-0.5 text-xs" : "px-2.5 py-1 text-sm"}`}
    >
      <Icon className={compact ? "h-3.5 w-3.5 shrink-0" : "h-4 w-4 shrink-0"} />
      <span>{label}</span>
      {evaluation.approvedWithAdjustment && !compact && (
        <span className="rounded bg-emerald-200/70 px-1.5 py-0.5 text-[11px] font-medium text-emerald-950 dark:bg-emerald-900/80 dark:text-emerald-100">
          com ajuste
        </span>
      )}
      {isUndefined && evaluation.hasHardFinal && (
        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-300" aria-label="Exige nota acima de 8,5 na final" />
      )}
    </Badge>
  );

  return (
    <TooltipProvider delayDuration={350}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex cursor-help">{badge}</span>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-xs p-3 text-xs leading-relaxed">
          <p className="font-semibold">
            {isUndefined ? "Resultado indefinido (depende da final)" : "Resultado definido"}
            {evaluation.isManualOverride ? " · Editado manualmente" : ""}
          </p>
          {evaluation.reasonLabel && <p className="mt-1 opacity-90">Motivo: {evaluation.reasonLabel}</p>}
          {evaluation.approvedWithAdjustment && (
            <p className="mt-1 opacity-90">
              Aprovação depende de ajuste em {evaluation.adjustmentSubjects.length}{" "}
              {evaluation.adjustmentSubjects.length === 1 ? "disciplina" : "disciplinas"}.
            </p>
          )}
          {evaluation.finalExamSubjects.length > 0 && (
            <div className="mt-2 border-t border-white/20 pt-1.5">
              <p className="font-semibold">Em recuperação final:</p>
              <ul className="mt-1 space-y-0.5">
                {evaluation.finalExamSubjects.map((subject) => (
                  <li key={subject.subjectId} className="flex items-center justify-between gap-3">
                    <span>{shortSubjectName(subject.subjectName)}</span>
                    <strong>
                      precisa{" "}
                      {subject.requiredFinalExamGrade !== null
                        ? subject.requiredFinalExamGrade.toLocaleString("pt-BR", { minimumFractionDigits: 1 })
                        : "—"}
                    </strong>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {isUndefined && evaluation.hasHardFinal && (
            <p className="mt-2 font-medium text-amber-300">
              Atenção: exige nota acima de 8,5 na recuperação final para mudar de resultado.
            </p>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export function FlowTargetBar({
  summary,
  label,
  editable = false,
  saving = false,
  onSaveTarget,
  compact = false,
}: {
  summary: Pick<FinalCouncilSummary, "flowRate" | "targetRate" | "targetGapPoints" | "flowApproved" | "eligible" | "noResult" | "studentsNeededForTarget">;
  label?: string;
  editable?: boolean;
  saving?: boolean;
  onSaveTarget?: (target: number | null) => Promise<void> | void;
  compact?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(summary.targetRate !== null ? String(summary.targetRate) : "90");

  const flowRate = summary.flowRate;
  const targetRate = summary.targetRate;
  const gap = summary.targetGapPoints;
  const reached = gap !== null && gap >= 0;

  async function submitTarget() {
    if (!onSaveTarget) return;
    const trimmed = draft.trim().replace(",", ".");
    if (!trimmed) {
      await onSaveTarget(null);
      setEditing(false);
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) return;
    await onSaveTarget(parsed);
    setEditing(false);
  }

  return (
    <div className={compact ? "min-w-[280px]" : "w-full"}>
      <div className={`flex flex-wrap items-end justify-between gap-2 ${compact ? "text-xs" : ""}`}>
        <div className="flex items-baseline gap-2">
          <Target className={compact ? "h-3.5 w-3.5 self-center text-muted-foreground" : "h-4 w-4 self-center text-muted-foreground"} />
          {label && (
            <span className="self-center text-xs font-semibold text-muted-foreground">
              {label}
            </span>
          )}
          <strong className={compact ? "text-lg font-extrabold tracking-tight tabular-nums text-foreground" : "text-3xl font-extrabold tracking-tight tabular-nums text-foreground"}>
            {flowRate === null ? "—" : `${flowRate.toLocaleString("pt-BR")}%`}
          </strong>
          <span className={compact ? "text-xs text-muted-foreground tabular-nums" : "text-sm font-medium text-muted-foreground tabular-nums"}>
            {summary.flowApproved}/{summary.eligible}
            {!compact && summary.noResult > 0 ? " avaliados" : ""}
          </span>
        </div>

        {editing ? (
          <form
            className="flex items-center gap-1 text-xs"
            onSubmit={(event) => {
              event.preventDefault();
              void submitTarget();
            }}
          >
            <Input
              type="number"
              min={0}
              max={100}
              step={0.5}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              className="h-7 w-16 px-1.5 text-xs"
              aria-label="Meta de fluxo (%)"
              autoFocus
            />
            <span className="text-muted-foreground">%</span>
            <Button type="submit" size="icon" variant="ghost" className="h-7 w-7" disabled={saving} aria-label="Salvar meta">
              {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3.5 w-3.5 text-emerald-600" />}
            </Button>
            <Button type="button" size="icon" variant="ghost" className="h-7 w-7" onClick={() => setEditing(false)} aria-label="Cancelar">
              <X className="h-3.5 w-3.5" />
            </Button>
          </form>
        ) : (
          <div className={`flex items-center gap-1.5 ${compact ? "text-xs" : "text-sm"}`}>
            {targetRate !== null ? (
              <span className={reached ? "font-semibold text-emerald-700 dark:text-emerald-400" : "font-semibold text-amber-700 dark:text-amber-300"}>
                Meta {targetRate.toLocaleString("pt-BR")}% ·{" "}
                {reached
                  ? `+${gap?.toLocaleString("pt-BR")} p.p.`
                  : `-${Math.abs(gap ?? 0).toLocaleString("pt-BR")} p.p.${summary.studentsNeededForTarget > 0 ? ` (${summary.studentsNeededForTarget})` : ""}`}
              </span>
            ) : (
              <span className="text-xs text-muted-foreground">Sem meta</span>
            )}
            {editable && onSaveTarget && (
              <button
                type="button"
                onClick={() => {
                  setDraft(targetRate !== null ? String(targetRate) : "90");
                  setEditing(true);
                }}
                className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-xs text-muted-foreground transition hover:bg-muted hover:text-foreground"
                title={targetRate !== null ? "Editar meta de fluxo" : "Definir meta de fluxo"}
              >
                <Pencil className="h-3 w-3" />
                {targetRate === null && <span>Definir</span>}
              </button>
            )}
          </div>
        )}
      </div>

      <div className={`relative w-full overflow-visible rounded-full bg-slate-200/80 dark:bg-slate-800 ${compact ? "mt-1.5 h-2" : "mt-2.5 h-2.5"}`}>
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            targetRate === null
              ? "bg-sky-600 dark:bg-sky-400"
              : reached
                ? "bg-emerald-500"
                : "bg-amber-500"
          }`}
          style={{ width: `${Math.min(100, Math.max(0, flowRate ?? 0))}%` }}
        />
        {targetRate !== null && (
          <span
            aria-label={`Marcador da meta em ${targetRate}%`}
            title={`Meta: ${targetRate.toLocaleString("pt-BR")}%`}
            className="absolute -top-0.5 -bottom-0.5 w-0.5 rounded-full bg-slate-900 dark:bg-white"
            style={{ left: `${Math.min(100, Math.max(0, targetRate))}%` }}
          />
        )}
      </div>
    </div>
  );
}

export function ItineraryToggleControl({
  checked,
  disabled,
  saving,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  saving?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled || saving}
      onClick={() => onChange(!checked)}
      className="inline-flex items-center gap-2 rounded-xl border bg-background px-3 py-1.5 text-xs font-medium transition hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-60"
      title={
        checked
          ? "Ativo: disciplinas de itinerário formativo contam para progressão e reprovação como as demais."
          : "Desativado: disciplinas de itinerário abaixo de 24 pontos não reprovam e entram automaticamente para ajuste de nota."
      }
    >
      <SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground" />
      <span>Considerar itinerários formativos</span>
      {saving ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
      ) : (
        <span
          aria-hidden="true"
          className={`relative inline-block h-4 w-7 rounded-full transition-colors ${checked ? "bg-primary" : "bg-slate-300 dark:bg-slate-700"}`}
        >
          <span
            className={`absolute top-0.5 left-0.5 h-3 w-3 rounded-full bg-white shadow-sm transition-transform ${checked ? "translate-x-3" : "translate-x-0"}`}
          />
        </span>
      )}
    </button>
  );
}

export function FinalSummaryStrip({
  summary,
  schoolFlowSummary,
  isThirdGrade = false,
  canEditSettings = false,
  savingSettings = false,
  onSaveTarget,
}: {
  summary: FinalCouncilSummary;
  schoolFlowSummary?: FinalCouncilSummary | null;
  isThirdGrade?: boolean;
  canEditSettings?: boolean;
  savingSettings?: boolean;
  onSaveTarget?: (target: number | null) => Promise<void> | void;
}) {
  const flowTargetSummary = schoolFlowSummary ?? summary;
  return (
    <section className="mb-5 rounded-2xl border bg-white px-4 py-3 shadow-sm dark:bg-card">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <strong className="tabular-nums">{summary.approved}</strong>
            <span className="text-muted-foreground">aprovados</span>
          </span>
          {!isThirdGrade && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-500" />
              <strong className="tabular-nums">{summary.partialProgression}</strong>
              <span className="text-muted-foreground">em progressão</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            <strong className="tabular-nums">{summary.totalFailed}</strong>
            <span className="text-muted-foreground">reprovados</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <HelpCircle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
            <strong className="tabular-nums">{summary.inFinalExam}</strong>
            <span className="text-muted-foreground">na final</span>
          </span>
        </div>

        <FlowTargetBar
          summary={flowTargetSummary}
          label="Fluxo da escola"
          editable={canEditSettings}
          saving={savingSettings}
          onSaveTarget={onSaveTarget}
          compact
        />
      </div>
    </section>
  );
}
