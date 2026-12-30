import { CoreError, ValidationFailed } from "@incidex/core";
import type { AgentTokenScope } from "@incidex/shared";
import { sameText } from "@/lib/same-text";

/** What a server action returns to its form (via useActionState). */
export interface ActionState {
  ok?: string;
  /** The row that was added, for a list to show it. */
  id?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
  /**
   * What was submitted, returned on failure. React resets a form after its action runs, so
   * inputs use these as defaultValue to keep what the person typed.
   */
  values?: Record<string, string>;
}

/** What publishing a postmortem returns (step 8.2). */
export interface PublishState extends ActionState {
  /** The saved document is behind the page: the same request may work in a moment. */
  notSavedYet?: boolean;
}

/** What creating an agent token returns. The one time the token itself is sent anywhere. */
export interface AgentTokenState extends ActionState {
  created?: {
    id: string;
    token: string;
    scope: AgentTokenScope;
    expiresAt: Date | null;
  };
}

/**
 * What asking for a document token returns: the token, or why there is none, as the realtime
 * server would say it (so the notes page handles both the same way).
 */
export interface DocumentTokenState {
  token?: string;
  refused?: "signed-out" | "not-found";
}

/** The text fields of a form, to send back with an error (files and hidden ids excluded). */
export function formValues(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, value] of formData) {
    if (typeof value === "string" && !key.startsWith("$")) values[key] = value;
  }
  return values;
}

/**
 * Turns a core error into a form message. Anything else is unexpected: rethrow it so Next.js
 * shows the error page, rather than leaking internals into the form.
 */
export function toActionState(error: unknown): ActionState {
  if (error instanceof ValidationFailed) {
    // "form" is an error about the whole input (e.g. "Nothing to change"), not one field.
    const { form, ...fieldErrors } = error.fieldErrors;
    return {
      error: form ?? "Check the highlighted fields.",
      // Left out when empty: forms test `state.fieldErrors` to choose which message to show.
      fieldErrors:
        Object.keys(fieldErrors).length > 0 ? fieldErrors : undefined,
    };
  }
  if (error instanceof CoreError) return { error: error.message };
  throw error;
}

/**
 * The given fields that the form sent and changed. A form that also carries
 * `original_<field>` (the value it loaded) has that field skipped when it is unchanged, so
 * saving one field never writes back a stale copy of another that someone edited since.
 */
export function changedFields(
  formData: FormData,
  fields: readonly string[],
): Record<string, FormDataEntryValue> {
  const changes: Record<string, FormDataEntryValue> = {};
  for (const field of fields) {
    const value = formData.get(field);
    if (value === null) continue;
    const original = formData.get(`original_${field}`);
    if (original !== null && sameText(original, value)) continue;
    changes[field] = value;
  }
  return changes;
}
