"use client";

import { useMemo, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import { AlertCircle, ArrowLeft, Check, Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CouncilPrintShell } from "@/components/class-council/CouncilPrintDocuments";
import {
  MonitoringDetailedByClassPrintDocument,
  MonitoringDetailedByTeacherPrintDocument,
  MonitoringSummaryPrintDocument,
} from "@/components/class-council/ClosingMonitoringPrintDocuments";
import { PrintClassMultiSelect } from "@/components/class-council/PrintClassMultiSelect";
import { useClosingMonitoring } from "@/hooks/useClassCouncils";
import {
  countNonSubjectDivergences,
  formatMonitoringSummaryWhatsApp,
  groupMonitoringByClassForReport,
  groupMonitoringByTeacher,
  mergeMonitoringGroups,
} from "@/lib/class-council/monitoringReports";
import type { MonitoringDivergenceStatus } from "@/types/closing-monitoring";

type ReportMode = "summary" | "detailed_teacher" | "detailed_class";

function initialReportMode(param: string | null): ReportMode {
  if (param === "detalhado-professor") return "detailed_teacher";
  if (param === "detalhado-turma") return "detailed_class";
  return "summary";
}

export default function ClosingMonitoringReportsPage() {
  const { councilId } = useParams<{ councilId: string }>();
  const searchParams = useSearchParams();
  const { data, error, isPending } = useClosingMonitoring(councilId);

  const [reportMode, setReportMode] = useState<ReportMode>(() =>
    initialReportMode(searchParams.get("tipo")),
  );
  const [summaryGroupBy, setSummaryGroupBy] = useState<"teacher" | "class">(() =>
    searchParams.get("agrupar") === "turma" ? "class" : "teacher",
  );
  const [selectedTeacherKey, setSelectedTeacherKey] = useState<string>(
    () => searchParams.get("professor") || "all",
  );
  const [selectedClassIds, setSelectedClassIds] = useState<string[] | null>(null);
  const [hideCorrected, setHideCorrected] = useState(true);
  const [includeReviewDecision, setIncludeReviewDecision] = useState(true);
  const [includeObservations, setIncludeObservations] = useState(false);
  const [pageBreakPerGroup, setPageBreakPerGroup] = useState(true);
  const [showGrades, setShowGrades] = useState(true);
  const [compact, setCompact] = useState(false);
  const [copied, setCopied] = useState(false);

  const includeStatuses = useMemo(() => {
    const set = new Set<MonitoringDivergenceStatus>(["pending_entry"]);
    if (!hideCorrected) set.add("corrected");
    if (includeReviewDecision) set.add("review_decision");
    return set;
  }, [hideCorrected, includeReviewDecision]);

  const classOptions = useMemo(
    () =>
      (data?.classes ?? []).map((item) => ({
        id: item.classId,
        display_name: item.displayName,
        official_code: item.officialCode,
      })),
    [data?.classes],
  );

  const effectiveGroups = useMemo(() => {
    if (!data) return [];
    return includeObservations
      ? mergeMonitoringGroups(data.divergencesByClass, data.observationsByClass)
      : data.divergencesByClass;
  }, [data, includeObservations]);

  const allTeacherOptions = useMemo(() => {
    if (!data) return [];
    return groupMonitoringByTeacher(effectiveGroups, { includeStatuses }).map((item) => ({
      key: item.teacherKey,
      name: item.teacherName,
      total: item.totalAdjustments,
    }));
  }, [data, effectiveGroups, includeStatuses]);

  const filterOptions = useMemo(
    () => ({
      includeStatuses,
      classIds: selectedClassIds === null ? null : new Set(selectedClassIds),
      teacherKey: selectedTeacherKey === "all" ? null : selectedTeacherKey,
    }),
    [includeStatuses, selectedClassIds, selectedTeacherKey],
  );

  const teacherGroups = useMemo(
    () => (data ? groupMonitoringByTeacher(effectiveGroups, filterOptions) : []),
    [data, effectiveGroups, filterOptions],
  );

  const classGroups = useMemo(
    () => (data ? groupMonitoringByClassForReport(effectiveGroups, filterOptions) : []),
    [data, effectiveGroups, filterOptions],
  );

  const nonSubjectCount = useMemo(
    () => (data ? countNonSubjectDivergences(effectiveGroups, includeStatuses) : 0),
    [data, effectiveGroups, includeStatuses],
  );

  const whatsappPreviewText = useMemo(() => {
    if (!data) return "";
    return formatMonitoringSummaryWhatsApp(
      { ...data, divergencesByClass: effectiveGroups },
      {
        ...filterOptions,
        groupBy: summaryGroupBy,
      },
    );
  }, [data, effectiveGroups, filterOptions, summaryGroupBy]);

  async function copySummaryText() {
    if (!whatsappPreviewText) return;
    try {
      await navigator.clipboard.writeText(whatsappPreviewText);
      setCopied(true);
      toast.success("Resumo copiado! Agora é só colar no grupo.");
      setTimeout(() => setCopied(false), 2200);
    } catch {
      toast.error("Não foi possível copiar automaticamente. Tente selecionar o texto.");
    }
  }

  if (isPending) {
    return (
      <main className="grid min-h-[60vh] place-items-center">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          Preparando relatórios do monitoramento...
        </p>
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="mx-auto max-w-3xl p-8">
        <Button variant="ghost" asChild className="mb-4">
          <Link href={`/hub/conselhos/${councilId}/monitoramento`}>
            <ArrowLeft className="h-4 w-4" />
            Voltar ao monitoramento
          </Link>
        </Button>
        <p className="flex items-center gap-2 text-destructive">
          <AlertCircle className="h-5 w-5" />
          {error instanceof Error ? error.message : "Falha ao carregar os relatórios."}
        </p>
      </main>
    );
  }

  const generatedLabel = new Date().toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const documentTitle =
    reportMode === "summary"
      ? `Resumo Pendencias SAGEAL - ${summaryGroupBy === "teacher" ? "Por Professor" : "Por Turma"} - ${data.council.schoolYear}`
      : reportMode === "detailed_teacher"
        ? `Ajustes SAGEAL por Professor - Conselho Final ${data.council.schoolYear}`
        : `Ajustes SAGEAL por Turma - Conselho Final ${data.council.schoolYear}`;

  const toolbarExtra = (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-600">Relatório:</span>
          <div
            className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5"
            role="group"
            aria-label="Tipo de relatório"
          >
            {(
              [
                ["summary", "Resumo para o grupo"],
                ["detailed_teacher", "Detalhado por professor"],
                ["detailed_class", "Detalhado por turma"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={reportMode === value}
                onClick={() => setReportMode(value)}
                className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium outline-none transition focus-visible:ring-2 focus-visible:ring-ring ${
                  reportMode === value
                    ? "bg-white text-slate-950 shadow-sm"
                    : "text-slate-600 hover:text-slate-950"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {reportMode === "summary" && (
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5"
              role="group"
              aria-label="Agrupamento do resumo"
            >
              {(
                [
                  ["teacher", "Por professor"],
                  ["class", "Por turma"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={summaryGroupBy === value}
                  onClick={() => setSummaryGroupBy(value)}
                  className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium outline-none transition focus-visible:ring-2 focus-visible:ring-ring ${
                    summaryGroupBy === value
                      ? "bg-white text-slate-950 shadow-sm"
                      : "text-slate-600 hover:text-slate-950"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <Button type="button" size="sm" variant="outline" onClick={() => void copySummaryText()}>
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copiado" : "Copiar texto p/ grupo"}
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm shadow-xs">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-600">Turmas:</span>
          <PrintClassMultiSelect
            classes={classOptions}
            selectedClassIds={selectedClassIds}
            onChange={setSelectedClassIds}
          />
        </div>

        {(reportMode === "detailed_teacher" ||
          (reportMode === "summary" && summaryGroupBy === "teacher")) && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-600">Professor:</span>
            <Select value={selectedTeacherKey} onValueChange={setSelectedTeacherKey}>
              <SelectTrigger aria-label="Filtrar professor" className="h-8 w-56 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os professores ({allTeacherOptions.length})</SelectItem>
                {allTeacherOptions.map((teacher) => (
                  <SelectItem key={teacher.key} value={teacher.key}>
                    {teacher.name} ({teacher.total})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
          <Checkbox
            checked={hideCorrected}
            onCheckedChange={(value) => setHideCorrected(value === true)}
          />
          Ocultar marcados como corrigido
        </label>

        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
          <Checkbox
            checked={includeReviewDecision}
            onCheckedChange={(value) => setIncludeReviewDecision(value === true)}
          />
          Incluir “Decisão a rever”
        </label>

        {data.summary.observationItemsCount > 0 && (
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
            <Checkbox
              checked={includeObservations}
              onCheckedChange={(value) => setIncludeObservations(value === true)}
            />
            Incluir observações de retidos ({data.summary.observationItemsCount})
          </label>
        )}

        {reportMode !== "summary" && (
          <>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
              <Checkbox
                checked={pageBreakPerGroup}
                onCheckedChange={(value) => setPageBreakPerGroup(value === true)}
              />
              {reportMode === "detailed_teacher" ? "1 professor por página" : "1 turma por página"}
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
              <Checkbox
                checked={showGrades}
                onCheckedChange={(value) => setShowGrades(value === true)}
              />
              Mostrar notas atuais (MA/EF/MF)
            </label>
          </>
        )}
      </div>

      {nonSubjectCount > 0 && (
        <p className="px-1 text-xs text-slate-600">
          Obs.: {nonSubjectCount}{" "}
          {nonSubjectCount === 1
            ? "divergência geral/de vínculo sem disciplina não entra nos relatórios de professores."
            : "divergências gerais/de vínculo sem disciplina não entram nos relatórios de professores."}
        </p>
      )}
    </div>
  );

  return (
    <CouncilPrintShell
      backHref={`/hub/conselhos/${councilId}/monitoramento`}
      documentTitle={documentTitle}
      compact={compact}
      onCompactChange={setCompact}
      toolbarExtra={toolbarExtra}
    >
      {reportMode === "summary" && (
        <MonitoringSummaryPrintDocument
          schoolYear={data.council.schoolYear}
          generatedLabel={generatedLabel}
          groupBy={summaryGroupBy}
          teachers={teacherGroups}
          classes={classGroups}
          pendingClassesCount={data.summary.pendingClassesCount}
        />
      )}
      {reportMode === "detailed_teacher" && (
        <MonitoringDetailedByTeacherPrintDocument
          schoolYear={data.council.schoolYear}
          generatedLabel={generatedLabel}
          teachers={teacherGroups}
          pageBreakByTeacher={pageBreakPerGroup}
          showGrades={showGrades}
        />
      )}
      {reportMode === "detailed_class" && (
        <MonitoringDetailedByClassPrintDocument
          schoolYear={data.council.schoolYear}
          generatedLabel={generatedLabel}
          classes={classGroups}
          pageBreakByClass={pageBreakPerGroup}
          showGrades={showGrades}
        />
      )}
    </CouncilPrintShell>
  );
}
