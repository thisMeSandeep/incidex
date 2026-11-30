// Idempotency key queries (CLAUDE.md rule 8): SQL only, no actor, no permission checks. Every
// function filters by workspace_id.
import { type Executor, idempotencyKeys } from "@incidex/db";
import { and, eq, sql } from "drizzle-orm";

/**
 * Takes the key for this transaction; false if an earlier call already has it.
 *
 * While another transaction is taking the same key, this waits: if that one commits, false;
 * if it rolls back, the key is free and this takes it. A key older than a day is taken over,
 * so that a key an agent happens to use again weeks later is a new action.
 */
export async function claimKey(
  tx: Executor,
  values: {
    workspaceId: string;
    tokenId: string;
    key: string;
    operation: string;
    requestHash: string;
  },
): Promise<boolean> {
  const rows = await tx
    .insert(idempotencyKeys)
    .values(values)
    .onConflictDoUpdate({
      target: [idempotencyKeys.tokenId, idempotencyKeys.key],
      set: {
        operation: values.operation,
        requestHash: values.requestHash,
        response: null,
        createdAt: sql`now()`,
      },
      setWhere: sql`${idempotencyKeys.workspaceId} = ${values.workspaceId} AND ${idempotencyKeys.createdAt} < now() - interval '24 hours'`,
    })
    .returning({ key: idempotencyKeys.key });
  return rows.length > 0;
}

export async function findKey(
  db: Executor,
  workspaceId: string,
  tokenId: string,
  key: string,
) {
  const [row] = await db
    .select({
      operation: idempotencyKeys.operation,
      requestHash: idempotencyKeys.requestHash,
      response: idempotencyKeys.response,
    })
    .from(idempotencyKeys)
    .where(
      and(
        eq(idempotencyKeys.workspaceId, workspaceId),
        eq(idempotencyKeys.tokenId, tokenId),
        eq(idempotencyKeys.key, key),
      ),
    );
  return row;
}

export async function saveResponse(
  tx: Executor,
  workspaceId: string,
  tokenId: string,
  key: string,
  response: unknown,
) {
  await tx
    .update(idempotencyKeys)
    .set({ response })
    .where(
      and(
        eq(idempotencyKeys.workspaceId, workspaceId),
        eq(idempotencyKeys.tokenId, tokenId),
        eq(idempotencyKeys.key, key),
      ),
    );
}
