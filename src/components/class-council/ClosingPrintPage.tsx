"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { AlertCircle, Loader2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { CouncilPrintShell } from "@/components/class-council/CouncilPrintDocuments";
import {
  ClosingCouncilPrintDocument,
  closingPrintDataFromOverview,
  closingPrintDataFromWorkspace,
  type ClosingAdjustmentsGroupBy,
  type ClosingPrintReport,
} from "@/components/class-council/ClosingCouncilPrintDocuments";

import { councilFetch } from "@/lib/class-council/client";
import type { ClassWorkspaceData } from "@/types/class-council";

const groupingOptions: Array<{ value: ClosingAdjustmentsGroupBy; label: string }> = [
  { value: "class", label: "Turma" },
  { value: "subject", label: "Disciplina" },
  { value: "teacher", label: "Professor" },
];

const groupingDescriptions: Record<ClosingAdjustmentsGroupBy, string> = {
  class: "Cada turma reúne as disciplinas.",
  subject: "Cada disciplina reúne as turmas.",
  teacher: "Cada professor reúne as disciplinas e as turmas.",
};

function AdjustmentGroupingToggle({
  groupBy,
  onChange,
}: {
  groupBy: ClosingAdjustmentsGroupBy;
  onChange: (groupBy: ClosingAdjustmentsGroupBy) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm shadow-xs">
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-slate-600">Agrupar por:</span>
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5" role="group" aria-label="Agrupar relatório por">
          {groupingOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={groupBy === option.value}
              onClick={() => onChange(option.value)}
              className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium outline-none transition focus-visible:ring-2 focus-visible:ring-ring ${groupBy === option.value ? "bg-white text-slate-950 shadow-sm" : "text-slate-600 hover:text-slate-950"}`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      <span className="text-xs text-slate-600">{groupingDescriptions[groupBy]}</span>
    </div>
  );
}

type OverviewResponse = Parameters<typeof closingPrintDataFromOverview>[0];

export function ClosingOverviewPrint({
  data,
  report,
  backHref,
  compact,
  onCompactChange,
}: {
  data: OverviewResponse;
  report: ClosingPrintReport;
  backHref: string;
  compact: boolean;
  onCompactChange: (compact: boolean) => void;
}) {
  const [groupBy, setGroupBy] = useState<ClosingAdjustmentsGroupBy>("class");
  const [pageBreakByClass, setPageBreakByClass] = useState(true);
  const toolbarExtra = report === "adjustments"
    ? <AdjustmentGroupingToggle groupBy={groupBy} onChange={setGroupBy} />
    : report === "disclosure" && data.classes.length > 1
      ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm shadow-xs">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
            <Checkbox checked={pageBreakByClass} onCheckedChange={(value) => setPageBreakByClass(value === true)} />
            1 turma por página
          </label>
        </div>
      )
      : undefined;
  return (
    <CouncilPrintShell
      backHref={backHref}
      documentTitle={`Conselho final ${data.council.school_year}`}
      compact={compact}
      onCompactChange={onCompactChange}
      toolbarExtra={toolbarExtra}
    >
      <ClosingCouncilPrintDocument
        data={closingPrintDataFromOverview(data)}
        report={report}
        adjustmentGroupBy={groupBy}
        pageBreakByClass={report === "disclosure" && pageBreakByClass}
      />
    </CouncilPrintShell>
  );
}

export function ClosingClassPrint({
  data,
  report,
  backHref,
  compact,
  onCompactChange,
  orientation,
}: {
  data: ClassWorkspaceData;
  report: ClosingPrintReport;
  backHref: string;
  compact: boolean;
  onCompactChange: (compact: boolean) => void;
  orientation?: "portrait" | "landscape";
}) {
  const [groupBy, setGroupBy] = useState<ClosingAdjustmentsGroupBy>("class");
  return (
    <CouncilPrintShell
      backHref={backHref}
      documentTitle={`Turma ${data.class.display_name} - Conselho final ${data.council.school_year}`}
      compact={compact}
      onCompactChange={onCompactChange}
      orientation={orientation}
      toolbarExtra={report === "adjustments" ? <AdjustmentGroupingToggle groupBy={groupBy} onChange={setGroupBy} /> : undefined}
    >
      <ClosingCouncilPrintDocument data={closingPrintDataFromWorkspace(data)} report={report} className={data.class.display_name} adjustmentGroupBy={groupBy} />
    </CouncilPrintShell>
  );
}

export function ClosingRecoveryPrintPage({ scope }: { scope: "council" | "class" }) {
  const { councilId, classId } = useParams<{ councilId: string; classId?: string }>();
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [workspace, setWorkspace] = useState<ClassWorkspaceData | null>(null);
  const [error, setError] = useState("");
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    let active = true;
    const url = scope === "class"
      ? `/api/class-councils/${councilId}/classes/${classId}`
      : `/api/class-councils/${councilId}`;
    councilFetch<OverviewResponse & ClassWorkspaceData>(url)
      .then((result) => {
        if (!active) return;
        if (scope === "class") setWorkspace(result);
        else setOverview(result);
      })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Falha ao carregar a lista de recuperação."); });
    return () => { active = false; };
  }, [classId, councilId, scope]);

  if (error) return <main className="mx-auto max-w-3xl p-8"><p className="flex items-center gap-2 text-destructive"><AlertCircle className="h-5 w-5" />{error}</p></main>;
  if (scope === "class" && workspace) {
    if (workspace.council.council_kind !== "final") return <main className="mx-auto max-w-3xl p-8"><p className="text-sm text-muted-foreground">Esta lista está disponível apenas no conselho final.</p></main>;
    return <ClosingClassPrint data={workspace} report="recovery" backHref={`/hub/conselhos/${councilId}/turmas/${classId}`} compact={compact} onCompactChange={setCompact} />;
  }
  if (scope === "council" && overview) {
    if (overview.council.council_kind !== "final") return <main className="mx-auto max-w-3xl p-8"><p className="text-sm text-muted-foreground">Esta lista está disponível apenas no conselho final.</p></main>;
    return <ClosingOverviewPrint data={overview} report="recovery" backHref={`/hub/conselhos/${councilId}`} compact={compact} onCompactChange={setCompact} />;
  }
  return <main className="grid min-h-[60vh] place-items-center"><p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" />Preparando lista de recuperação...</p></main>;
}
