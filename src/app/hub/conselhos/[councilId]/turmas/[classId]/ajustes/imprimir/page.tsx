"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { AlertCircle, Loader2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CouncilPrintShell } from "@/components/class-council/CouncilPrintDocuments";
import { GradeAdjustmentsPrintDocument, type GradeAdjustmentReportItem } from "@/components/class-council/FinalCouncilPrintDocuments";
import { councilFetch } from "@/lib/class-council/client";
import { evaluateFinalStudent } from "@/lib/class-council/finalCouncil";
import { shortSubjectName } from "@/lib/class-council/presentation";
import type { ClassWorkspaceData } from "@/types/class-council";
import { ClosingClassPrint } from "@/components/class-council/ClosingPrintPage";

export default function ClassAdjustmentsPrintPage() {
  const { councilId, classId } = useParams<{ councilId: string; classId: string }>();
  const [data, setData] = useState<ClassWorkspaceData | null>(null);
  const [error, setError] = useState("");
  const [compact, setCompact] = useState(false);
  const [selectedSubjectId, setSelectedSubjectId] = useState("all");
  const [includeItineraries, setIncludeItineraries] = useState(true);
  const [showEnrollmentNumber, setShowEnrollmentNumber] = useState(false);

  useEffect(() => {
    let active = true;
    councilFetch<ClassWorkspaceData>(`/api/class-councils/${councilId}/classes/${classId}`)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : "Falha ao carregar os ajustes da turma.");
      });
    return () => {
      active = false;
    };
  }, [classId, councilId]);

  const { allItems, filteredItems, subjectOptions, hasItineraryItems } = useMemo(() => {
    if (!data) {
      return {
        allItems: [] as GradeAdjustmentReportItem[],
        filteredItems: [] as GradeAdjustmentReportItem[],
        subjectOptions: [] as Array<{ id: string; name: string }>,
        hasItineraryItems: false,
      };
    }
    const teacherBySubject = new Map(data.subjects.map((subject) => [subject.id, subject.teacher_name]));
    const list: GradeAdjustmentReportItem[] = [];
    for (const student of data.students) {
      const termGradesBySubject = new Map<string, Partial<Record<1 | 2 | 3 | 4, number | null>>>();
      for (const result of student.results) {
        if (result.term < 1 || result.term > 4) continue;
        const map = termGradesBySubject.get(result.subject_id) ?? {};
        map[result.term as 1 | 2 | 3 | 4] = result.grade;
        termGradesBySubject.set(result.subject_id, map);
      }
      const evaluation = evaluateFinalStudent(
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
      );
      if (evaluation.status === "transferred" || evaluation.status === "dropout") continue;
      for (const subject of evaluation.adjustmentSubjects) {
        if (!subject.adjustmentSource) continue;
        list.push({
          classId: data.class.id,
          className: data.class.display_name,
          officialCode: data.class.official_code,
          subjectId: subject.subjectId,
          subjectName: subject.subjectName,
          teacherName: teacherBySubject.get(subject.subjectId) ?? null,
          enrollmentId: student.enrollmentId,
          studentName: student.name,
          enrollmentNumber: student.enrollmentNumber,
          adjustmentSource: subject.adjustmentSource,
          accumulatedPoints: subject.accumulatedPoints,
          annualAverage: subject.annualAverage,
          termGrades: termGradesBySubject.get(subject.subjectId) ?? {},
          missingPoints: subject.missingPoints,
        });
      }
      for (const subject of evaluation.allowedFinalExamSubjects) {
        list.push({
          classId: data.class.id,
          className: data.class.display_name,
          officialCode: data.class.official_code,
          subjectId: subject.subjectId,
          subjectName: subject.subjectName,
          teacherName: teacherBySubject.get(subject.subjectId) ?? null,
          enrollmentId: student.enrollmentId,
          studentName: student.name,
          enrollmentNumber: student.enrollmentNumber,
          adjustmentSource: "allow_final_exam",
          accumulatedPoints: subject.accumulatedPoints,
          annualAverage: subject.annualAverage,
          termGrades: termGradesBySubject.get(subject.subjectId) ?? {},
          missingPoints: subject.missingPointsForFinal,
        });
      }
    }

    const byType = includeItineraries ? list : list.filter((item) => item.adjustmentSource !== "itinerary");
    const subjectMap = new Map<string, string>();
    for (const item of byType) subjectMap.set(item.subjectId, item.subjectName);
    const subjects = [...subjectMap.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    const filtered = selectedSubjectId === "all"
      ? byType
      : byType.filter((item) => item.subjectId === selectedSubjectId);

    return {
      allItems: list,
      filteredItems: filtered,
      subjectOptions: subjects,
      hasItineraryItems: list.some((item) => item.adjustmentSource === "itinerary"),
    };
  }, [data, includeItineraries, selectedSubjectId]);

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
          Preparando ajustes da turma...
        </p>
      </main>
    );
  }

  const selectedSubject = subjectOptions.find((item) => item.id === selectedSubjectId);
  const documentTitle = [
    `Turma ${data.class.display_name}`,
    selectedSubject ? shortSubjectName(selectedSubject.name) : null,
    "Ajustes de Nota",
    String(data.council.school_year),
  ].filter(Boolean).join(" - ");
  const subtitle = `Turma ${data.class.display_name} (${data.class.official_code}) · 4º bimestre de ${data.council.school_year} · ${new Date(`${data.council.meeting_date}T12:00:00`).toLocaleDateString("pt-BR")}`;

  const toolbarExtra = allItems.length > 0 ? (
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
      {hasItineraryItems && (
        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
          <Checkbox checked={includeItineraries} onCheckedChange={(value) => setIncludeItineraries(value === true)} />
          Incluir itinerários
        </label>
      )}
      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
        <Checkbox checked={showEnrollmentNumber} onCheckedChange={(value) => setShowEnrollmentNumber(value === true)} />
        Mostrar matrícula
      </label>
    </div>
  ) : undefined;

  if (data.council.council_kind === "final") {
    return <ClosingClassPrint data={data} report="adjustments" backHref={`/hub/conselhos/${councilId}/turmas/${classId}`} compact={compact} onCompactChange={setCompact} />;
  }
  return (
    <CouncilPrintShell
      backHref={`/hub/conselhos/${councilId}/turmas/${classId}`}
      documentTitle={documentTitle}
      compact={compact}
      onCompactChange={setCompact}
      toolbarExtra={toolbarExtra}
    >
      <GradeAdjustmentsPrintDocument
        title={`Ajustes de Nota — Turma ${data.class.display_name}`}
        subtitle={subtitle}
        items={filteredItems}
        showEnrollmentNumber={showEnrollmentNumber}
      />
    </CouncilPrintShell>
  );
}
