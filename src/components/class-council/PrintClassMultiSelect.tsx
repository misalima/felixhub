"use client";

import { useMemo } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function PrintClassMultiSelect({
  classes,
  selectedClassIds,
  onChange,
}: {
  classes: ReadonlyArray<{ id: string; display_name: string }>;
  /** `null` indica que todas as turmas estão selecionadas. */
  selectedClassIds: string[] | null;
  onChange: (next: string[] | null) => void;
}) {
  const sortedClasses = useMemo(
    () => [...classes].sort((a, b) => a.display_name.localeCompare(b.display_name, "pt-BR")),
    [classes],
  );

  const selectedSet = useMemo(
    () => new Set(selectedClassIds === null ? sortedClasses.map((item) => item.id) : selectedClassIds),
    [selectedClassIds, sortedClasses],
  );

  const allSelected = selectedClassIds === null || (sortedClasses.length > 0 && selectedSet.size === sortedClasses.length);
  const noneSelected = selectedSet.size === 0;

  function toggleClass(classId: string) {
    const next = new Set(selectedSet);
    if (next.has(classId)) next.delete(classId);
    else next.add(classId);

    if (next.size === sortedClasses.length) {
      onChange(null);
      return;
    }
    onChange([...next]);
  }

  let triggerLabel: string;
  if (allSelected) {
    triggerLabel = `Todas as turmas (${sortedClasses.length})`;
  } else if (noneSelected) {
    triggerLabel = "Nenhuma turma";
  } else if (selectedSet.size === 1) {
    const only = sortedClasses.find((item) => selectedSet.has(item.id));
    triggerLabel = only ? `Turma ${only.display_name}` : "1 turma";
  } else {
    triggerLabel = `${selectedSet.size} de ${sortedClasses.length} turmas`;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label="Selecionar turmas"
          className="h-8 min-w-44 justify-between gap-2 px-2.5 text-xs font-medium text-slate-800"
        >
          <span className="truncate">{triggerLabel}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <div className="flex items-center justify-between gap-2 px-2 py-1 text-xs">
          <button
            type="button"
            disabled={allSelected}
            onClick={() => onChange(null)}
            className="font-medium text-primary transition hover:underline disabled:cursor-default disabled:text-muted-foreground disabled:no-underline"
          >
            Selecionar todas
          </button>
          <button
            type="button"
            disabled={noneSelected}
            onClick={() => onChange([])}
            className="font-medium text-muted-foreground transition hover:text-foreground disabled:cursor-default disabled:opacity-50"
          >
            Limpar
          </button>
        </div>
        <DropdownMenuSeparator />
        <div className="max-h-64 overflow-y-auto">
          {sortedClasses.map((item) => {
            const checked = selectedSet.has(item.id);
            return (
              <DropdownMenuItem
                key={item.id}
                onSelect={(event) => {
                  event.preventDefault();
                  toggleClass(item.id);
                }}
                className="py-1.5 text-xs"
              >
                <Checkbox checked={checked} tabIndex={-1} aria-hidden="true" className="pointer-events-none" />
                <span className="truncate font-medium">Turma {item.display_name}</span>
              </DropdownMenuItem>
            );
          })}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
