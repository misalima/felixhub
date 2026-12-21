"use client";

import { ChangeEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { HubHeader } from "@/components/hub/HubHeader";
import { PageHeader } from "@/components/hub/PageHeader";
import { councilFetch } from "@/lib/class-council/client";
import { teachersLeftWithoutAssignments, type TeacherImportPreview } from "@/lib/teachers/preview";

type Preview = Omit<TeacherImportPreview, "state"> & {
  importId: string;
  status?: string;
  assignmentState?: TeacherImportPreview["state"];
};

const kindLabels: Record<string, string> = {
  new: "Nova",
  same: "Igual",
  changed: "Mudança",
  manual_conflict: "Conflito com correção manual",
};

const removalLabels: Record<string, string> = {
  missing: "Não aparece no novo relatório",
  not_informed: "Professor não informado",
  excluded: "Componente excluído",
  template_remove: "Marcada como REMOVER",
};

function toggle(list: string[], value: string, checked: boolean) {
  return checked ? [...new Set([...list, value])] : list.filter((item) => item !== value);
}

function initialYear(value: string | null) {
  const year = Number(value);
  return Number.isInteger(year) && year >= 2020 && year <= 2100 ? year : new Date().getFullYear();
}

export function TeacherImportWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [year, setYear] = useState(() => initialYear(searchParams.get("year")));
  const [availableYears, setAvailableYears] = useState<number[]>([year]);
  const [error, setError] = useState("");
  const [source, setSource] = useState<"sigeduc" | "template">("sigeduc");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);

  const [displayNames, setDisplayNames] = useState<Record<string, string>>({});
  const [overwriteCentralManual, setOverwriteCentralManual] = useState<string[]>([]);
  const [overwriteCouncilManual, setOverwriteCouncilManual] = useState<string[]>([]);
  const [removals, setRemovals] = useState<string[]>([]);
  const [duplicateChoices, setDuplicateChoices] = useState<Record<string, string>>({});
  const [includeUnknownClasses, setIncludeUnknownClasses] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    councilFetch<{ availableYears: number[] }>(`/api/teachers?year=${year}`)
      .then((result) => {
        if (active) setAvailableYears(result.availableYears);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [year]);

  function resetChoices(next: Preview) {
    setDisplayNames(Object.fromEntries(next.teachers.filter((teacher) => teacher.isNew).map((teacher) => [teacher.key, teacher.displayName])));
    setOverwriteCentralManual([]);
    setOverwriteCouncilManual([]);
    setRemovals([]);
    setDuplicateChoices({});
    setIncludeUnknownClasses([]);
  }

  async function generatePreview() {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("source", source);
      form.append("year", String(year));
      const result = await councilFetch<Preview>("/api/teachers/imports/preview", { method: "POST", body: form, timeoutMs: 60_000 });
      setPreview(result);
      resetChoices(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível gerar a prévia.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmPreview() {
    if (!preview) return;
    setBusy(true);
    setError("");
    try {
      await councilFetch(`/api/teachers/imports/${preview.importId}/confirm`, {
        method: "POST",
        timeoutMs: 60_000,
        body: JSON.stringify({ displayNames, overwriteCentralManual, overwriteCouncilManual, removals, duplicateChoices, includeUnknownClasses }),
      });
      toast.success("Lotação de professores confirmada.");
      router.push(`/hub/professores?year=${year}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível confirmar a importação.");
      setBusy(false);
    }
  }

  async function discardPreview() {
    if (!preview) return;
    await councilFetch(`/api/teachers/imports/${preview.importId}`, { method: "DELETE" }).catch(() => undefined);
    setPreview(null);
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    setFile(event.target.files?.[0] ?? null);
    setPreview(null);
    setError("");
  }

  const duplicateUnresolved = preview?.duplicates.some((duplicate) => !duplicateChoices[duplicate.key]) ?? false;
  const blocked = Boolean(preview && (preview.blockingErrorCount > 0 || duplicateUnresolved));
  const registryHref = `/hub/professores?year=${year}`;

  return (
    <div className="hub-app-background flex min-h-screen flex-col">
      <HubHeader module={{ label: "Professores", href: "/hub/professores" }} />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        <Button variant="ghost" asChild className="mb-4 -ml-2">
          <Link href={registryHref}><ArrowLeft className="h-4 w-4" />Voltar para professores</Link>
        </Button>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <PageHeader
            icon={Upload}
            title="Importar lotação"
            description="Confira a prévia antes de confirmar a lotação."
            className="mb-0"
          />
          <div className="flex items-center gap-2">
            <Label htmlFor="teacher-import-year" className="text-sm">Ano letivo</Label>
            <Select value={String(year)} onValueChange={(value) => { setYear(Number(value)); setPreview(null); setFile(null); }}>
              <SelectTrigger id="teacher-import-year" className="w-28 bg-white"><SelectValue /></SelectTrigger>
              <SelectContent>
                {availableYears.map((item) => <SelectItem key={item} value={String(item)}>{item}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>

        <section className="mt-6 rounded-2xl border bg-white p-5 dark:bg-card">
          <h2 className="font-semibold">Arquivo da lotação</h2>

          <fieldset className="mt-4">
            <legend className="mb-2 text-sm font-medium">Origem</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {([
                { value: "sigeduc", title: "Relatório do SIGEduc", detail: "PDF ou .xls", icon: FileText },
                { value: "template", title: "Planilha modelo", detail: "Arquivo .xlsx", icon: FileSpreadsheet },
              ] as const).map((option) => {
                const selected = source === option.value;
                const Icon = option.icon;
                return (
                  <label
                    key={option.value}
                    className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${selected ? "border-primary bg-primary/5" : "border-slate-300 hover:bg-muted/50 dark:border-slate-600"}`}
                  >
                    <input
                      type="radio"
                      name="teacher-import-source"
                      value={option.value}
                      checked={selected}
                      className="size-4 accent-primary"
                      onChange={() => { setSource(option.value); setPreview(null); setFile(null); }}
                    />
                    <Icon className={`h-5 w-5 shrink-0 ${selected ? "text-primary" : "text-muted-foreground"}`} />
                    <span className="min-w-0">
                      <span className="block font-medium">{option.title}</span>
                      <span className="block text-xs text-muted-foreground">{option.detail}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {source === "template" && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/40 px-4 py-3">
              <p className="text-sm text-muted-foreground">
                A planilha modelo vem preenchida com as turmas, as disciplinas e os professores já cadastrados em {year}.
              </p>
              <Button variant="outline" asChild className="h-11 sm:h-9">
                <a href={`/api/teachers/template?year=${year}`} download><Download className="h-4 w-4" />Baixar planilha modelo</a>
              </Button>
            </div>
          )}

          <label className="mt-4 flex min-h-20 cursor-pointer items-center justify-center gap-3 rounded-xl border-2 border-dashed px-4 py-4 text-center transition-colors hover:border-primary/50 hover:bg-muted/30 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
            {source === "sigeduc" ? <FileText className="h-6 w-6 shrink-0 text-primary" /> : <FileSpreadsheet className="h-6 w-6 shrink-0 text-primary" />}
            <span className="min-w-0">
              <span className="block truncate font-medium">{file?.name ?? (source === "sigeduc" ? "Selecionar PDF ou .xls do SIGEduc" : "Selecionar planilha modelo .xlsx")}</span>
              <span className="block text-xs text-muted-foreground">Máximo de 25 MiB. O arquivo original não é armazenado.</span>
            </span>
            <input
              key={source}
              type="file"
              className="sr-only"
              accept={source === "sigeduc" ? ".pdf,.xls,application/pdf,application/vnd.ms-excel,text/html" : ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}
              onChange={chooseFile}
            />
          </label>

          <div className="mt-4 flex justify-end">
            <Button className="h-11 sm:h-9" onClick={generatePreview} disabled={!file || busy}>
              {busy && !preview ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}Gerar prévia
            </Button>
          </div>
          {error && <p className="mt-4 flex items-center gap-2 text-sm text-destructive"><AlertCircle className="h-4 w-4" />{error}</p>}
        </section>

        {preview && (
          <PreviewPanel
            preview={preview}
            busy={busy}
            blocked={blocked}
            displayNames={displayNames}
            setDisplayNames={setDisplayNames}
            overwriteCentralManual={overwriteCentralManual}
            setOverwriteCentralManual={setOverwriteCentralManual}
            overwriteCouncilManual={overwriteCouncilManual}
            setOverwriteCouncilManual={setOverwriteCouncilManual}
            removals={removals}
            setRemovals={setRemovals}
            duplicateChoices={duplicateChoices}
            setDuplicateChoices={setDuplicateChoices}
            includeUnknownClasses={includeUnknownClasses}
            setIncludeUnknownClasses={setIncludeUnknownClasses}
            onConfirm={confirmPreview}
            onDiscard={discardPreview}
          />
        )}
      </main>
    </div>
  );
}

function PreviewPanel(props: {
  preview: Preview;
  busy: boolean;
  blocked: boolean;
  displayNames: Record<string, string>;
  setDisplayNames: (value: Record<string, string>) => void;
  overwriteCentralManual: string[];
  setOverwriteCentralManual: (value: string[]) => void;
  overwriteCouncilManual: string[];
  setOverwriteCouncilManual: (value: string[]) => void;
  removals: string[];
  setRemovals: (value: string[]) => void;
  duplicateChoices: Record<string, string>;
  setDuplicateChoices: (value: Record<string, string>) => void;
  includeUnknownClasses: string[];
  setIncludeUnknownClasses: (value: string[]) => void;
  onConfirm: () => void;
  onDiscard: () => void;
}) {
  const { preview } = props;
  const newTeachers = preview.teachers.filter((teacher) => teacher.isNew);
  const counts = {
    new: preview.assignments.filter((item) => item.kind === "new").length,
    same: preview.assignments.filter((item) => item.kind === "same").length,
    changed: preview.assignments.filter((item) => item.kind === "changed").length,
    manual: preview.assignments.filter((item) => item.kind === "manual_conflict").length,
  };
  const councilConflicts = preview.councilEffects.filter((effect) => effect.kind === "manual_conflict" || effect.kind === "clear_manual_conflict");
  const councilAutomatic = preview.councilEffects.filter((effect) => effect.kind !== "manual_conflict" && effect.kind !== "clear_manual_conflict");
  const unassignedTeachers = preview.assignmentState
    ? teachersLeftWithoutAssignments(
        { ...preview, state: { ...preview.assignmentState, subjects: [] } },
        {
          displayNames: props.displayNames,
          overwriteCentralManual: props.overwriteCentralManual,
          removals: props.removals,
          duplicateChoices: props.duplicateChoices,
          includeUnknownClasses: props.includeUnknownClasses,
        },
      )
    : [];
  const unassignedNow = unassignedTeachers.filter((teacher) => !teacher.dependsOnProposedRemovals);
  const unassignedIfRemovals = unassignedTeachers.filter((teacher) => teacher.dependsOnProposedRemovals);

  return (
    <section className="mt-6 space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          ["Linhas lidas", preview.reading.rows],
          ["Turmas lidas", preview.reading.classes],
          ["Novas", counts.new],
          ["Iguais", counts.same],
          ["Mudanças", counts.changed + counts.manual],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border bg-white p-4 dark:bg-card">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="mt-1 text-2xl font-bold">{value}</p>
          </div>
        ))}
      </div>

      {preview.issues.length > 0 && (
        <div className="min-w-0 rounded-2xl border bg-white p-5 dark:bg-card">
          <h3 className="font-semibold">Validação</h3>
          <div className="mt-3 max-h-72 space-y-2 overflow-auto">
            {preview.issues.map((issue, index) => (
              <div key={`${issue.code}-${index}`} className={`flex gap-2 rounded-lg p-3 text-sm ${issue.severity === "error" ? "bg-destructive/10 text-destructive" : "bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"}`}>
                {issue.severity === "error" ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
                <span>{issue.message}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="min-w-0 rounded-2xl border bg-white p-5 dark:bg-card">
        <h3 className="font-semibold">Conferência da leitura</h3>
        <div className="mt-3 grid gap-3 text-sm md:grid-cols-2">
          <div>
            <p className="text-muted-foreground">Arquivo: {preview.fileName} · {preview.fileFormat === "pdf" ? "PDF" : preview.fileFormat === "xls_html" ? ".xls do SIGEduc" : "Planilha modelo"}</p>
            {Object.keys(preview.reading.byStatus).length > 0 && (
              <p className="mt-1">Linhas por situação: {Object.entries(preview.reading.byStatus).map(([status, count]) => `${status}: ${count}`).join(" · ")}</p>
            )}
            <p className="mt-1">Ignoradas: progressão parcial {preview.ignored.partialProgression} · EJA {preview.ignored.eja} · excluídas {preview.ignored.excluded} · sem professor {preview.ignored.notInformed} · em branco {preview.ignored.blank}</p>
          </div>
          <div>
            <p className="text-muted-foreground">Componentes encontrados ({preview.reading.components.length})</p>
            <p className="mt-1">{preview.reading.components.join(", ")}</p>
          </div>
        </div>
      </div>

      {newTeachers.length > 0 && (
        <div className="min-w-0 rounded-2xl border bg-white p-5 dark:bg-card">
          <h3 className="font-semibold">Nome de exibição dos professores novos</h3>
          <p className="mt-1 text-sm text-muted-foreground">Este é o nome que aparece nas disciplinas e nos relatórios do conselho.</p>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {newTeachers.map((teacher) => (
              <div key={teacher.key} className="grid gap-1 rounded-lg border p-3 sm:grid-cols-[1fr_180px] sm:items-center">
                <span className="text-sm">{teacher.fullName}</span>
                <Input
                  aria-label={`Nome de exibição de ${teacher.fullName}`}
                  value={props.displayNames[teacher.key] ?? teacher.displayName}
                  onChange={(event) => props.setDisplayNames({ ...props.displayNames, [teacher.key]: event.target.value })}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {preview.duplicates.length > 0 && (
        <div className="min-w-0 rounded-2xl border bg-white p-5 dark:bg-card">
          <h3 className="font-semibold">Disciplinas com mais de um professor no arquivo</h3>
          <div className="mt-3 space-y-2">
            {preview.duplicates.map((duplicate) => (
              <div key={duplicate.key} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_260px] sm:items-center">
                <span className="text-sm">{duplicate.classCode} · {duplicate.subject}</span>
                <Select value={props.duplicateChoices[duplicate.key] ?? ""} onValueChange={(value) => props.setDuplicateChoices({ ...props.duplicateChoices, [duplicate.key]: value })}>
                  <SelectTrigger><SelectValue placeholder="Escolha o professor" /></SelectTrigger>
                  <SelectContent>{duplicate.options.map((option) => <SelectItem key={option.teacherKey} value={option.teacherKey}>{option.teacherName}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            ))}
          </div>
        </div>
      )}

      {preview.unknownClasses.length > 0 && (
        <div className="min-w-0 rounded-2xl border bg-white p-5 dark:bg-card">
          <h3 className="font-semibold">Turmas regulares desconhecidas</h3>
          <p className="mt-1 text-sm text-muted-foreground">O código não segue o padrão das turmas regulares. Marque para incluir na importação.</p>
          <div className="mt-3 space-y-2">
            {preview.unknownClasses.map((item) => (
              <label key={item.classCode} className="flex items-center gap-2 text-sm">
                <Checkbox checked={props.includeUnknownClasses.includes(item.classCode)} onCheckedChange={(checked) => props.setIncludeUnknownClasses(toggle(props.includeUnknownClasses, item.classCode, checked === true))} />
                {item.classCode} · {item.rows} linhas
              </label>
            ))}
          </div>
        </div>
      )}

      <div className="min-w-0 rounded-2xl border bg-white p-5 dark:bg-card">
        <h3 className="font-semibold">Lotação do arquivo</h3>
        <div className="mt-3 max-w-full overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr className="border-b"><th className="py-2 pr-3">Turma</th><th className="py-2 pr-3">Disciplina</th><th className="py-2 pr-3">Atual</th><th className="py-2 pr-3">Arquivo</th><th className="py-2 pr-3">Situação</th><th className="py-2">Substituir</th></tr>
            </thead>
            <tbody>
              {preview.assignments.map((item) => (
                <tr key={item.key} className="border-b last:border-0">
                  <td className="py-2 pr-3">{item.className} <span className="text-xs text-muted-foreground">{item.classCode}</span></td>
                  <td className="py-2 pr-3">{item.subject}{item.unmatchedSubject && <Badge variant="outline" className="ml-2">Sem correspondência no conselho</Badge>}</td>
                  <td className="py-2 pr-3">{item.currentTeacher ?? "—"}</td>
                  <td className="py-2 pr-3">{props.displayNames[item.teacherKey] ?? preview.teachers.find((teacher) => teacher.key === item.teacherKey)?.displayName ?? item.teacherName}</td>
                  <td className="py-2 pr-3"><Badge variant={item.kind === "manual_conflict" ? "outline" : "secondary"}>{kindLabels[item.kind]}</Badge></td>
                  <td className="py-2">
                    {item.kind === "manual_conflict" && (
                      <Checkbox
                        aria-label={`Substituir correção manual de ${item.subject} em ${item.classCode}`}
                        checked={props.overwriteCentralManual.includes(item.key)}
                        onCheckedChange={(checked) => props.setOverwriteCentralManual(toggle(props.overwriteCentralManual, item.key, checked === true))}
                      />
                    )}
                  </td>
                </tr>
              ))}
              {preview.assignments.length === 0 && <tr><td colSpan={6} className="py-4 text-center text-muted-foreground">Nenhuma lotação para gravar.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {preview.removals.length > 0 && (
        <div className="min-w-0 rounded-2xl border bg-white p-5 dark:bg-card">
          <h3 className="font-semibold">Remoções</h3>
          <p className="mt-1 text-sm text-muted-foreground">A remoção só acontece nas linhas marcadas.</p>
          <div className="mt-3 space-y-2">
            {preview.removals.map((item) => (
              <label key={item.key} className="flex items-center gap-3 rounded-lg border p-3 text-sm">
                <Checkbox checked={props.removals.includes(item.key)} onCheckedChange={(checked) => props.setRemovals(toggle(props.removals, item.key, checked === true))} />
                <span>{item.className} · {item.subject} · {item.currentTeacher}{item.currentSource === "manual" ? " (correção manual)" : ""}</span>
                <span className="ml-auto text-muted-foreground">{removalLabels[item.reason]}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {unassignedTeachers.length > 0 && (
        <div className="min-w-0 rounded-2xl border bg-white p-5 dark:bg-card">
          <h3 className="font-semibold">Professores que ficam sem lotação em {preview.schoolYear}</h3>
          <p className="mt-1 max-w-[75ch] text-sm text-muted-foreground">
            Depois da confirmação, estes professores saem da lista principal e aparecem em “Professores sem lotação em {preview.schoolYear}”. O cadastro e o nome de exibição são mantidos. Se uma nova lotação incluir o professor, ele volta para a lista principal.
          </p>
          {unassignedNow.length > 0 && (
            <ul className="mt-3 space-y-2">
              {unassignedNow.map((teacher) => (
                <li key={teacher.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                  <span>
                    <span className="font-medium">{teacher.displayName}</span>
                    <span className="ml-2 text-xs text-muted-foreground">{teacher.fullName}</span>
                  </span>
                  <span className="text-muted-foreground">
                    Fica sem lotação · antes tinha {teacher.previousAssignments} {teacher.previousAssignments === 1 ? "disciplina" : "disciplinas"}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {unassignedIfRemovals.length > 0 && (
            <div className="mt-3">
              <p className="text-sm text-muted-foreground">Estes professores só ficam sem lotação se você marcar as remoções propostas acima.</p>
              <ul className="mt-2 space-y-2">
                {unassignedIfRemovals.map((teacher) => (
                  <li key={teacher.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed p-3 text-sm">
                    <span>
                      <span className="font-medium">{teacher.displayName}</span>
                      <span className="ml-2 text-xs text-muted-foreground">{teacher.fullName}</span>
                    </span>
                    <span className="text-muted-foreground">Depende das remoções · hoje tem {teacher.previousAssignments} {teacher.previousAssignments === 1 ? "disciplina" : "disciplinas"}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <div className="min-w-0 rounded-2xl border bg-white p-5 dark:bg-card">
        <h3 className="font-semibold">Aplicação nos conselhos abertos</h3>
        <p className="mt-1 text-sm text-muted-foreground">{councilAutomatic.length} disciplinas serão preenchidas ou atualizadas automaticamente. Nomes preenchidos manualmente são preservados, a menos que você marque a substituição.</p>
        {councilConflicts.length > 0 && (
          <div className="mt-3 max-w-full overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr className="border-b"><th className="py-2 pr-3">Conselho</th><th className="py-2 pr-3">Turma</th><th className="py-2 pr-3">Disciplina</th><th className="py-2 pr-3">Atual</th><th className="py-2 pr-3">Lotação</th><th className="py-2">Substituir</th></tr>
              </thead>
              <tbody>
                {councilConflicts.map((effect) => (
                  <tr key={effect.subjectId} className="border-b last:border-0">
                    <td className="py-2 pr-3">{effect.councilLabel}</td>
                    <td className="py-2 pr-3">{effect.className}</td>
                    <td className="py-2 pr-3">{effect.subject}</td>
                    <td className="py-2 pr-3">{effect.currentTeacher}</td>
                    <td className="py-2 pr-3">{effect.nextTeacher ?? "Remover"}</td>
                    <td className="py-2">
                      <Checkbox
                        aria-label={`Substituir nome manual de ${effect.subject} em ${effect.className}`}
                        checked={props.overwriteCouncilManual.includes(effect.subjectId)}
                        onCheckedChange={(checked) => props.setOverwriteCouncilManual(toggle(props.overwriteCouncilManual, effect.subjectId, checked === true))}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {preview.completedCouncilEffects.length > 0 && (
        <div className="min-w-0 rounded-2xl border bg-white p-5 dark:bg-card">
          <h3 className="font-semibold">Conselhos concluídos</h3>
          <p className="mt-1 text-sm text-muted-foreground">Estes conselhos não são alterados pela importação e mantêm os professores registrados quando foram concluídos.</p>
          <ul className="mt-3 space-y-1 text-sm">
            {[...new Set(preview.completedCouncilEffects.map((effect) => `${effect.councilLabel}`))].map((label) => (
              <li key={label}>{label}: {preview.completedCouncilEffects.filter((effect) => effect.councilLabel === label).length} diferenças</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-white p-5 dark:bg-card">
        <div className="flex items-center gap-3">
          {props.blocked ? <AlertCircle className="h-6 w-6 text-destructive" /> : <CheckCircle2 className="h-6 w-6 text-emerald-600" />}
          <div>
            <p className="font-medium">{preview.blockingErrorCount > 0 ? "Corrija os erros antes de confirmar" : props.blocked ? "Escolha o professor das disciplinas repetidas" : "Prévia pronta para confirmação"}</p>
            <p className="text-sm text-muted-foreground">{preview.blockingErrorCount} erros bloqueantes</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={props.onDiscard} disabled={props.busy}>Descartar</Button>
          <Button onClick={props.onConfirm} disabled={props.blocked || props.busy}>{props.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}Confirmar importação</Button>
        </div>
      </div>
    </section>
  );
}

