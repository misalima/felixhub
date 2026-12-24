"use client";

import { useParams } from "next/navigation";
import { ClosingResultMonitoring } from "@/components/class-council/ClosingResultMonitoring";

export default function ClosingMonitoringPage() {
  const { councilId } = useParams<{ councilId: string }>();
  return <ClosingResultMonitoring councilId={councilId} />;
}
