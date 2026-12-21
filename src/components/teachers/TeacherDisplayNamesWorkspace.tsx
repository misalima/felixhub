"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, ArrowLeft, Loader2, Save, Tag } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { HubHeader } from "@/components/hub/HubHeader";
import { PageHeader } from "@/components/hub/PageHeader";
import { councilFetch } from "@/lib/class-council/client";

type DisplayNameRegistry = {
  schoolYear: number;
  version: number;
  availableYears: number[];
  teachers: Array<{ id: string; fullName: string; displayName: string; assignmentCount: number }>;
};

const controlClass = "border-slate-400 dark:border-slate-500";

function initialYear(value: string | null) {
  const year = Number(value);
  return Number.isInteger(year) && year >= 2020 && year <= 2100 ? year : new Date().getFullYear();
}

export function TeacherDisplayNamesWorkspace() {
  const searchParams = useSearchParams();
  const [year, setYear] = useState(() => initialYear(searchParams.get("year")));
  const [registry, setRegistry] = useState<DisplayNameRegistry | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);
  const [pendingYear, setPendingYear] = useState<number | null>(null);
  const [leaveHref, setLeaveHref] = useState<string | null>(null);
  const versionRef = useRef(1);

  const load = useCallback(async (selectedYear: number) => {
    setLoading(true);
    setError("");
    try {
      const data = await councilFetch<DisplayNameRegistry>(`/api/teachers?year=${selectedYear}`);
      versionRef.current = data.version;
      setRegistry(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível carregar os nomes de exibição.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(year);
  }, [load, year]);

  const changedTeachers = (registry?.teachers ?? []).filter((teacher) => (drafts[teacher.id] ?? teacher.displayName).trim() !== teacher.displayName);
  const listedTeachers = [...(registry?.teachers ?? [])].sort((a, b) => Number(a.assignmentCount === 0) - Number(b.assignmentCount === 0));
  const pendingCount = changedTeachers.length;
  const busy = savingAll || savingKey !== null;

  useEffect(() => {
    if (pendingCount === 0) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    function intercept(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as HTMLElement | null)?.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement) || anchor.target === "_blank") return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      event.preventDefault();
      event.stopPropagation();
      setLeaveHref(url.pathname + url.search + url.hash);
    }
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", intercept, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", intercept, true);
    };
  }, [pendingCount]);

  function chooseYear(value: string) {
    const next = Number(value);
    if (pendingCount > 0) {
      setPendingYear(next);
      return;
    }
    setYear(next);
  }

  function discardOne(teacherId: string) {
    setDrafts((current) => {
      const next = { ...current };
      delete next[teacherId];
      return next;
    });
  }

  async function saveDisplayName(teacherId: string) {
    if (!registry) return;
    const result = await councilFetch<{ version?: number }>(`/api/teachers/${teacherId}`, {
      method: "PATCH",
      body: JSON.stringify({ displayName: drafts[teacherId], schoolYear: registry.schoolYear, expectedVersion: versionRef.current }),
    });
    if (typeof result?.version === "number") versionRef.current = result.version;
    discardOne(teacherId);
  }

  async function saveOne(teacherId: string) {
    if (!(drafts[teacherId] ?? "").trim()) {
      toast.error("Informe o nome de exibição antes de salvar.");
      return;
    }
    setSavingKey(teacherId);
    try {
      await saveDisplayName(teacherId);
      await load(year);
      toast.success("Nome de exibição atualizado nos conselhos abertos.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível salvar o nome de exibição.");
    } finally {
      setSavingKey(null);
    }
  }

  async function saveAll() {
    if (changedTeachers.some((teacher) => !(drafts[teacher.id] ?? "").trim())) {
      toast.error("Informe o nome de exibição antes de salvar.");
      return;
    }
    setSavingAll(true);
    let saved = 0;
    try {
      for (const teacher of changedTeachers) {
        await saveDisplayName(teacher.id);
        saved += 1;
      }
      await load(year);
      toast.success(saved === 1 ? "1 nome de exibição salvo." : `${saved} nomes de exibição salvos.`);
    } catch (err) {
      await load(year);
      toast.error(err instanceof Error ? `${err.message} ${saved} ${saved === 1 ? "nome foi salvo" : "nomes foram salvos"} antes da falha.` : "Não foi possível salvar os nomes de exibição.");
    } finally {
      setSavingAll(false);
    }
  }

  function renderActions(teacherId: string, mobile: boolean) {
    return (
      <div className="flex gap-2">
        <Button size="sm" variant="outline" className={`${mobile ? "h-11" : "h-9"} ${controlClass}`} disabled={busy} onClick={() => void saveOne(teacherId)}>
          {savingKey === teacherId ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Salvar
        </Button>
        <Button size="sm" variant="ghost" className={mobile ? "h-11" : "h-9"} disabled={busy} onClick={() => discardOne(teacherId)}>Descartar</Button>
      </div>
    );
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
            icon={Tag}
            title="Nomes de exibição"
            description="O nome de exibição é o nome curto que aparece na lotação e nos conselhos abertos, como “José Wilson”."
            className="mb-0"
          />
          <div className="flex items-center gap-2">
            <Label htmlFor="display-names-year" className="text-sm">Ano letivo</Label>
            <Select value={String(year)} onValueChange={chooseYear}>
              <SelectTrigger id="display-names-year" className={`h-11 w-28 bg-white sm:h-9 ${controlClass}`}><SelectValue /></SelectTrigger>
              <SelectContent>
                {(registry?.availableYears ?? [year]).map((item) => <SelectItem key={item} value={String(item)}>{item}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>

        {error && <p className="mt-6 flex items-center gap-2 text-sm text-destructive"><AlertCircle className="h-4 w-4" />{error}</p>}

        {loading && !registry ? (
          <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando nomes de exibição...</p>
        ) : registry && (
          <section className="mt-6 min-w-0 rounded-2xl border bg-white p-4 sm:p-5 dark:bg-card">
            <h2 className="font-semibold">Nomes de exibição dos professores ({registry.teachers.length})</h2>
            <p className="mt-2 max-w-[75ch] text-sm text-muted-foreground">
              Altere esse nome aqui para mudar como o professor aparece em todas as turmas em que leciona. Para trocar quem leciona uma disciplina, altere o professor na aba Lotação.
            </p>

            <div className="mt-4 space-y-3 md:hidden">
              {listedTeachers.map((teacher) => {
                const value = drafts[teacher.id] ?? teacher.displayName;
                const changed = value.trim() !== teacher.displayName;
                return (
                  <div key={teacher.id} className={`rounded-xl border p-3 ${changed ? "border-amber-500/70" : ""}`}>
                    <p className="font-medium">{teacher.fullName}</p>
                    {teacher.assignmentCount === 0 ? (
                      <Badge variant="outline" className="mt-1">Sem lotação em {registry.schoolYear}</Badge>
                    ) : (
                      <p className="text-sm text-muted-foreground">{teacher.assignmentCount} {teacher.assignmentCount === 1 ? "lotação" : "lotações"} em {registry.schoolYear}</p>
                    )}
                    <label className="mt-3 block text-sm text-muted-foreground" htmlFor={`mobile-display-${teacher.id}`}>Nome de exibição</label>
                    <Input
                      id={`mobile-display-${teacher.id}`}
                      aria-label={`Nome de exibição de ${teacher.fullName}`}
                      className={`mt-1 h-11 ${controlClass}`}
                      value={value}
                      onChange={(event) => setDrafts((current) => ({ ...current, [teacher.id]: event.target.value }))}
                    />
                    {changed && <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">Alteração não salva</p>}
                    {changed && <div className="mt-3">{renderActions(teacher.id, true)}</div>}
                  </div>
                );
              })}
              {registry.teachers.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">Nenhum professor cadastrado.</p>}
            </div>

            <div className="mt-4 hidden max-w-full overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead className="text-left text-muted-foreground">
                  <tr className="border-b">
                    <th scope="col" className="py-2 pr-3">Nome completo</th>
                    <th scope="col" className="py-2 pr-3">Nome de exibição</th>
                    <th scope="col" className="py-2 pr-3">Lotações em {registry.schoolYear}</th>
                    <th scope="col" className="py-2">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {listedTeachers.map((teacher) => {
                    const value = drafts[teacher.id] ?? teacher.displayName;
                    const changed = value.trim() !== teacher.displayName;
                    return (
                      <tr key={teacher.id} className={`border-b align-top last:border-0 ${changed ? "bg-amber-50/50 dark:bg-amber-950/10" : ""}`}>
                        <td className="py-2 pr-3">
                          {teacher.fullName}
                          {teacher.assignmentCount === 0 && <Badge variant="outline" className="ml-2">Sem lotação em {registry.schoolYear}</Badge>}
                        </td>
                        <td className="py-2 pr-3">
                          <Input className={`h-9 min-w-40 ${controlClass}`} aria-label={`Nome de exibição de ${teacher.fullName}`} value={value} onChange={(event) => setDrafts((current) => ({ ...current, [teacher.id]: event.target.value }))} />
                          {changed && <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">Alteração não salva</p>}
                        </td>
                        <td className="py-2 pr-3 tabular-nums">{teacher.assignmentCount}</td>
                        <td className="py-2">{changed && renderActions(teacher.id, false)}</td>
                      </tr>
                    );
                  })}
                  {registry.teachers.length === 0 && <tr><td colSpan={4} className="py-4 text-center text-muted-foreground">Nenhum professor cadastrado.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {pendingCount > 0 && (
          <div className="sticky bottom-4 z-30 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-background p-3 shadow-lg">
            <p className="text-sm font-medium">{pendingCount === 1 ? "1 alteração não salva" : `${pendingCount} alterações não salvas`}</p>
            <div className="flex gap-2">
              <Button variant="ghost" className="h-11 sm:h-9" disabled={busy} onClick={() => setDrafts({})}>Descartar</Button>
              <Button className="h-11 sm:h-9" disabled={busy} onClick={() => void saveAll()}>
                {savingAll ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Salvar alterações
              </Button>
            </div>
          </div>
        )}
      </main>

      <AlertDialog open={pendingYear !== null} onOpenChange={(open) => { if (!open) setPendingYear(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Descartar alterações não salvas?</AlertDialogTitle>
            <AlertDialogDescription>Há alterações que ainda não foram salvas. Ao trocar o ano letivo, elas serão descartadas.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Continuar editando</AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              if (pendingYear !== null) {
                setDrafts({});
                setYear(pendingYear);
              }
              setPendingYear(null);
            }}>Trocar de ano</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={leaveHref !== null} onOpenChange={(open) => { if (!open) setLeaveHref(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sair sem salvar?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingCount === 1 ? "Há 1 alteração não salva." : `Há ${pendingCount} alterações não salvas.`} Se sair agora, essas alterações serão perdidas.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Continuar editando</AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              const href = leaveHref;
              setDrafts({});
              setLeaveHref(null);
              if (href) window.location.assign(href);
            }}>Sair sem salvar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
