import { normalizeSubjectName, normalizeTechnicalText } from "@/lib/class-council/normalize";
import type { ClassKind } from "./types";

export const SCHOOL_NAME = "ESCOLA ESTADUAL PROFº JOSÉ FÉLIX DE CARVALHO ALVES";

export function cleanText(value: unknown): string {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

export function normalizePersonName(value: unknown): string {
  return normalizeTechnicalText(value).replace(/[^A-Z0-9 ]/g, "").replace(/\s+/g, " ").trim();
}

export function normalizeSchoolName(value: unknown): string {
  return normalizeTechnicalText(value)
    .replace(/[º°ª]/g, "")
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function subjectKey(value: unknown): string {
  return normalizeSubjectName(value);
}

export function classifyClassCode(code: string): ClassKind {
  const normalized = normalizeTechnicalText(code).replace(/\s+/g, "");
  if (/^EM(MAT|VES)[1-3][A-Z]$/.test(normalized)) return "regular";
  if (normalized.startsWith("EJA")) return "eja";
  if (/PP/.test(normalized)) return "partial_progression";
  return "unknown_regular";
}

export function isRegularClassCode(code: string): boolean {
  return classifyClassCode(code) === "regular";
}

const PARTICLES = new Set(["DA", "DE", "DO", "DAS", "DOS", "E", "DI", "DU"]);

export function titleCaseName(value: string): string {
  return cleanText(value)
    .toLocaleLowerCase("pt-BR")
    .split(" ")
    .map((word, index) => {
      if (index > 0 && PARTICLES.has(word.toLocaleUpperCase("pt-BR"))) return word;
      return word.charAt(0).toLocaleUpperCase("pt-BR") + word.slice(1);
    })
    .join(" ");
}

/**
 * Sugere o nome de exibição: o primeiro nome quando ele é único; quando se repete,
 * inclui os sobrenomes seguintes necessários para distinguir.
 */
export function suggestDisplayNames(fullNames: string[], existingDisplayNames: string[] = []): Map<string, string> {
  const unique = [...new Map(fullNames.map((name) => [normalizePersonName(name), cleanText(name)])).values()];
  const result = new Map<string, string>();
  const taken = new Set(existingDisplayNames.map((name) => normalizePersonName(name)));

  const wordsOf = (name: string) => titleCaseName(name).split(" ").filter((word) => !PARTICLES.has(word.toLocaleUpperCase("pt-BR")));

  for (const name of unique) {
    const words = wordsOf(name);
    let count = 1;
    let candidate = words.slice(0, count).join(" ");
    while (
      count < words.length &&
      (unique.some((other) => other !== name && wordsOf(other).slice(0, count).join(" ").toLocaleUpperCase("pt-BR") === candidate.toLocaleUpperCase("pt-BR")) ||
        taken.has(normalizePersonName(candidate)))
    ) {
      count += 1;
      candidate = words.slice(0, count).join(" ");
    }
    if (taken.has(normalizePersonName(candidate)) && candidate.toLocaleUpperCase("pt-BR") !== titleCaseName(name).toLocaleUpperCase("pt-BR")) {
      candidate = titleCaseName(name);
    }
    result.set(normalizePersonName(name), candidate || titleCaseName(name));
  }
  return result;
}

export function splitAllocationDate(value: string): { name: string; allocatedOn: string | null } {
  const cleaned = cleanText(value);
  const match = cleaned.match(/\((\d{2})\/(\d{2})\/(\d{4})\)\s*$/);
  if (!match) return { name: cleaned, allocatedOn: null };
  return {
    name: cleanText(cleaned.slice(0, match.index)),
    allocatedOn: `${match[3]}-${match[2]}-${match[1]}`,
  };
}

export function normalizeTeacherValue(value: string): { name: string | null; allocatedOn: string | null } {
  const { name, allocatedOn } = splitAllocationDate(value);
  if (!name || normalizeTechnicalText(name) === "NAO INFORMADO") return { name: null, allocatedOn };
  return { name, allocatedOn };
}

export function assignmentKey(classCode: string, subject: string): string {
  return `${normalizeTechnicalText(classCode)}::${subjectKey(subject)}`;
}
