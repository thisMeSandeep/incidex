import { createDb } from "@incidex/db";
import { testDatabaseUrl } from "@incidex/db/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkHealth } from "../src/health/service";

describe("checkHealth", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("is ok when Postgres answers", async () => {
    expect(await checkHealth()).toEqual({ ok: true });
  });

  it("reports down instead of throwing when Postgres refuses connections", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // Port 1: nothing listens there, so the connection is refused at once.
    const { db, pool } = createDb(
      "postgres://incidex:incidex@127.0.0.1:1/incidex",
      { max: 1 },
    );
    try {
      expect(await checkHealth(db)).toEqual({ ok: false });
      expect(console.error).toHaveBeenCalled();
    } finally {
      await pool.end();
    }
  });

  it("gives up after its timeout instead of waiting for a free connection", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // A pool of one whose only connection is checked out: the ping would wait 5 s
    // (connectionTimeoutMillis) for it. The health check must answer long before that.
    const { db, pool } = createDb(testDatabaseUrl(), { max: 1 });
    const busy = await pool.connect();
    try {
      const started = performance.now();
      expect(await checkHealth(db, 100)).toEqual({ ok: false });
      expect(performance.now() - started).toBeLessThan(1_000);
    } finally {
      busy.release();
      await pool.end();
    }
  });
});
