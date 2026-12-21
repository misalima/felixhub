"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ChevronDown,
  Ellipsis,
  Loader2,
  Save,
  Search,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import { titleCaseName } from "@/lib/teachers/names";

const SUBJECT_ACRONYMS = new Set(["PIT", "TAC", "LGG", "CHS", "MAT", "CNT", "EJA"]);
const SUBJECT_LOWERCASE_WORDS = new Set(["a", "as", "com", "da", "das", "de", "do", "dos", "e", "em", "na", "nas", "no", "nos", "o", "os", "para"]);

/** Mostra nomes e disciplinas gravados em maiúsculas com iniciais maiúsculas, preservando siglas. */
function readableText(value: string) {
  const text = value.trim();
  if (!text || text !== text.toLocaleUpperCase("pt-BR")) return text;
  return text
    .toLocaleLowerCase("pt-BR")
    .split(/(\s+)/)
    .map((word, index) => {
      if (!word.trim()) return word;
      const bare = word.replace(/[()]/g, "").toLocaleUpperCase("pt-BR");
      if (SUBJECT_ACRONYMS.has(bare)) return word.toLocaleUpperCase("pt-BR");
      if (index > 0 && SUBJECT_LOWERCASE_WORDS.has(word)) return word;
      return word.charAt(0).toLocaleUpperCase("pt-BR") + word.slice(1);
    })
    .join("");
}

function readableName(value: string) {
  const text = value.trim();
  if (!text || text !== text.toLocaleUpperCase("pt-BR")) return text;
  return titleCaseName(text);
}

type RegistryAssignment = {
  key: string;
  classCode: string;
  className: string;
  subject: string;
  subjectNormalizedName: string;
  teacherId: string | null;
  teacherName: string | null;
  source: string | null;
  inCouncils: boolean;
  manualCouncilTeachers?: Array<{ councilLabel: string; teacherName: string }>;
};

type Registry = {
  schoolYear: number;
  version: number;
  availableYears: number[];
  teachers: Array<{ id: string; fullName: string; displayName: string; assignmentCount: number }>;
  assignments: RegistryAssignment[];
  imports: Array<{ id: string; source: string; file_format: string; original_file_name: string; status: string; created_at: string; confirmed_at: string | null }>;
  councilTeacherDifferences: number;
};

const sourceLabels: Record<string, string> = {
  sigeduc: "SIGEduc",
  template: "Planilha modelo",
  manual: "Correção manual",
};

const sourceHints: Record<string, string> = {
  sigeduc: "Veio do relatório do SIGEduc",
  template: "Veio da planilha modelo",
  manual: "Correção feita nesta página e preservada nas próximas importações",
};

const controlClass = "border-slate-400 dark:border-slate-500";
const NO_TEACHER = "__sem_professor__";

