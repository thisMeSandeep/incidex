import { firstFieldErrors } from "@incidex/shared";
import type { z } from "zod";
import { ValidationFailed } from "../errors";

/** Parses service input with its shared schema (CLAUDE.md rule 3). */
export function parse<T extends z.ZodType>(
  schema: T,
  input: unknown,
): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success)
    throw new ValidationFailed(firstFieldErrors(result.error));
  return result.data;
}
