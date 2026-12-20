"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { AlertCircle, AlertTriangle, Loader2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { CouncilPrintShell } from "@/components/class-council/CouncilPrintDocuments";
import {
  FinalFlowPrintDocument,
  type FinalCouncilGeneralPrintData,
} from "@/components/class-council/FinalCouncilPrintDocuments";
import { PrintClassMultiSelect } from "@/components/class-council/PrintClassMultiSelect";
import { councilFetch } from "@/lib/class-council/client";
import { buildFinalFlowReportData } from "@/lib/class-council/finalCouncil";
import { ClosingOverviewPrint } from "@/components/class-council/ClosingPrintPage";

export default function CouncilFinalFlowPrintPage() {
  const { councilId } = useParams<{ councilId: string }>();
  const [data, setData] = useState<FinalCouncilGeneralPrintData | null>(null);
  const [error, setError] = useState("");
  const [compact, setCompact] = useState(false);
  const [selectedClassIds, setSelectedClassIds] = useState<string[] | null>(null);
  const [showRetentionRiskList, setShowRetentionRiskList] = useState(true);
  const [showEffectivelyFailedList, setShowEffectivelyFailedList] = useState(true);
  const [showPartialProgressionList, setShowPartialProgressionList] = useState(false);
  const [showApprovedList, setShowApprovedList] = useState(false);

  useEffect(() => {
    let active = true;
    councilFetch<FinalCouncilGeneralPrintData>(`/api/class-councils/${councilId}`)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : "Falha ao carregar o relatório de fluxo.");
      });
    return () => {
      active = false;
    };
  }, [councilId]);

  const report = useMemo(() => {
    if (!data) return null;
    const selectedSet = selectedClassIds === null ? null : new Set(selectedClassIds);
    const classById = new Map(data.classes.map((item) => [item.id, item]));

    const students = (data.studentDetails ?? [])
      .filter((student) => (selectedSet === null || selectedSet.has(student.classId)) && Boolean(student.finalEvaluation))
      .map((student) => {
        const cls = classById.get(student.classId);
        return {
          enrollmentId: student.enrollmentId,
          name: student.name,
          classId: student.classId,
          className: cls?.display_name ?? student.className,
          gradeLevel: student.gradeLevel ?? cls?.grade_level ?? student.finalEvaluation?.gradeLevel ?? null,
          attendanceRate: student.attendanceRate,
          evaluation: student.finalEvaluation!,
        };
      });

    return buildFinalFlowReportData(students, {
      targetRate: data.council.flow_target_rate ?? null,
    });
  }, [data, selectedClassIds]);

  if (error) {
    return (
      <main className="mx-auto max-w-3xl p-8">
        <p className="flex items-center gap-2 text-destructive">
          <AlertCircle className="h-5 w-5" />
          {error}
        </p>
      </main>
    );
  }

  if (!data || !report) {
    return (
      <main className="grid min-h-[60vh] place-items-center">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          Preparando relatório de fluxo...
        </p>
      </main>
    );
  }

  if (data.council.term !== 4) {
    return (
      <main className="mx-auto max-w-3xl p-8">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <AlertCircle className="h-5 w-5" />
          O relatório de fluxo escolar está disponível apenas para conselhos do 4º bimestre.
        </p>
      </main>
    );
  }

  const selectedClasses = selectedClassIds === null
    ? data.classes
    : data.classes
        .filter((item) => selectedClassIds.includes(item.id))
        .sort((a, b) => a.display_name.localeCompare(b.display_name, "pt-BR"));
  const classTitlePart = selectedClassIds === null || selectedClasses.length === data.classes.length
    ? null
    : selectedClasses.length === 1
      ? `Turma ${selectedClasses[0].display_name}`
      : selectedClasses.length <= 3
        ? `Turmas ${selectedClasses.map((item) => item.display_name).join(", ")}`
        : `${selectedClasses.length} turmas`;

  const documentTitle = [
    classTitlePart,
    "Relatório de Fluxo",
    `Conselho de Classe ${data.council.school_year}`,
  ].filter(Boolean).join(" - ");

  const toolbarExtra = (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm shadow-xs">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-600">Turmas:</span>
          <PrintClassMultiSelect
            classes={data.classes}
            selectedClassIds={selectedClassIds}
            onChange={setSelectedClassIds}
          />
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
          <Checkbox checked={showRetentionRiskList} onCheckedChange={(value) => setShowRetentionRiskList(value === true)} />
          Listar Risco de Retenção
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
          <Checkbox checked={showEffectivelyFailedList} onCheckedChange={(value) => setShowEffectivelyFailedList(value === true)} />
          Listar Efetivamente Reprovados
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
          <Checkbox checked={showPartialProgressionList} onCheckedChange={(value) => setShowPartialProgressionList(value === true)} />
          Listar Progressão Parcial
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
          <Checkbox checked={showApprovedList} onCheckedChange={(value) => setShowApprovedList(value === true)} />
          Listar Aprovados
        </label>
      </div>
      {report.overall.noResultPending > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs text-amber-950">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <p>
            <strong>Notas em aberto:</strong> {report.overall.noResultPending}{" "}
            {report.overall.noResultPending === 1 ? "estudante ainda aguarda" : "estudantes ainda aguardam"} notas do 4º bimestre e está fora da base elegível até o lançamento. Este aviso não aparece na impressão.
          </p>
        </div>
      )}
    </div>
  );

  if (data.council.council_kind === "final") {
    return <ClosingOverviewPrint data={data as unknown as Parameters<typeof ClosingOverviewPrint>[0]["data"]} report="flow" backHref={`/hub/conselhos/${councilId}`} compact={compact} onCompactChange={setCompact} />;
  }
  return (
    <CouncilPrintShell
      backHref={`/hub/conselhos/${councilId}`}
      documentTitle={documentTitle}
      compact={compact}
      onCompactChange={setCompact}
      toolbarExtra={toolbarExtra}
    >
      <FinalFlowPrintDocument
        schoolYear={data.council.school_year}
        meetingDate={data.council.meeting_date}
        considerFormativeItineraries={Boolean(data.council.consider_formative_itineraries)}
        scopeLabel={classTitlePart}
        report={report}
        mode="general"
        showRetentionRiskList={showRetentionRiskList}
        showEffectivelyFailedList={showEffectivelyFailedList}
        showPartialProgressionList={showPartialProgressionList}
        showApprovedList={showApprovedList}
      />
    </CouncilPrintShell>
  );
}
