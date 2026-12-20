"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { AlertCircle, AlertTriangle, Loader2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { CouncilPrintShell } from "@/components/class-council/CouncilPrintDocuments";
import {
  PublicFinalDisclosurePrintDocument,
  type FinalCouncilGeneralPrintData,
  type PublicDisclosureClassSection,
  type PublicDisclosureLayout,
} from "@/components/class-council/FinalCouncilPrintDocuments";
import { PrintClassMultiSelect } from "@/components/class-council/PrintClassMultiSelect";
import { councilFetch } from "@/lib/class-council/client";
import { buildPublicFinalDisclosureRows } from "@/lib/class-council/finalCouncil";
import { ClosingOverviewPrint } from "@/components/class-council/ClosingPrintPage";

export default function CouncilPublicDisclosurePrintPage() {
  const { councilId } = useParams<{ councilId: string }>();
  const [data, setData] = useState<FinalCouncilGeneralPrintData | null>(null);
  const [error, setError] = useState("");
  const [compact, setCompact] = useState(false);
  const [selectedClassIds, setSelectedClassIds] = useState<string[] | null>(null);
  const [layout, setLayout] = useState<PublicDisclosureLayout>("summary");
  const [showRequiredGrade, setShowRequiredGrade] = useState(true);
  const [showSituation, setShowSituation] = useState(true);
  const [pageBreakByClass, setPageBreakByClass] = useState(true);
  const [includeDropouts, setIncludeDropouts] = useState(true);
  const [omitDirectFailures, setOmitDirectFailures] = useState(false);

  useEffect(() => {
    let active = true;
    councilFetch<FinalCouncilGeneralPrintData>(`/api/class-councils/${councilId}`)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : "Falha ao carregar o relatório para divulgação.");
      });
    return () => {
      active = false;
    };
  }, [councilId]);

  const { sections, missingGradesCount } = useMemo(() => {
    if (!data) return { sections: [] as PublicDisclosureClassSection[], missingGradesCount: 0 };
    const studentsByClass = new Map<string, NonNullable<FinalCouncilGeneralPrintData["studentDetails"]>>();
    for (const student of data.studentDetails ?? []) {
      const list = studentsByClass.get(student.classId) ?? [];
      list.push(student);
      studentsByClass.set(student.classId, list);
    }

    const selectedSet = selectedClassIds === null ? null : new Set(selectedClassIds);
    const targetClasses = data.classes
      .filter((item) => selectedSet === null || selectedSet.has(item.id))
      .sort((a, b) => a.display_name.localeCompare(b.display_name, "pt-BR"));

    let pendingGradeStudents = 0;
    const builtSections: PublicDisclosureClassSection[] = targetClasses.map((councilClass) => {
      const classStudents = studentsByClass.get(councilClass.id) ?? [];
      const evaluated = classStudents
        .filter((student): student is typeof student & { finalEvaluation: NonNullable<typeof student.finalEvaluation> } => Boolean(student.finalEvaluation))
        .map((student) => ({
          enrollmentId: student.enrollmentId,
          name: student.name,
          evaluation: student.finalEvaluation,
        }));

      pendingGradeStudents += evaluated.filter((item) => item.evaluation.status === "no_result").length;

      return {
        classId: councilClass.id,
        className: councilClass.display_name,
        officialCode: councilClass.official_code,
        rows: buildPublicFinalDisclosureRows(evaluated, { includeDropouts, omitDirectFailures }),
      };
    });

    return { sections: builtSections, missingGradesCount: pendingGradeStudents };
  }, [data, includeDropouts, omitDirectFailures, selectedClassIds]);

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
          Preparando relatório para divulgação...
        </p>
      </main>
    );
  }

  if (data.council.term !== 4) {
    return (
      <main className="mx-auto max-w-3xl p-8">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <AlertCircle className="h-5 w-5" />
          O relatório de divulgação de Recuperação Final e Reprovados está disponível apenas para conselhos do 4º bimestre.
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
    omitDirectFailures ? "Recuperação Final" : "Recuperação Final e Reprovados",
    String(data.council.school_year),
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
        <button
          type="button"
          role="switch"
          aria-checked={layout === "matrix"}
          onClick={() => setLayout((current) => (current === "summary" ? "matrix" : "summary"))}
          className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 outline-none transition hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className={`relative h-4 w-8 rounded-full transition-colors ${layout === "matrix" ? "bg-primary" : "bg-slate-300"}`} aria-hidden="true">
            <span className={`absolute left-0.5 top-0.5 h-3 w-3 rounded-full bg-white shadow-sm transition-transform ${layout === "matrix" ? "translate-x-4" : "translate-x-0"}`} />
          </span>
          Matriz por disciplina (paisagem)
        </button>
        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
          <Checkbox checked={showRequiredGrade} onCheckedChange={(value) => setShowRequiredGrade(value === true)} />
          Mostrar nota mínima na final
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
          <Checkbox checked={showSituation} onCheckedChange={(value) => setShowSituation(value === true)} />
          Mostrar coluna Situação
        </label>
        {sections.length > 1 && (
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
            <Checkbox checked={pageBreakByClass} onCheckedChange={(value) => setPageBreakByClass(value === true)} />
            1 turma por página
          </label>
        )}
        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
          <Checkbox checked={includeDropouts} onCheckedChange={(value) => setIncludeDropouts(value === true)} />
          Incluir desistentes
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
          <Checkbox checked={omitDirectFailures} onCheckedChange={(value) => setOmitDirectFailures(value === true)} />
          Omitir reprovações diretas (apenas finais)
        </label>
      </div>
      {missingGradesCount > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs text-amber-950">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <p>
            <strong>Atenção antes de divulgar:</strong> {missingGradesCount} {missingGradesCount === 1 ? "estudante ainda possui" : "estudantes ainda possuem"} notas pendentes no 4º bimestre (sem resultado fechado). Este aviso não aparece na impressão.
          </p>
        </div>
      )}
    </div>
  );

  if (data.council.council_kind === "final") {
    return <ClosingOverviewPrint data={data as unknown as Parameters<typeof ClosingOverviewPrint>[0]["data"]} report="disclosure" backHref={`/hub/conselhos/${councilId}`} compact={compact} onCompactChange={setCompact} />;
  }
  return (
    <CouncilPrintShell
      backHref={`/hub/conselhos/${councilId}`}
      documentTitle={documentTitle}
      compact={compact}
      onCompactChange={setCompact}
      orientation={layout === "matrix" ? "landscape" : "portrait"}
      toolbarExtra={toolbarExtra}
    >
      <PublicFinalDisclosurePrintDocument
        schoolYear={data.council.school_year}
        meetingDate={data.council.meeting_date}
        sections={sections}
        layout={layout}
        showRequiredGrade={showRequiredGrade}
        showSituation={showSituation}
        omitDirectFailures={omitDirectFailures}
        pageBreakByClass={pageBreakByClass}
      />
    </CouncilPrintShell>
  );
}
