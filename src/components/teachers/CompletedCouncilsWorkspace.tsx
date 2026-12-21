"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { HubHeader } from "@/components/hub/HubHeader";
import { PageHeader } from "@/components/hub/PageHeader";
import { councilFetch } from "@/lib/class-council/client";
import type { CouncilEffect } from "@/lib/teachers/preview";

type CompletedRegistry = {
  schoolYear: number;
  version: number;
  availableYears: number[];
  completedCouncils: Array<{ councilId: string; councilLabel: string; effects: CouncilEffect[] }>;
};

const effectLabels: Record<CouncilEffect["kind"], string> = {
  fill: "Preencher",
  update: "Atualizar",
  manual_conflict: "Nome manual diferente",
  clear: "Limpar",
  clear_manual_conflict: "Nome manual seria limpo",
};

function toggle(list: string[], value: string, checked: boolean) {
  return checked ? [...new Set([...list, value])] : list.filter((item) => item !== value);
}

function initialYear(value: string | null) {
  const year = Number(value);
  return Number.isInteger(year) && year >= 2020 && year <= 2100 ? year : new Date().getFullYear();
}

export function CompletedCouncilsWorkspace() {
  const searchParams = useSearchParams();
  const [year, setYear] = useState(() => initialYear(searchParams.get("year")));
  const [registry, setRegistry] = useState<CompletedRegistry | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedCompleted, setSelectedCompleted] = useState<string[]>([]);
  const [overwriteCompleted, setOverwriteCompleted] = useState<string[]>([]);
  const [applyingCompleted, setApplyingCompleted] = useState(false);

  const load = useCallback(async (selectedYear: number) => {
    setLoading(true);
    setError("");
    try {
      setRegistry(await councilFetch<CompletedRegistry>(`/api/teachers?year=${selectedYear}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível carregar os conselhos concluídos.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(year);
  }, [load, year]);

  async function applyCompleted() {
    if (!registry) return;
    setApplyingCompleted(true);
    try {
      await councilFetch("/api/teachers/completed-councils", {
        method: "POST",
        body: JSON.stringify({
          schoolYear: registry.schoolYear,
          councilIds: selectedCompleted,
          overwriteManualSubjectIds: overwriteCompleted,
          expectedVersion: registry.version,
        }),
      });
      toast.success("Lotação aplicada aos conselhos concluídos selecionados.");
      setSelectedCompleted([]);
      setOverwriteCompleted([]);
      await load(year);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível aplicar a lotação.");
    } finally {
      setApplyingCompleted(false);
    }
  }

  return (
    <div className="hub-app-background flex min-h-screen flex-col">
      <HubHeader module={{ label: "Professores", href: "/hub/professores" }} />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        <Button variant="ghost" asChild className="mb-4 -ml-2">
          <Link href={`/hub/professores?year=${year}`}><ArrowLeft className="h-4 w-4" />Voltar para professores</Link>
        </Button>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <PageHeader
            icon={CheckCircle2}
            title="Conselhos concluídos"
            description="Opção excepcional para levar a lotação atual aos conselhos que já foram concluídos."
            className="mb-0"
          />
          <div className="flex items-center gap-2">
            <Label htmlFor="completed-councils-year" className="text-sm">Ano letivo</Label>
            <Select
              value={String(year)}
              onValueChange={(value) => {
                setYear(Number(value));
                setSelectedCompleted([]);
                setOverwriteCompleted([]);
              }}
            >
              <SelectTrigger id="completed-councils-year" className="w-28 bg-white"><SelectValue /></SelectTrigger>
              <SelectContent>
                {(registry?.availableYears ?? [year]).map((item) => <SelectItem key={item} value={String(item)}>{item}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>

        {error && <p className="mt-6 flex items-center gap-2 text-sm text-destructive"><AlertCircle className="h-4 w-4" />{error}</p>}

        {loading && !registry ? (
          <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando conselhos concluídos...</p>
        ) : registry && (
          <section className="mt-6 min-w-0 rounded-2xl border bg-white p-5 dark:bg-card">
            <h2 className="font-semibold">Alteração excepcional de professores em conselhos já concluídos</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Os conselhos concluídos mantêm os professores registrados quando foram encerrados. A importação e as correções da lotação atualizam automaticamente apenas os conselhos abertos.
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Use esta tela somente se precisar substituir esses nomes pela lotação de {registry.schoolYear}. Marque o conselho, confira as diferenças e clique em “Aplicar aos conselhos selecionados”. Nomes preenchidos manualmente e diferentes da lotação são preservados, a menos que a substituição seja marcada.
            </p>
            {registry.completedCouncils.length === 0 ? (
              <p className="mt-4 text-sm text-muted-foreground">Nenhum conselho concluído de {registry.schoolYear} tem professores diferentes da lotação.</p>
            ) : (
              <div className="mt-4 space-y-4">
                {registry.completedCouncils.map((council) => (
                  <div key={council.councilId} className="min-w-0 rounded-xl border p-4">
                    <label className="flex items-center gap-2 font-medium">
                      <Checkbox checked={selectedCompleted.includes(council.councilId)} onCheckedChange={(checked) => setSelectedCompleted(toggle(selectedCompleted, council.councilId, checked === true))} />
                      {council.councilLabel} · {council.effects.length} diferenças
                    </label>
                    <div className="mt-3 space-y-2 md:hidden">
                      {council.effects.map((effect) => (
                        <div key={effect.subjectId} className="rounded-lg border p-3 text-sm">
                          <p className="font-medium">{effect.className} · {effect.subject}</p>
                          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                            <dt className="text-muted-foreground">Atual</dt>
                            <dd>{effect.currentTeacher ?? "—"}</dd>
                            <dt className="text-muted-foreground">Lotação</dt>
                            <dd>{effect.nextTeacher ?? "Remover"}</dd>
                            <dt className="text-muted-foreground">Alteração</dt>
                            <dd>{effectLabels[effect.kind]}</dd>
                          </dl>
                          {(effect.kind === "manual_conflict" || effect.kind === "clear_manual_conflict") && (
                            <label className="mt-2 flex items-center gap-2">
                              <Checkbox
                                aria-label={`Substituir nome manual de ${effect.subject} em ${effect.className}, ${council.councilLabel}`}
                                checked={overwriteCompleted.includes(effect.subjectId)}
                                onCheckedChange={(checked) => setOverwriteCompleted(toggle(overwriteCompleted, effect.subjectId, checked === true))}
                              />
                              Substituir nome manual
                            </label>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="mt-3 hidden max-w-full overflow-x-auto md:block">
                      <table className="w-full text-sm">
                        <thead className="text-left text-muted-foreground">
                          <tr className="border-b"><th className="py-2 pr-3">Turma</th><th className="py-2 pr-3">Disciplina</th><th className="py-2 pr-3">Atual</th><th className="py-2 pr-3">Lotação</th><th className="py-2 pr-3">Alteração</th><th className="py-2">Substituir manual</th></tr>
                        </thead>
                        <tbody>
                          {council.effects.map((effect) => (
                            <tr key={effect.subjectId} className="border-b last:border-0">
                              <td className="py-2 pr-3">{effect.className}</td>
                              <td className="py-2 pr-3">{effect.subject}</td>
                              <td className="py-2 pr-3">{effect.currentTeacher ?? "—"}</td>
                              <td className="py-2 pr-3">{effect.nextTeacher ?? "Remover"}</td>
                              <td className="py-2 pr-3">{effectLabels[effect.kind]}</td>
                              <td className="py-2">
                                {(effect.kind === "manual_conflict" || effect.kind === "clear_manual_conflict") && (
                                  <Checkbox
                                    aria-label={`Substituir nome manual de ${effect.subject} em ${effect.className}, ${council.councilLabel}`}
                                    checked={overwriteCompleted.includes(effect.subjectId)}
                                    onCheckedChange={(checked) => setOverwriteCompleted(toggle(overwriteCompleted, effect.subjectId, checked === true))}
                                  />
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
                <div className="sticky bottom-4 z-20 flex justify-end rounded-xl border bg-background p-3 shadow-lg">
                <Button className="h-11 sm:h-10" onClick={applyCompleted} disabled={!selectedCompleted.length || applyingCompleted}>
                  {applyingCompleted ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}Aplicar aos conselhos selecionados
                </Button>
                </div>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
