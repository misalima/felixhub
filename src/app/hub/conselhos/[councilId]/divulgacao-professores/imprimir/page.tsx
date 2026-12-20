"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { AlertCircle, Loader2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CouncilPrintShell } from "@/components/class-council/CouncilPrintDocuments";
import {
  TeacherFinalDisclosurePrintDocument,
  type FinalCouncilGeneralPrintData,
  type TeacherDisclosureClassSection,
} from "@/components/class-council/FinalCouncilPrintDocuments";
import { PrintClassMultiSelect } from "@/components/class-council/PrintClassMultiSelect";
import { councilFetch } from "@/lib/class-council/client";
import { buildTeacherFinalDisclosureGroups } from "@/lib/class-council/finalCouncil";
import { shortSubjectName } from "@/lib/class-council/presentation";
import { ClosingOverviewPrint } from "@/components/class-council/ClosingPrintPage";

export default function CouncilTeacherDisclosurePrintPage() {
  const { councilId } = useParams<{ councilId: string }>();
  const [data, setData] = useState<FinalCouncilGeneralPrintData | null>(null);
  const [error, setError] = useState("");
  const [compact, setCompact] = useState(false);
  const [selectedClassIds, setSelectedClassIds] = useState<string[] | null>(null);
  const [selectedSubjectName, setSelectedSubjectName] = useState("all");
  const [includeApproved, setIncludeApproved] = useState(false);
  const [showRequiredGrade, setShowRequiredGrade] = useState(true);
  const [pageBreakByClass, setPageBreakByClass] = useState(true);

  useEffect(() => {
    let active = true;
    councilFetch<FinalCouncilGeneralPrintData>(`/api/class-councils/${councilId}`)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : "Falha ao carregar o relatório para professores.");
      });
    return () => {
      active = false;
    };
  }, [councilId]);

  const { sections, subjectOptions } = useMemo(() => {
    if (!data) return { sections: [] as TeacherDisclosureClassSection[], subjectOptions: [] as string[] };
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

    const allSubjectNames = new Set<string>();
    const rawSections: TeacherDisclosureClassSection[] = targetClasses.map((councilClass) => {
      const classStudents = studentsByClass.get(councilClass.id) ?? [];
      const evaluated = classStudents
        .filter((student): student is typeof student & { finalEvaluation: NonNullable<typeof student.finalEvaluation> } => Boolean(student.finalEvaluation))
        .map((student) => ({
          enrollmentId: student.enrollmentId,
          name: student.name,
          evaluation: student.finalEvaluation,
        }));

      const groups = buildTeacherFinalDisclosureGroups(evaluated, {
        teacherBySubjectId: data.subjectTeachers,
        includeApproved,
      });
      for (const group of groups) allSubjectNames.add(group.subjectName);

      return {
        classId: councilClass.id,
        className: councilClass.display_name,
        officialCode: councilClass.official_code,
        subjects: selectedSubjectName === "all"
          ? groups
          : groups.filter((group) => group.subjectName === selectedSubjectName),
      };
    });

    const filteredSections = selectedSubjectName === "all"
      ? rawSections
      : rawSections.filter((section) => section.subjects.length > 0);

    return {
      sections: filteredSections,
      subjectOptions: [...allSubjectNames].sort((a, b) => a.localeCompare(b, "pt-BR")),
    };
  }, [data, includeApproved, selectedClassIds, selectedSubjectName]);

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
          Preparando relatório para professores...
        </p>
      </main>
    );
  }

  if (data.council.term !== 4) {
    return (
      <main className="mx-auto max-w-3xl p-8">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <AlertCircle className="h-5 w-5" />
          O relatório de divulgação para professores está disponível apenas para conselhos do 4º bimestre.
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
    "Resultado - Conselho de Classe do 4º Bimestre",
    String(data.council.school_year),
  ].filter(Boolean).join(" - ");

  const toolbarExtra = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm shadow-xs">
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
      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
        <Checkbox checked={includeApproved} onCheckedChange={(value) => setIncludeApproved(value === true)} />
        Incluir aprovados
      </label>
      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
        <Checkbox checked={showRequiredGrade} onCheckedChange={(value) => setShowRequiredGrade(value === true)} />
        Mostrar nota mínima na final
      </label>
      {sections.length > 1 && (
        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
          <Checkbox checked={pageBreakByClass} onCheckedChange={(value) => setPageBreakByClass(value === true)} />
          1 turma por página
        </label>
      )}
    </div>
  );

  if (data.council.council_kind === "final") {
    return <ClosingOverviewPrint data={data as unknown as Parameters<typeof ClosingOverviewPrint>[0]["data"]} report="teachers" backHref={`/hub/conselhos/${councilId}`} compact={compact} onCompactChange={setCompact} />;
  }
  return (
    <CouncilPrintShell
      backHref={`/hub/conselhos/${councilId}`}
      documentTitle={documentTitle}
      compact={compact}
      onCompactChange={setCompact}
      toolbarExtra={toolbarExtra}
    >
      <TeacherFinalDisclosurePrintDocument
        schoolYear={data.council.school_year}
        meetingDate={data.council.meeting_date}
        sections={sections}
        showRequiredGrade={showRequiredGrade}
        includeApproved={includeApproved}
        pageBreakByClass={pageBreakByClass}
      />
    </CouncilPrintShell>
  );
}
