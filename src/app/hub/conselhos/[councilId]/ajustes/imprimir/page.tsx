"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { AlertCircle, Loader2 } from "lucide-react";
import { CouncilPrintShell } from "@/components/class-council/CouncilPrintDocuments";
import { GradeAdjustmentsPrintDocument, type FinalCouncilGeneralPrintData } from "@/components/class-council/FinalCouncilPrintDocuments";
import { councilFetch } from "@/lib/class-council/client";

export default function CouncilAdjustmentsPrintPage() {
  const { councilId } = useParams<{ councilId: string }>();
  const [data, setData] = useState<FinalCouncilGeneralPrintData | null>(null);
  const [error, setError] = useState("");
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    let active = true;
    councilFetch<FinalCouncilGeneralPrintData>(`/api/class-councils/${councilId}`)
      .then((result) => { if (active) setData(result); })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Falha ao carregar o relatório de ajustes."); });
    return () => { active = false; };
  }, [councilId]);

  if (error) return <main className="mx-auto max-w-3xl p-8"><p className="flex items-center gap-2 text-destructive"><AlertCircle className="h-5 w-5" />{error}</p></main>;
  if (!data) return <main className="grid min-h-[60vh] place-items-center"><p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" />Preparando relatório de ajustes...</p></main>;

  const documentTitle = `Ajustes de Nota - Conselho Final ${data.council.school_year}`;
  const subtitle = `${data.council.school_year} · 4º bimestre · ${new Date(`${data.council.meeting_date}T12:00:00`).toLocaleDateString("pt-BR")} · ${data.council.consider_formative_itineraries ? "Itinerários considerados" : "Itinerários incluídos como ajuste automático"}`;

  return (
    <CouncilPrintShell backHref={`/hub/conselhos/${councilId}`} documentTitle={documentTitle} compact={compact} onCompactChange={setCompact}>
      <GradeAdjustmentsPrintDocument title="Relatório de Ajustes de Nota — Conselho Final" subtitle={subtitle} items={data.gradeAdjustmentItems ?? []} />
    </CouncilPrintShell>
  );
}
