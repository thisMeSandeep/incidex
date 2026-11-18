import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createDb } from "../src/client";
import { testDatabaseUrl } from "../src/testing";

const { db, pool } = createDb(testDatabaseUrl(), {
  max: 1,
  statementTimeoutMs: 100,
});
afterAll(() => pool.end());

describe("createDb", () => {
  it("lets Postgres cancel a statement that runs past the timeout", async () => {
    const error = await db.execute(sql`SELECT pg_sleep(1)`).catch((e) => e);
    // 57014 = query_canceled
    expect((error as { cause?: { code?: string } }).cause?.code).toBe("57014");
  });

  it("keeps the connection usable after a cancelled statement", async () => {
    const result = await db.execute(sql`SELECT 1 AS ok`);
    expect(result.rows[0]).toEqual({ ok: 1 });
  });
});
