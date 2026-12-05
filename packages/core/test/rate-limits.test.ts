// The shared token bucket (step 4.6) in real Redis. The bucket's arithmetic is tested with the
// memory one in apps/mcp (test/rate-limit.test.ts runs the same cases on both).
import { randomUUIDv7 } from "node:crypto";
import { afterAll, describe, expect, test } from "vitest";
import { takeFromSharedBucket } from "../src/rate-limits/service";
import { closeRedis, usableRedis } from "../src/redis";

afterAll(() => closeRedis());

const newKey = () => `test:${randomUUIDv7()}`;

describe("takeFromSharedBucket", () => {
  test("uses Redis's clock when no time is given, and refills", async () => {
    const key = newKey();
    const settings = { capacity: 2, perSeconds: 0.2 }; // one call back every 100 ms
    expect((await takeFromSharedBucket(key, settings))?.allowed).toBe(true);
    expect((await takeFromSharedBucket(key, settings))?.allowed).toBe(true);
    expect(await takeFromSharedBucket(key, settings)).toEqual({
      allowed: false,
      retryAfterSeconds: 1, // rounded up to whole seconds
    });
    await new Promise((done) => setTimeout(done, 150));
    expect((await takeFromSharedBucket(key, settings))?.allowed).toBe(true);
  });

  test("a key lives only until its bucket would be full again", async () => {
    const key = newKey();
    await takeFromSharedBucket(key, { capacity: 100, perSeconds: 60 });
    const redis = await usableRedis();
    const ttl = await redis?.pttl(`rate:${key}`);
    // One call's refill (600 ms) plus a second of margin.
    expect(ttl).toBeGreaterThan(1_000);
    expect(ttl).toBeLessThanOrEqual(1_600);
  });

  test("a clock behind the last one (another machine's) refills nothing, then or later", async () => {
    const key = newKey();
    const settings = { capacity: 1, perSeconds: 60 };
    const at = async (now: number) =>
      (await takeFromSharedBucket(key, { ...settings, now }))?.allowed;
    expect(await at(100_000)).toBe(true);
    expect(await at(0)).toBe(false); // 100 s behind: not 100 s of refill
    expect(await at(100_000)).toBe(false); // and no time has passed since the first
    expect(await at(160_000)).toBe(true);
  });
});
