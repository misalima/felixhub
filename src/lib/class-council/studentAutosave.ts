import { hasPedagogicalContent } from "./studentRecord";
import type { ActivitiesStatus, AttendanceSituation, Behavior, FinalResultOverride } from "@/types/class-council";

export type StudentDraft = {
  discussed: boolean;
  activitiesStatus: ActivitiesStatus;
  attendanceSituation: AttendanceSituation;
  pedagogicalObservation: string;
  positiveNotes: string;
  behaviors: Behavior[];
  finalResultOverride: FinalResultOverride | null;
  nextYearNotes: string;
  gradeAdjustmentSubjectIds: string[];
  allowFinalExamSubjectIds: string[];
  failedSubjectIds: string[];
};

type Field = keyof StudentDraft;
type StudentPatch = Partial<StudentDraft>;

const commonFields = ["discussed", "attendanceSituation"] as const;
const finalFields = [...commonFields, "finalResultOverride", "nextYearNotes", "gradeAdjustmentSubjectIds", "allowFinalExamSubjectIds", "failedSubjectIds"] as const;
const termFields = [...commonFields, "activitiesStatus", "pedagogicalObservation", "positiveNotes", "behaviors"] as const;

function isSameValue(a: StudentDraft[Field], b: StudentDraft[Field] | undefined) {
  return a === b || (Array.isArray(a) && Array.isArray(b) && JSON.stringify(a) === JSON.stringify(b));
}

export function createStudentAutosave(initial: Record<string, StudentDraft>, isFinalTerm: boolean) {
  const fields: readonly Field[] = isFinalTerm ? finalFields : termFields;
  const saved = new Map(Object.entries(initial));
  const inFlight = new Map<string, Promise<boolean>>();
  // A failed request may have written some fields before failing. Resend them
  // on the next attempt, even if the draft has reverted to the old value.
  const retryFields = new Map<string, Set<Field>>();

  function changedFields(id: string, draft: StudentDraft) {
    const baseline = saved.get(id);
    const retry = retryFields.get(id);
    return fields.filter((field) => retry?.has(field) || !isSameValue(draft[field], baseline?.[field]));
  }

  return {
    hasPending(id: string, draft: StudentDraft) {
      return inFlight.has(id) || changedFields(id, draft).length > 0;
    },
    acceptServerDraft(id: string, draft: StudentDraft) {
      saved.set(id, draft);
    },
    save(
      id: string,
      getDraft: () => StudentDraft | undefined,
      write: (patch: StudentPatch) => Promise<unknown>,
      onState: (state: "saving" | "saved" | "error") => void,
    ): Promise<boolean> {
      const current = inFlight.get(id);
      if (current) return current;

      const initialDraft = getDraft();
      if (!initialDraft || !changedFields(id, initialDraft).length) return Promise.resolve(true);

      const job = Promise.resolve().then(async () => {
        while (true) {
          const draft = getDraft();
          if (!draft) return true;
          const changed = changedFields(id, draft);
          if (!changed.length) return true;
          const patch: StudentPatch = Object.fromEntries(changed.map((field) => [field, draft[field]]));
          // Keep an explicit unchecked value when the API would otherwise
          // infer "discussed" from the other fields in this PATCH.
          if (!draft.discussed && !changed.includes("discussed") && hasPedagogicalContent(patch)) {
            patch.discussed = false;
            changed.push("discussed");
          }
          try {
            await write(patch);
          } catch {
            retryFields.set(id, new Set(changed));
            return false;
          }
          saved.set(id, draft);
          retryFields.delete(id);
        }
      }).then((ok) => {
        inFlight.delete(id);
        onState(ok ? "saved" : "error");
        return ok;
      });

      inFlight.set(id, job);
      onState("saving");
      return job;
    },
  };
}
