"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { AlertCircle, Loader2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CouncilPrintShell } from "@/components/class-council/CouncilPrintDocuments";
import {
  TeacherFinalDisclosurePrintDocument,
  type TeacherDisclosureClassSection,
} from "@/components/class-council/FinalCouncilPrintDocuments";
import { councilFetch } from "@/lib/class-council/client";
import { buildTeacherFinalDisclosureGroups, evaluateFinalStudent } from "@/lib/class-council/finalCouncil";
import { shortSubjectName } from "@/lib/class-council/presentation";
import type { ClassWorkspaceData } from "@/types/class-council";
import { ClosingClassPrint } from "@/components/class-council/ClosingPrintPage";

export default function ClassTeacherDisclosurePrintPage() {
  const { councilId, classId } = useParams<{ councilId: string; classId: string }>();
  const [data, setData] = useState<ClassWorkspaceData | null>(null);
  const [error, setError] = useState("");
  const [compact, setCompact] = useState(false);
  const [selectedSubjectId, setSelectedSubjectId] = useState("all");
  const [includeApproved, setIncludeApproved] = useState(false);
  const [showRequiredGrade, setShowRequiredGrade] = useState(true);

  useEffect(() => {
    let active = true;
    councilFetch<ClassWorkspaceData>(`/api/class-councils/${councilId}/classes/${classId}`)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : "Falha ao carregar o relatório para professores.");
      });
    return () => {
      active = false;
    };
  }, [classId, councilId]);

  const { section, subjectOptions } = useMemo(() => {
    if (!data) return { section: null as TeacherDisclosureClassSection | null, subjectOptions: [] as Array<{ id: string; name: string }> };
    const teacherBySubjectId = new Map(data.subjects.map((subject) => [subject.id, subject.teacher_name]));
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

    const groups = buildTeacherFinalDisclosureGroups(evaluated, {
      teacherBySubjectId,
      includeApproved,
    });

    return {
      section: {
        classId: data.class.id,
        className: data.class.display_name,
        officialCode: data.class.official_code,
        subjects: selectedSubjectId === "all"
          ? groups
          : groups.filter((group) => group.subjectId === selectedSubjectId),
      },
      subjectOptions: groups.map((group) => ({ id: group.subjectId, name: group.subjectName })),
    };
  }, [data, includeApproved, selectedSubjectId]);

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

  const selectedSubject = subjectOptions.find((item) => item.id === selectedSubjectId);
  const documentTitle = [
    `Turma ${data.class.display_name}`,
    selectedSubject ? shortSubjectName(selectedSubject.name) : null,
    "Resultado - Conselho de Classe do 4º Bimestre",
    String(data.council.school_year),
  ].filter(Boolean).join(" - ");

  const toolbarExtra = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm shadow-xs">
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-slate-600">Disciplina:</span>
        <Select value={selectedSubjectId} onValueChange={setSelectedSubjectId}>
          <SelectTrigger aria-label="Filtrar disciplina" className="h-8 w-52 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas as disciplinas</SelectItem>
            {subjectOptions.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {shortSubjectName(item.name)}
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
    </div>
  );

  if (data.council.council_kind === "final") {
    return <ClosingClassPrint data={data} report="teachers" backHref={`/hub/conselhos/${councilId}/turmas/${classId}`} compact={compact} onCompactChange={setCompact} />;
  }
  return (
    <CouncilPrintShell
      backHref={`/hub/conselhos/${councilId}/turmas/${classId}`}
      documentTitle={documentTitle}
      compact={compact}
      onCompactChange={setCompact}
      toolbarExtra={toolbarExtra}
    >
      <TeacherFinalDisclosurePrintDocument
        schoolYear={data.council.school_year}
        meetingDate={data.council.meeting_date}
        sections={[section]}
        showRequiredGrade={showRequiredGrade}
        includeApproved={includeApproved}
        pageBreakByClass={false}
      />
    </CouncilPrintShell>
  );
}