function ExpandablePanel({
  open,
  id,
  className,
  children,
}: {
  open: boolean;
  id: string;
  className?: string;
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          key="panel"
          id={id}
          initial={{ height: 0 }}
          animate={{ height: "auto" }}
          exit={{ height: 0 }}
          transition={reduceMotion ? { duration: 0 } : { duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="overflow-hidden"
        >
          <div className={className}>{children}</div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function normalizeSearch(value: string) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR").trim();
}

function normalizeName(value: string) {
  return normalizeSearch(value).replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
}

export function TeacherRegistryWorkspace() {
  const searchParams = useSearchParams();
  const [year, setYear] = useState(() => {
    const requested = Number(searchParams.get("year"));
    return Number.isInteger(requested) && requested >= 2020 && requested <= 2100 ? requested : new Date().getFullYear();
  });
  const [registry, setRegistry] = useState<Registry | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pendingYear, setPendingYear] = useState<number | null>(null);
  const dirtyRef = useRef(false);

  const load = useCallback(async (selectedYear: number) => {
    setLoading(true);
    setError("");
    try {
      setRegistry(await councilFetch<Registry>(`/api/teachers?year=${selectedYear}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível carregar o cadastro.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(year);
  }, [load, year]);

  function chooseYear(value: string) {
    const next = Number(value);
    if (dirtyRef.current) {
      setPendingYear(next);
      return;
    }
    setYear(next);
  }

  return (
    <div className="hub-app-background flex min-h-screen flex-col">
      <HubHeader module={{ label: "Professores", href: "/hub/professores" }} />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <PageHeader
            icon={Users}
            title="Professores"
            description="Cadastro de professores e lotação por ano letivo, aplicada às disciplinas dos conselhos abertos."
            className="mb-0"
          />
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Label htmlFor="teacher-year" className="text-sm">Ano letivo</Label>
              <Select value={String(year)} onValueChange={chooseYear}>
                <SelectTrigger id="teacher-year" className={`h-11 w-28 bg-white sm:h-9 ${controlClass}`}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(registry?.availableYears ?? [year]).map((item) => <SelectItem key={item} value={String(item)}>{item}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <Button asChild className="h-11 sm:h-9">
              <Link href={`/hub/professores/importar?year=${year}`}><Upload className="h-4 w-4" />Importar lotação</Link>
            </Button>
          </div>
        </div>

        {error && <p className="mt-6 flex items-center gap-2 text-sm text-destructive"><AlertCircle className="h-4 w-4" />{error}</p>}

        {loading && !registry ? (
          <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando cadastro...</p>
        ) : registry && (
          <RegistryPanel
            key={registry.schoolYear}
            registry={registry}
            reload={() => load(year)}
            year={year}
            searchParams={searchParams}
            onDirtyChange={(dirty) => { dirtyRef.current = dirty; }}
          />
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
                dirtyRef.current = false;
                setYear(pendingYear);
              }
              setPendingYear(null);
            }}>Trocar de ano</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function RegistryPanel({
  registry,
  reload,
  year,
  onDirtyChange,
  searchParams,
}: {
  registry: Registry;
  reload: () => Promise<void>;
  year: number;
  onDirtyChange: (dirty: boolean) => void;
  searchParams: ReturnType<typeof useSearchParams>;
}) {
  const [classFilter, setClassFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [openClasses, setOpenClasses] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [teacherSearch, setTeacherSearch] = useState("");
  const [openTeachers, setOpenTeachers] = useState<Record<string, boolean>>({});
  const [tab, setTab] = useState(() => searchParams.get("tab") === "lotacao" ? "assignments" : "teachers");
  const [overwriteRows, setOverwriteRows] = useState<Record<string, boolean>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);
  const [removal, setRemoval] = useState<RegistryAssignment | null>(null);
  const [leaveHref, setLeaveHref] = useState<string | null>(null);
  const versionRef = useRef(registry.version);
  useEffect(() => {
    versionRef.current = registry.version;
  }, [registry]);

  const classes = useMemo(() => [...new Map(registry.assignments.map((item) => [item.classCode, item.className])).entries()].sort((a, b) => a[1].localeCompare(b[1], "pt-BR", { numeric: true })), [registry.assignments]);
  const teacherOptions = [...registry.teachers]
    .sort((a, b) => a.displayName.localeCompare(b.displayName, "pt-BR"))
    .map((teacher) => ({
      value: teacher.displayName,
      label: readableName(teacher.displayName),
    }));
  const query = normalizeSearch(search);

  const assignmentChanged = useCallback((row: RegistryAssignment) => {
    return (drafts[row.key] ?? row.teacherName ?? "").trim() !== (row.teacherName ?? "");
  }, [drafts]);

  const changedAssignments = registry.assignments.filter(assignmentChanged);
  const pendingCount = changedAssignments.length;
  const missingCount = registry.assignments.filter((row) => !row.teacherName?.trim()).length;
  const busy = savingAll || savingKey !== null;

  useEffect(() => {
    onDirtyChange(pendingCount > 0);
  }, [pendingCount, onDirtyChange]);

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

  const visible = registry.assignments.filter((row) => {
    if (classFilter !== "all" && row.classCode !== classFilter) return false;
    if (onlyMissing && row.teacherName?.trim()) return false;
    if (!query) return true;
    const haystack = normalizeSearch([row.className, row.classCode, row.subject, row.teacherName ?? "", drafts[row.key] ?? ""].join(" "));
    return haystack.includes(query);
  });

  const groups = useMemo(() => {
    const map = new Map<string, { classCode: string; className: string; rows: RegistryAssignment[] }>();
    for (const row of visible) {
      const group = map.get(row.classCode) ?? { classCode: row.classCode, className: row.className, rows: [] };
      group.rows.push(row);
      map.set(row.classCode, group);
    }
    return [...map.values()].sort((a, b) => a.className.localeCompare(b.className, "pt-BR", { numeric: true }));
  }, [visible]);

  const filtering = Boolean(query) || onlyMissing || classFilter !== "all";

  function isGroupOpen(classCode: string) {
    if (classCode in openClasses) return openClasses[classCode];
    return filtering;
  }

  function conflictsFor(row: RegistryAssignment) {
    const next = (drafts[row.key] ?? row.teacherName ?? "").trim();
    return (row.manualCouncilTeachers ?? []).filter((item) => normalizeName(item.teacherName) !== normalizeName(next));
  }

  async function requestAssignment(row: RegistryAssignment, options: { remove?: boolean; teacherName?: string; overwriteManual?: boolean; version: number }) {
    const result = await councilFetch<{ version?: number }>("/api/teachers/assignments", {
      method: "PUT",
      body: JSON.stringify({
        schoolYear: registry.schoolYear,
        classCode: row.classCode,
        subjectNormalizedName: row.subjectNormalizedName,
        subjectDisplayName: row.subject,
        teacherName: options.remove ? "" : (options.teacherName ?? drafts[row.key] ?? row.teacherName ?? ""),
        remove: options.remove === true,
        expectedVersion: options.version,
        overwriteManual: options.overwriteManual === true,
      }),
    });
    if (typeof result?.version === "number") versionRef.current = result.version;
    return result;
  }

  function clearAssignmentDraft(key: string) {
    setDrafts((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
    setOverwriteRows((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  async function saveAssignment(row: RegistryAssignment, remove = false) {
    const value = remove ? "" : (drafts[row.key] ?? row.teacherName ?? "");
    if (!remove && !value.trim()) {
      setRemoval(row);
      return;
    }
    const previousName = row.teacherName;
    setSavingKey(row.key);
    try {
      await requestAssignment(row, {
        remove,
        overwriteManual: Boolean(overwriteRows[row.key]),
        version: versionRef.current,
      });
      clearAssignmentDraft(row.key);
      await reload();
      if (remove && previousName) {
        toast.success(`Lotação de ${row.subject} em ${row.className} removida.`, {
          action: {
            label: "Desfazer",
            onClick: () => { void undoRemoval(row, previousName); },
          },
        });
      } else {
        toast.success("Lotação atualizada. Os conselhos abertos desta disciplina recebem o professor da lotação, exceto nomes preenchidos manualmente que você não escolheu substituir.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível salvar a lotação.");
    } finally {
      setSavingKey(null);
    }
  }

  async function undoRemoval(row: RegistryAssignment, previousName: string) {
    try {
      const latest = await councilFetch<Registry>(`/api/teachers?year=${registry.schoolYear}`);
      versionRef.current = latest.version;
      await requestAssignment(row, { teacherName: previousName, version: versionRef.current });
      await reload();
      toast.success(`Professor ${previousName} restaurado em ${row.subject}, ${row.className}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível desfazer a remoção.");
    }
  }

  async function saveAll() {
    const empty = changedAssignments.filter((row) => !(drafts[row.key] ?? row.teacherName ?? "").trim());
    if (empty.length === 1) {
      setRemoval(empty[0]);
      return;
    }
    if (empty.length > 1) {
      toast.error("Há campos de professor vazios. Use “Remover” na disciplina para tirar o professor, ou preencha o nome.");
      return;
    }
    setSavingAll(true);
    let saved = 0;
    try {
      for (const row of changedAssignments) {
        await requestAssignment(row, {
          overwriteManual: Boolean(overwriteRows[row.key]),
          version: versionRef.current,
        });
        clearAssignmentDraft(row.key);
        saved += 1;
      }
      await reload();
      toast.success(saved === 1 ? "1 alteração salva." : `${saved} alterações salvas.`);
    } catch (err) {
      await reload();
      toast.error(err instanceof Error ? `${err.message} ${saved} ${saved === 1 ? "alteração foi salva" : "alterações foram salvas"} antes da falha.` : "Não foi possível salvar as alterações.");
    } finally {
      setSavingAll(false);
    }
  }

  function discardChanges() {
    setDrafts({});
    setOverwriteRows({});
  }

  function renderActions(row: RegistryAssignment, mobile: boolean) {
    const changed = assignmentChanged(row);
    return (
      <div className="flex flex-wrap items-center gap-2">
        {changed && (
          <>
            <Button
              size="sm"
              variant="outline"
              className={`${mobile ? "h-11" : "h-9"} ${controlClass}`}
              disabled={busy}
              onClick={() => void saveAssignment(row)}
            >
              {savingKey === row.key ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Salvar
            </Button>
            <Button size="sm" variant="ghost" className={mobile ? "h-11" : "h-9"} disabled={busy} onClick={() => clearAssignmentDraft(row.key)}>
              Descartar
            </Button>
          </>
        )}
        {row.teacherId && (
          <Button
            size="sm"
            variant="ghost"
            className={mobile ? "h-11" : "h-9"}
            disabled={busy}
            aria-label={`Remover lotação de ${row.subject} em ${row.className}`}
            onClick={() => setRemoval(row)}
          >
            <Trash2 className="h-4 w-4" />Remover
          </Button>
        )}
      </div>
    );
  }

  function renderConflict(row: RegistryAssignment) {
    if (!assignmentChanged(row)) return null;
    const conflicts = conflictsFor(row);
    if (conflicts.length === 0) return null;
    const next = (drafts[row.key] ?? "").trim() || "sem professor";
    return (
      <div className="mt-2 space-y-1 rounded-lg bg-amber-50 p-2 text-xs text-amber-950 dark:bg-amber-950/30 dark:text-amber-100">
        {conflicts.map((conflict) => (
          <p key={`${conflict.councilLabel}-${conflict.teacherName}`}>
            No conselho {conflict.councilLabel}, esta disciplina tem o nome manual “{conflict.teacherName}”.
          </p>
        ))}
        <label className="flex min-h-11 items-center gap-2 sm:min-h-0">
          <Checkbox
            className="size-5"
            checked={Boolean(overwriteRows[row.key])}
            onCheckedChange={(checked) => setOverwriteRows((current) => ({ ...current, [row.key]: checked === true }))}
            aria-label={`Substituir nome manual de ${row.subject} em ${row.className}`}
          />
          Substituir esse nome manual por “{next}”
        </label>
        {!overwriteRows[row.key] && <p>Se ficar desmarcado, o nome manual do conselho é preservado.</p>}
      </div>
    );
  }

  function renderInput(row: RegistryAssignment) {
    const value = (drafts[row.key] ?? row.teacherName ?? "").trim();
    const known = teacherOptions.some((option) => option.value === value);
    const options = value && !known ? [...teacherOptions, { value, label: readableName(value) }] : teacherOptions;
    return (
      <Select
        value={value || NO_TEACHER}
        disabled={busy}
        onValueChange={(next) => setDrafts((current) => ({ ...current, [row.key]: next === NO_TEACHER ? "" : next }))}
      >
        <SelectTrigger
          className={`h-11 w-full min-w-0 md:h-9 md:min-w-48 ${controlClass}`}
          aria-label={`Professor de ${readableText(row.subject)} em ${row.className}`}
        >
          <SelectValue placeholder="Sem professor" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NO_TEACHER}>Sem professor</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }

  const visibleImports = registry.imports.filter((item) => item.status !== "discarded");
  const discardedImports = registry.imports.length - visibleImports.length;

  return (
    <section className="mt-6 min-w-0">
      <Tabs value={tab} onValueChange={setTab} className="min-w-0">
        <div className="flex items-center justify-between gap-3">
          <TabsList className="h-auto max-w-full flex-wrap justify-start group-data-[orientation=horizontal]/tabs:h-auto">
            <TabsTrigger value="teachers" className="min-h-11 px-3 sm:min-h-8">Professores ({registry.teachers.filter((teacher) => teacher.assignmentCount > 0).length})</TabsTrigger>
            <TabsTrigger value="assignments" className="min-h-11 px-3 sm:min-h-8">
              Lotação
              {changedAssignments.length > 0 && <span className="ml-1 rounded-full bg-amber-100 px-1.5 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">{changedAssignments.length} não salva{changedAssignments.length === 1 ? "" : "s"}</span>}
            </TabsTrigger>
          </TabsList>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="size-11 shrink-0 text-muted-foreground" aria-label="Mais opções de professores">
                <Ellipsis className="h-5 w-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem asChild>
                <Link href={`/hub/professores/nomes-de-exibicao?year=${year}`}>Nomes de exibição</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`/hub/professores/conselhos-concluidos?year=${year}`}>Conselhos concluídos</Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <TabsContent value="teachers" className="min-w-0">
          <TeacherSummary
            registry={registry}
            search={teacherSearch}
            onSearch={setTeacherSearch}
            openTeachers={openTeachers}
            onOpenChange={setOpenTeachers}
            onOpenAssignments={(teacherName) => {
              setSearch(teacherName);
              setClassFilter("all");
              setOnlyMissing(false);
              setTab("assignments");
            }}
          />
        </TabsContent>

        <TabsContent value="assignments" className="min-w-0">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Lotação de {registry.schoolYear}</h2>
          <p className="text-sm text-muted-foreground">
            {classes.length} {classes.length === 1 ? "turma" : "turmas"} · {registry.assignments.length} {registry.assignments.length === 1 ? "disciplina" : "disciplinas"}
            {missingCount > 0 && <span className="whitespace-nowrap"> · {missingCount} sem professor</span>}
            {missingCount === 0 && <span className="whitespace-nowrap"> · todas com professor</span>}
          </p>
        </div>

        <div className="mt-3 min-w-0 rounded-2xl border bg-white p-4 sm:p-5 dark:bg-card">
          <p className="max-w-[75ch] text-sm text-muted-foreground">
            Abra uma turma para ver ou corrigir o professor de cada disciplina. As correções manuais são preservadas nas próximas importações.
          </p>

          <div className="mt-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_220px_auto] md:items-end">
            <div>
              <Label htmlFor="teacher-assignment-search" className="mb-1 block text-sm">Buscar</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="teacher-assignment-search"
                  className={`h-11 pl-9 md:h-9 ${controlClass}`}
                  value={search}
                  placeholder="Professor, disciplina ou turma"
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
            </div>
            <div>
              <Label htmlFor="teacher-class-filter" className="mb-1 block text-sm">Filtrar por turma</Label>
              <Select value={classFilter} onValueChange={setClassFilter}>
                <SelectTrigger id="teacher-class-filter" aria-label="Filtrar por turma" className={`h-11 w-full md:h-9 ${controlClass}`}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todas as turmas</SelectItem>
                  {classes.map(([code, name]) => <SelectItem key={code} value={code}>{name} · {code}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <Checkbox className="size-5" aria-label="Somente disciplinas sem professor" checked={onlyMissing} onCheckedChange={(checked) => setOnlyMissing(checked === true)} />
              Somente disciplinas sem professor
            </label>
          </div>

          <p className="mt-3 text-xs text-muted-foreground">
            A coluna Origem indica de onde veio o professor.
          </p>

          {registry.assignments.length === 0 ? (
            <p className="mt-6 text-sm text-muted-foreground">Ainda não há turmas nem lotação para {registry.schoolYear}. Use “Importar lotação” para enviar o relatório do SIGEduc ou a planilha modelo.</p>
          ) : groups.length === 0 ? (
            <p className="mt-6 text-sm text-muted-foreground">Nenhuma disciplina corresponde à busca ou aos filtros.</p>
          ) : (
            <div className="mt-4">
              {groups.length > 1 && (
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" size="sm" className="h-11 sm:h-9" onClick={() => setOpenClasses(Object.fromEntries(groups.map((group) => [group.classCode, true])))}>Abrir todas</Button>
                  <Button variant="ghost" size="sm" className="h-11 sm:h-9" onClick={() => setOpenClasses(Object.fromEntries(groups.map((group) => [group.classCode, false])))}>Recolher todas</Button>
                </div>
              )}
              <div className={groups.length > 1 ? "mt-2 divide-y overflow-hidden rounded-xl border" : "divide-y overflow-hidden rounded-xl border"}>
              {groups.map((group) => {
                const open = isGroupOpen(group.classCode);
                const groupMissing = registry.assignments.filter((row) => row.classCode === group.classCode && !row.teacherName?.trim()).length;
                const groupPending = group.rows.filter(assignmentChanged).length;
                return (
                  <div key={group.classCode} className="min-w-0">
                    <button
                      type="button"
                      className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2 text-left hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      aria-expanded={open}
                      aria-controls={`class-group-${group.classCode}`}
                      onClick={() => setOpenClasses((current) => ({ ...current, [group.classCode]: !open }))}
                    >
                      <span className="min-w-0">
                        <span className="font-semibold">{group.className}</span>
                        <span className="ml-2 text-xs text-muted-foreground">{group.classCode}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
                        <span>{group.rows.length} {group.rows.length === 1 ? "disciplina" : "disciplinas"}</span>
                        {groupMissing > 0 && <Badge variant="outline">{groupMissing} sem professor</Badge>}
                        {groupPending > 0 && <Badge variant="secondary">{groupPending} não salva{groupPending === 1 ? "" : "s"}</Badge>}
                        <ChevronDown className={`h-4 w-4 transition-transform duration-300 ease-out motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
                      </span>
                    </button>

                    <ExpandablePanel open={open} id={`class-group-${group.classCode}`} className="border-t px-3 pb-3 sm:px-4">
                        <div className="mt-2 divide-y md:hidden">
                          {group.rows.map((row) => {
                            const changed = assignmentChanged(row);
                            return (
                              <div key={row.key} className={`py-3 ${changed ? "bg-amber-50/40 dark:bg-amber-950/10" : ""}`}>
                                <div className="flex items-start justify-between gap-2">
                                  <p className="font-medium">{readableText(row.subject)}</p>
                                  <div className="flex flex-col items-end gap-1">
                                    <span className="text-xs text-muted-foreground" title={row.source ? sourceHints[row.source] : undefined}>{row.source ? sourceLabels[row.source] ?? row.source : "—"}</span>
                                    {!row.inCouncils && <Badge variant="outline">Fora dos conselhos</Badge>}
                                  </div>
                                </div>
                                <div className="mt-3">{renderInput(row)}</div>
                                {changed && <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">Alteração não salva</p>}
                                {renderConflict(row)}
                                <div className="mt-3">{renderActions(row, true)}</div>
                              </div>
                            );
                          })}
                        </div>

                        <div className="mt-2 hidden max-w-full overflow-x-auto md:block">
                          <table className="w-full table-fixed text-sm">
                            <colgroup>
                              <col className="w-[36%]" />
                              <col className="w-[30%]" />
                              <col className="w-[16%]" />
                              <col className="w-[18%]" />
                            </colgroup>
                            <thead className="text-left text-muted-foreground">
                              <tr className="border-b">
                                <th scope="col" className="py-2 pr-3">Disciplina</th>
                                <th scope="col" className="py-2 pr-3">Professor</th>
                                <th scope="col" className="py-2 pr-3">Origem</th>
                                <th scope="col" className="py-2">Ações</th>
                              </tr>
                            </thead>
                            <tbody>
                              {group.rows.map((row) => {
                                const changed = assignmentChanged(row);
                                return (
                                  <tr key={row.key} className={`border-b align-top last:border-0 ${changed ? "bg-amber-50/50 dark:bg-amber-950/10" : ""}`}>
                                    <td className="py-2 pr-3">
                                      {readableText(row.subject)}
                                      {!row.inCouncils && <Badge variant="outline" className="ml-2">Fora dos conselhos</Badge>}
                                    </td>
                                    <td className="py-2 pr-3">
                                      {renderInput(row)}
                                      {changed && <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">Alteração não salva</p>}
                                      {renderConflict(row)}
                                    </td>
                                    <td className="py-2 pr-3" title={row.source ? sourceHints[row.source] : undefined}>{row.source ? sourceLabels[row.source] ?? row.source : "—"}</td>
                                    <td className="py-2">{renderActions(row, false)}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                    </ExpandablePanel>
                  </div>
                );
              })}
              </div>
            </div>
          )}
        </div>

        <details className="group mt-4 min-w-0 rounded-2xl border bg-white p-4 sm:p-5 dark:bg-card">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 font-semibold [&::-webkit-details-marker]:hidden">
            <span>Importações recentes</span>
            <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-3 divide-y">
            {visibleImports.map((item) => (
              <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <span>{item.original_file_name} · {sourceLabels[item.source] ?? item.source}</span>
                <span className="text-muted-foreground">{new Date(item.created_at).toLocaleString("pt-BR")} · {item.status === "confirmed" ? "Confirmada" : "Prévia"}</span>
              </div>
            ))}
            {visibleImports.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma importação registrada para {registry.schoolYear}.</p>}
            {discardedImports > 0 && (
              <p className="pt-3 text-xs text-muted-foreground">{discardedImports === 1 ? "1 prévia descartada não aparece nesta lista." : `${discardedImports} prévias descartadas não aparecem nesta lista.`}</p>
            )}
          </div>
        </details>
        </TabsContent>

      </Tabs>

      {pendingCount > 0 && (
        <div className="sticky bottom-4 z-30 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-background p-3 shadow-lg">
          <p className="text-sm font-medium">{pendingCount === 1 ? "1 alteração não salva" : `${pendingCount} alterações não salvas`}</p>
          <div className="flex gap-2">
            <Button variant="ghost" className="h-11 sm:h-9" disabled={busy} onClick={discardChanges}>Descartar</Button>
            <Button className="h-11 sm:h-9" disabled={busy} onClick={() => void saveAll()}>
              {savingAll ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Salvar alterações
            </Button>
          </div>
        </div>
      )}

      <AlertDialog open={removal !== null} onOpenChange={(open) => { if (!open) setRemoval(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover o professor desta disciplina?</AlertDialogTitle>
            <AlertDialogDescription>
              {removal && (
                <>
                  {readableText(removal.subject)}, turma {removal.className}
                  {removal.teacherName ? `, professor ${removal.teacherName}` : ""}.
                  {" "}A disciplina ficará sem professor na lotação de {registry.schoolYear}. Nos conselhos abertos, nomes preenchidos manualmente são preservados. Depois da remoção, o aviso permite desfazer.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => {
                if (removal) void saveAssignment(removal, true);
                setRemoval(null);
              }}
            >
              Remover professor
            </AlertDialogAction>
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
              onDirtyChange(false);
              setLeaveHref(null);
              if (href) window.location.assign(href);
            }}>Sair sem salvar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function compareClassNames(a: string, b: string) {
  return a.localeCompare(b, "pt-BR", { numeric: true });
}

function TeacherSummary({
  registry,
  search,
  onSearch,
  openTeachers,
  onOpenChange,
  onOpenAssignments,
}: {
  registry: Registry;
  search: string;
  onSearch: (value: string) => void;
  openTeachers: Record<string, boolean>;
  onOpenChange: (value: Record<string, boolean>) => void;
  onOpenAssignments: (teacherName: string) => void;
}) {
  const query = normalizeSearch(search);
  const summaries = registry.teachers
    .map((teacher) => {
      const assignments = registry.assignments.filter((row) => row.teacherId === teacher.id);
      const classes = new Map<string, { classCode: string; className: string; subjects: string[] }>();
      const subjects = new Map<string, Set<string>>();
      for (const row of assignments) {
        const group = classes.get(row.classCode) ?? { classCode: row.classCode, className: row.className, subjects: [] };
        if (!group.subjects.includes(row.subject)) group.subjects.push(row.subject);
        classes.set(row.classCode, group);
        const subjectClasses = subjects.get(row.subject) ?? new Set<string>();
        subjectClasses.add(row.className);
        subjects.set(row.subject, subjectClasses);
      }
      return {
        teacher,
        assignments,
        classes: [...classes.values()].sort((a, b) => compareClassNames(a.className, b.className)),
        subjects: [...subjects.entries()]
          .map(([subject, classNames]) => ({ subject, classNames: [...classNames].sort(compareClassNames) }))
          .sort((a, b) => a.subject.localeCompare(b.subject, "pt-BR")),
      };
    })
    .sort((a, b) => a.teacher.displayName.localeCompare(b.teacher.displayName, "pt-BR"));

  const unassigned = summaries.filter((item) => item.assignments.length === 0);
  const matchesSearch = (item: (typeof summaries)[number]) => {
    if (!query) return true;
    const haystack = normalizeSearch([
      item.teacher.displayName,
      item.teacher.fullName,
      ...item.classes.flatMap((group) => [group.className, group.classCode, ...group.subjects]),
    ].join(" "));
    return haystack.includes(query);
  };
  const visible = summaries.filter((item) => item.assignments.length > 0 && matchesSearch(item));
  const visibleUnassigned = unassigned.filter(matchesSearch);
  const assignedTeachers = summaries.length - unassigned.length;

  return (
    <div className="mt-3 min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">Professores de {registry.schoolYear}</h2>
        <p className="text-sm text-muted-foreground">
          {assignedTeachers} {assignedTeachers === 1 ? "professor com lotação" : "professores com lotação"}
          {unassigned.length > 0 && ` · ${unassigned.length} sem lotação`}
        </p>
      </div>

      <div className="mt-3 min-w-0 rounded-2xl border bg-white p-4 sm:p-5 dark:bg-card">
        <p className="max-w-[75ch] text-sm text-muted-foreground">
          Abra um professor para ver as disciplinas de cada turma.
        </p>
        <div className="mt-4 max-w-xl">
          <Label htmlFor="teacher-list-search" className="mb-1 block text-sm">Buscar</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="teacher-list-search"
              className={`h-11 pl-9 md:h-9 ${controlClass}`}
              value={search}
              placeholder="Professor, turma ou disciplina"
              onChange={(event) => onSearch(event.target.value)}
            />
          </div>
        </div>

        {registry.teachers.length === 0 ? (
          <p className="mt-6 text-sm text-muted-foreground">Ainda não há professores cadastrados para {registry.schoolYear}. Use “Importar lotação” para enviar o relatório do SIGEduc ou a planilha modelo.</p>
        ) : visible.length === 0 ? (
          <p className="mt-6 text-sm text-muted-foreground">
            {query ? "Nenhum professor com lotação corresponde à busca." : `Nenhum professor tem lotação em ${registry.schoolYear}.`}
          </p>
        ) : (
          <ul className="mt-4 divide-y overflow-hidden rounded-xl border">
            {visible.map(({ teacher, assignments, classes: teacherClasses, subjects }) => {
              const open = Boolean(openTeachers[teacher.id]);
              const counts = `${teacherClasses.length} ${teacherClasses.length === 1 ? "turma" : "turmas"} · ${assignments.length} ${assignments.length === 1 ? "disciplina" : "disciplinas"}`;
              return (
                <li key={teacher.id} className="min-w-0">
                  <button
                    type="button"
                    className="flex min-h-12 w-full items-start justify-between gap-3 px-4 py-2.5 text-left hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    aria-expanded={open}
                    aria-controls={`teacher-summary-${teacher.id}`}
                    onClick={() => onOpenChange({ ...openTeachers, [teacher.id]: !open })}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="font-semibold">{readableName(teacher.displayName)}</span>
                        {assignments.length > 0 && <span className="hidden shrink-0 text-sm text-muted-foreground sm:block">{counts}</span>}
                      </span>
                      {normalizeSearch(teacher.fullName) !== normalizeSearch(teacher.displayName) && (
                        <span className="block text-xs text-muted-foreground">{readableName(teacher.fullName)}</span>
                      )}
                      {assignments.length === 0 ? (
                        <span className="mt-1 block text-sm text-muted-foreground">Sem lotação em {registry.schoolYear}</span>
                      ) : (
                        <>
                          <span className="mt-0.5 block text-sm text-muted-foreground sm:hidden">{counts}</span>
                          <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                            <span className="flex flex-wrap gap-1.5" aria-label={`Turmas de ${teacher.displayName}`}>
                              {teacherClasses.map((group) => (
                                <span key={group.classCode} className="rounded-md border bg-muted/40 px-2 py-0.5 text-xs font-medium" title={group.classCode}>
                                  {group.className}
                                </span>
                              ))}
                            </span>
                            <span className="text-sm">
                              <span className="text-muted-foreground">Disciplinas: </span>
                              {subjects.map((item) => readableText(item.subject)).join(", ")}
                            </span>
                          </span>
                        </>
                      )}
                    </span>
                    <ChevronDown className={`mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-300 ease-out motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
                  </button>

                  <ExpandablePanel open={open} id={`teacher-summary-${teacher.id}`} className="border-t px-4 py-3">
                      {teacherClasses.length === 0 ? (
                        <p className="text-sm text-muted-foreground">Este professor não tem disciplinas na lotação de {registry.schoolYear}.</p>
                      ) : (
                        <ul className="divide-y">
                          {teacherClasses.map((group) => (
                            <li key={group.classCode} className="flex flex-col gap-1 py-2 text-sm sm:flex-row sm:gap-4">
                              <span className="shrink-0 font-medium sm:w-20">{group.className}</span>
                              <span>{group.subjects.map(readableText).join(", ")}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {assignments.length > 0 && (
                        <Button variant="outline" size="sm" className={`mt-3 h-11 sm:h-9 ${controlClass}`} onClick={() => onOpenAssignments(teacher.displayName)}>
                          Ver lotação de {teacher.displayName}
                        </Button>
                      )}
                  </ExpandablePanel>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {unassigned.length > 0 && (
        <details className="group mt-4 min-w-0 rounded-2xl border bg-white p-4 sm:p-5 dark:bg-card" open={query && visibleUnassigned.length > 0 ? true : undefined}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 font-semibold [&::-webkit-details-marker]:hidden">
            <span>Professores sem lotação em {registry.schoolYear} ({unassigned.length})</span>
            <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <p className="mt-2 max-w-[75ch] text-sm text-muted-foreground">
            Estes professores continuam cadastrados, mas não têm disciplinas na lotação de {registry.schoolYear}. Se uma nova lotação incluir algum deles, ele volta para a lista principal.
          </p>
          {visibleUnassigned.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">Nenhum professor sem lotação corresponde à busca.</p>
          ) : (
            <ul className="mt-3 divide-y">
              {visibleUnassigned.map(({ teacher }) => (
                <li key={teacher.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <span>
                    <span className="block font-medium">{readableName(teacher.displayName)}</span>
                    {normalizeSearch(teacher.fullName) !== normalizeSearch(teacher.displayName) && (
                      <span className="block text-xs text-muted-foreground">{readableName(teacher.fullName)}</span>
                    )}
                  </span>
                  <Badge variant="outline">Sem lotação em {registry.schoolYear}</Badge>
                </li>
              ))}
            </ul>
          )}
        </details>
      )}
    </div>
  );
}
