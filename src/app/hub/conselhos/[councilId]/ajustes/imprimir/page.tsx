"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { AlertCircle, Loader2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CouncilPrintShell } from "@/components/class-council/CouncilPrintDocuments";
import {
  GradeAdjustmentsPrintDocument,
  type FinalCouncilGeneralPrintData,
  type GradeAdjustmentsGroupBy,
} from "@/components/class-council/FinalCouncilPrintDocuments";
import { PrintClassMultiSelect } from "@/components/class-council/PrintClassMultiSelect";
import { councilFetch } from "@/lib/class-council/client";
import { shortSubjectName } from "@/lib/class-council/presentation";
import { ClosingOverviewPrint } from "@/components/class-council/ClosingPrintPage";

export default function CouncilAdjustmentsPrintPage() {
  const { councilId } = useParams<{ councilId: string }>();
  const [data, setData] = useState<FinalCouncilGeneralPrintData | null>(null);
  const [error, setError] = useState("");
  const [compact, setCompact] = useState(false);
  const [groupBy, setGroupBy] = useState<GradeAdjustmentsGroupBy>("class");
  const [selectedClassIds, setSelectedClassIds] = useState<string[] | null>(null);
  const [selectedSubjectName, setSelectedSubjectName] = useState("all");
  const [includeItineraries, setIncludeItineraries] = useState(true);
  const [pageBreakByGroup, setPageBreakByGroup] = useState(false);
  const [showEnrollmentNumber, setShowEnrollmentNumber] = useState(false);

  useEffect(() => {
    let active = true;
    councilFetch<FinalCouncilGeneralPrintData>(`/api/class-councils/${councilId}`)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : "Falha ao carregar o relatório de ajustes.");
      });
    return () => {
      active = false;
    };
  }, [councilId]);

  const { filteredItems, subjectOptions, hasItineraryItems } = useMemo(() => {
    const allItems = data?.gradeAdjustmentItems ?? [];
    const hasItineraries = allItems.some((item) => item.adjustmentSource === "itinerary");
    const selectedSet = selectedClassIds === null ? null : new Set(selectedClassIds);

    const byClassAndType = allItems.filter((item) => {
      if (selectedSet !== null && !selectedSet.has(item.classId)) return false;
      if (!includeItineraries && item.adjustmentSource === "itinerary") return false;
      return true;
    });

    const subjects = [...new Set(byClassAndType.map((item) => item.subjectName))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    const items = selectedSubjectName === "all"
      ? byClassAndType
      : byClassAndType.filter((item) => item.subjectName === selectedSubjectName);

    return {
      filteredItems: items,
      subjectOptions: subjects,
      hasItineraryItems: hasItineraries,
    };
  }, [data?.gradeAdjustmentItems, includeItineraries, selectedClassIds, selectedSubjectName]);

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

  if (!data) {
    return (
      <main className="grid min-h-[60vh] place-items-center">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          Preparando relatório de ajustes...
        </p>
      </main>
    );
  }

  const selectedClasses = selectedClassIds === null
    ? data.classes
    : data.classes.filter((item) => selectedClassIds.includes(item.id)).sort((a, b) => a.display_name.localeCompare(b.display_name, "pt-BR"));
  const classTitlePart = selectedClassIds === null || selectedClasses.length === data.classes.length
    ? null
    : selectedClasses.length === 1
      ? `Turma ${selectedClasses[0].display_name}`
      : selectedClasses.length <= 3
        ? `Turmas ${selectedClasses.map((item) => item.display_name).join(", ")}`
        : `${selectedClasses.length} turmas`;

  const documentTitle = [
    classTitlePart,
    selectedSubjectName !== "all" ? shortSubjectName(selectedSubjectName) : null,
    "Ajustes de Nota",
    `Conselho de Classe ${data.council.school_year}`,
  ].filter(Boolean).join(" - ");

  const subtitle = `${data.council.school_year} · 4º bimestre · ${new Date(`${data.council.meeting_date}T12:00:00`).toLocaleDateString("pt-BR")}`;

  const toolbarExtra = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm shadow-xs">
      <button
        type="button"
        role="switch"
        aria-checked={groupBy === "subject"}
        onClick={() => setGroupBy((current) => (current === "class" ? "subject" : "class"))}
        className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 outline-none transition hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className={`relative h-4 w-8 rounded-full transition-colors ${groupBy === "subject" ? "bg-primary" : "bg-slate-300"}`} aria-hidden="true">
          <span className={`absolute left-0.5 top-0.5 h-3 w-3 rounded-full bg-white shadow-sm transition-transform ${groupBy === "subject" ? "translate-x-4" : "translate-x-0"}`} />
        </span>
        Agrupar por disciplina
      </button>
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-slate-600">Turmas:</span>
        <PrintClassMultiSelect
          classes={data.classes}
          selectedClassIds={selectedClassIds}
          onChange={setSelectedClassIds}
        />
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-slate-600">Disciplina:</span>
        <Select value={selectedSubjectName} onValueChange={setSelectedSubjectName}>
          <SelectTrigger aria-label="Filtrar disciplina" className="h-8 w-52 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas as disciplinas</SelectItem>
            {subjectOptions.map((name) => (
              <SelectItem key={name} value={name}>
                {shortSubjectName(name)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {hasItineraryItems && (
        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
          <Checkbox checked={includeItineraries} onCheckedChange={(value) => setIncludeItineraries(value === true)} />
          Incluir itinerários
        </label>
      )}
      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
        <Checkbox checked={pageBreakByGroup} onCheckedChange={(value) => setPageBreakByGroup(value === true)} />
        {groupBy === "subject" ? "1 disciplina por página" : "1 turma por página"}
      </label>
      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
        <Checkbox checked={showEnrollmentNumber} onCheckedChange={(value) => setShowEnrollmentNumber(value === true)} />
        Mostrar matrícula
      </label>
    </div>
  );

  if (data.council.council_kind === "final") {
    return <ClosingOverviewPrint data={data as unknown as Parameters<typeof ClosingOverviewPrint>[0]["data"]} report="adjustments" backHref={`/hub/conselhos/${councilId}`} compact={compact} onCompactChange={setCompact} />;
  }
  return (
    <CouncilPrintShell
      backHref={`/hub/conselhos/${councilId}`}
      documentTitle={documentTitle}
      compact={compact}
      onCompactChange={setCompact}
      toolbarExtra={toolbarExtra}
    >
      <GradeAdjustmentsPrintDocument
        title="Relatório de Ajustes de Nota — Conselho de Classe"
        subtitle={subtitle}
        items={filteredItems}
        groupBy={groupBy}
        pageBreakByGroup={pageBreakByGroup}
        showEnrollmentNumber={showEnrollmentNumber}
      />
    </CouncilPrintShell>
  );
}
