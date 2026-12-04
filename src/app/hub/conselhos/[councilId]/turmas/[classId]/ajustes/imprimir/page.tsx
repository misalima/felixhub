"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { AlertCircle, Loader2 } from "lucide-react";
import { CouncilPrintShell } from "@/components/class-council/CouncilPrintDocuments";
import { GradeAdjustmentsPrintDocument, type GradeAdjustmentReportItem } from "@/components/class-council/FinalCouncilPrintDocuments";
import { councilFetch } from "@/lib/class-council/client";
import { evaluateFinalStudent } from "@/lib/class-council/finalCouncil";
import type { ClassWorkspaceData } from "@/types/class-council";

export default function ClassAdjustmentsPrintPage() {
  const { councilId, classId } = useParams<{ councilId: string; classId: string }>();
  const [data, setData] = useState<ClassWorkspaceData | null>(null);
  const [error, setError] = useState("");
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    let active = true;
    councilFetch<ClassWorkspaceData>(`/api/class-councils/${councilId}/classes/${classId}`)
      .then((result) => { if (active) setData(result); })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Falha ao carregar os ajustes da turma."); });
    return () => { active = false; };
  }, [classId, councilId]);

  const items = useMemo<GradeAdjustmentReportItem[]>(() => {
    if (!data) return [];
    const teacherBySubject = new Map(data.subjects.map((subject) => [subject.id, subject.teacher_name]));
    const list: GradeAdjustmentReportItem[] = [];
    for (const student of data.students) {
      const evaluation = evaluateFinalStudent({
        gradeLevel: data.class.grade_level ?? null,
        attendanceRate: student.attendanceRate,
        enrollmentStatus: student.enrollmentStatus,
        attendanceSituation: student.attendanceSituation,
        finalResultOverride: student.finalResultOverride ?? null,
        manualAdjustmentSubjectIds: student.gradeAdjustmentSubjectIds ?? [],
        results: student.results.map((item) => ({
          subjectId: item.subject_id,
          subjectName: item.subjectName,
          term: item.term,
          grade: item.grade,
          gradeMarker: item.grade_marker,
        })),
      }, { considerFormativeItineraries: Boolean(data.council.consider_formative_itineraries) });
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
          missingPoints: subject.missingPoints,
        });
      }
    }
    return list;
  }, [data]);

  if (error) return <main className="mx-auto max-w-3xl p-8"><p className="flex items-center gap-2 text-destructive"><AlertCircle className="h-5 w-5" />{error}</p></main>;
  if (!data) return <main className="grid min-h-[60vh] place-items-center"><p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" />Preparando ajustes da turma...</p></main>;

  const documentTitle = `Ajustes de Nota - Turma ${data.class.display_name} - ${data.council.school_year}`;
  const subtitle = `Turma ${data.class.display_name} (${data.class.official_code}) · 4º bimestre de ${data.council.school_year} · ${new Date(`${data.council.meeting_date}T12:00:00`).toLocaleDateString("pt-BR")}`;

  return (
    <CouncilPrintShell backHref={`/hub/conselhos/${councilId}/turmas/${classId}`} documentTitle={documentTitle} compact={compact} onCompactChange={setCompact}>
      <GradeAdjustmentsPrintDocument title={`Ajustes de Nota — Turma ${data.class.display_name}`} subtitle={subtitle} items={items} />
    </CouncilPrintShell>
  );
}
