import { createHash } from "node:crypto";
import type { Executor } from "@incidex/db";
import { idempotencyKeySchema } from "@incidex/shared";
import { z } from "zod";
import type { Actor } from "../actor";
import { getDb } from "../db";
import { Conflict } from "../errors";
import { parse } from "../validate";
import * as idempotencyData from "./data";

/** Given by callers that may retry a write (the MCP server); the web app gives none. */
export interface Idempotency {
  /** The agent token the key belongs to. Two tokens can use the same key. */
  tokenId: string;
  key: string;
  /** Called when an earlier call's result is returned and nothing is written. */
  onReplay?: () => void;
}

const keySchema = z.object({ idempotencyKey: idempotencyKeySchema });

/**
 * Runs a write in a transaction, at most once per idempotency key: a retry gets the first
 * call's result, even if what it wrote has changed since. Without a key it just runs.
 *
 * The key is stored in the same transaction as the write, so they commit together or not at
 * all: a crash can never leave a write without its key (the retry would write again) or a key
 * without its write (the retry would find nothing). A failed call stores no key, so retrying
 * it runs it again. The caller checks permissions first, on replays too.
 *
 * `input` is the parsed input: a key reused with another one is refused, because returning
 * the result of a different call would be worse than an error.
 */
export async function once<T>(
  actor: Actor,
  idempotency: Idempotency | undefined,
  operation: string,
  input: unknown,
  write: (tx: Executor) => Promise<T>,
): Promise<T> {
  if (!idempotency) return getDb().transaction(write);

  const { tokenId } = idempotency;
  const { idempotencyKey: key } = parse(keySchema, {
    idempotencyKey: idempotency.key,
  });
  const requestHash = createHash("sha256")
    .update(JSON.stringify([operation, input]))
    .digest("hex");
  const { workspaceId } = actor;

  const { result, replayed } = await getDb().transaction(async (tx) => {
    const claim = { workspaceId, tokenId, key, operation, requestHash };
    if (!(await idempotencyData.claimKey(tx, claim))) {
      const first = await idempotencyData.findKey(
        tx,
        workspaceId,
        tokenId,
        key,
      );
      if (!first) throw new Error("idempotency key taken but not found");
      if (first.requestHash !== requestHash) {
        throw new Conflict(
          "IDEMPOTENCY_KEY_REUSED",
          `This idempotencyKey was already used for a different call (${first.operation}). Repeat a key only to retry the same call with the same input; use a new one for anything else.`,
        );
      }
      return { result: revive<T>(first.response), replayed: true };
    }
    const result = await write(tx);
    await idempotencyData.saveResponse(tx, workspaceId, tokenId, key, result);
    return { result, replayed: false };
  });
  if (replayed) idempotency.onReplay?.();
  return result;
}

/** JSON has no dates; every field named "...At" in a service's result is one. */
function revive<T>(response: unknown): T {
  return JSON.parse(JSON.stringify(response), (name, value) =>
    typeof value === "string" && name.endsWith("At") ? new Date(value) : value,
  );
}
