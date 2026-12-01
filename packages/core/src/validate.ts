import { firstFieldErrors } from "@incidex/shared";
import type { z } from "zod";
import { ValidationFailed } from "./errors";

/** Parses service input with its shared schema (CLAUDE.md rule 3). */
export function parse<T extends z.ZodType>(
  schema: T,
  input: unknown,
): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success)
    throw new ValidationFailed(firstFieldErrors(result.error));
  refuseNul(result.data);
  return result.data;
}

/**
 * Postgres text cannot hold a NUL character, so it would fail there as an unexpected error.
 * Pasted binary output can contain one. Checked here, once, for every input.
 */
function refuseNul(data: unknown): void {
  if (typeof data !== "object" || data === null) return;
  for (const [field, value] of Object.entries(data)) {
    if (typeof value === "string" && value.includes("\0")) {
      throw new ValidationFailed({
        [field]:
          "Text can't contain NUL characters (\\u0000). Remove them and try again.",
      });
    }
  }
}
