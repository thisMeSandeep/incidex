// The incident list's page cursor: the sort key (started_at, id) of the last row of a page.
// The next page starts after it (keyset pagination, docs/06-data-model.md §5, query 2).
//
// started_at travels as Postgres' own text, never as a JavaScript Date. Postgres stores
// microseconds and a Date holds milliseconds, so a Date would round 10:00:00.123456 down to
// 10:00:00.123 and the next page would show that row again.
import { z } from "zod";
import { ValidationFailed } from "../errors";

export interface Cursor {
  /** started_at in UTC with microseconds, e.g. "2026-11-19T10:00:00.123456Z" (data.ts). */
  startedAt: string;
  id: string;
}

const cursorSchema = z.tuple([
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/)
    // Right shape but impossible (month 13) would otherwise reach Postgres as an error.
    .refine((s) => !Number.isNaN(Date.parse(s))),
  z.uuid(),
]);

/** Opaque to callers: they pass it back unchanged. */
export function encodeCursor({ startedAt, id }: Cursor): string {
  return Buffer.from(JSON.stringify([startedAt, id])).toString("base64url");
}

export function decodeCursor(cursor: string): Cursor {
  try {
    const json = JSON.parse(Buffer.from(cursor, "base64url").toString());
    const [startedAt, id] = cursorSchema.parse(json);
    return { startedAt, id };
  } catch {
    throw new ValidationFailed({
      cursor: "This page link is invalid. Go back to the first page.",
    });
  }
}
