"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { AlertCircle, AlertTriangle, Loader2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { CouncilPrintShell } from "@/components/class-council/CouncilPrintDocuments";
import {
  PublicFinalDisclosurePrintDocument,
  type PublicDisclosureClassSection,
  type PublicDisclosureLayout,
} from "@/components/class-council/FinalCouncilPrintDocuments";
import { councilFetch } from "@/lib/class-council/client";
import { buildPublicFinalDisclosureRows, evaluateFinalStudent } from "@/lib/class-council/finalCouncil";
import type { ClassWorkspaceData } from "@/types/class-council";
import { ClosingClassPrint } from "@/components/class-council/ClosingPrintPage";

export default function ClassPublicDisclosurePrintPage() {
  const { councilId, classId } = useParams<{ councilId: string; classId: string }>();
  const [data, setData] = useState<ClassWorkspaceData | null>(null);
  const [error, setError] = useState("");
  const [compact, setCompact] = useState(false);
  const [layout, setLayout] = useState<PublicDisclosureLayout>("summary");
  const [showRequiredGrade, setShowRequiredGrade] = useState(true);
  const [showSituation, setShowSituation] = useState(true);
  const [includeDropouts, setIncludeDropouts] = useState(true);
  const [omitDirectFailures, setOmitDirectFailures] = useState(false);

  useEffect(() => {
    let active = true;
    councilFetch<ClassWorkspaceData>(`/api/class-councils/${councilId}/classes/${classId}`)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : "Falha ao carregar o relatório de divulgação da turma.");
      });
    return () => {
      active = false;
    };
  }, [classId, councilId]);

  const { section, missingGradesCount } = useMemo(() => {
    if (!data) return { section: null as PublicDisclosureClassSection | null, missingGradesCount: 0 };
    const evaluated = data.students.map((student) => ({
      enrollmentId: student.enrollmentId,
      name: student.name,
      evaluation: evaluateFinalStudent(
        {
          gradeLevel: data.class.grade_level ?? null,
          attendanceRate: student.attendanceRate,
          enrollmentStatus: student.enrollmentStatus,
          attendanceSituation: student.attendanceSituation,
          finalResultOverride: student.finalResultOverride ?? null,
          manualAdjustmentSubjectIds: student.gradeAdjustmentSubjectIds ?? [],
          manualAllowFinalExamSubjectIds: student.allowFinalExamSubjectIds ?? [],
          results: student.results.map((item) => ({
            subjectId: item.subject_id,
            subjectName: item.subjectName,
            term: item.term,
            grade: item.grade,
            gradeMarker: item.grade_marker,
          })),
        },
        { considerFormativeItineraries: Boolean(data.council.consider_formative_itineraries) },
      ),
    }));

    return {
      section: {
        classId: data.class.id,
        className: data.class.display_name,
        officialCode: data.class.official_code,
        rows: buildPublicFinalDisclosureRows(evaluated, { includeDropouts, omitDirectFailures }),
      },
      missingGradesCount: evaluated.filter((item) => item.evaluation.status === "no_result").length,
    };
  }, [data, includeDropouts, omitDirectFailures]);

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

  if (!data || !section) {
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

  const documentTitle = `Turma ${data.class.display_name} - ${omitDirectFailures ? "Recuperação Final" : "Recuperação Final e Reprovados"} - ${data.council.school_year}`;

  const toolbarExtra = (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm shadow-xs">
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
    return <ClosingClassPrint data={data} report="disclosure" backHref={`/hub/conselhos/${councilId}/turmas/${classId}`} compact={compact} onCompactChange={setCompact} />;
  }
  return (
    <CouncilPrintShell
      backHref={`/hub/conselhos/${councilId}/turmas/${classId}`}
      documentTitle={documentTitle}
      compact={compact}
      onCompactChange={setCompact}
      orientation={layout === "matrix" ? "landscape" : "portrait"}
      toolbarExtra={toolbarExtra}
    >
      <PublicFinalDisclosurePrintDocument
        schoolYear={data.council.school_year}
        meetingDate={data.council.meeting_date}
        sections={[section]}
        layout={layout}
        showRequiredGrade={showRequiredGrade}
        showSituation={showSituation}
        omitDirectFailures={omitDirectFailures}
        pageBreakByClass={false}
      />
    </CouncilPrintShell>
  );
}
