import { CoreError, ValidationFailed } from "@incidex/core";

/** What a server action returns to its form (via useActionState). */
export interface ActionState {
  ok?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
}

/**
 * Turns a core error into a form message. Anything else is unexpected: rethrow it so Next.js
 * shows the error page, rather than leaking internals into the form.
 */
export function toActionState(error: unknown): ActionState {
  if (error instanceof ValidationFailed) {
    return {
      error: "Check the highlighted fields.",
      fieldErrors: error.fieldErrors,
    };
  }
  if (error instanceof CoreError) return { error: error.message };
  throw error;
}
