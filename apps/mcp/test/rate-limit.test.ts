import { beforeEach, describe, expect, test } from "vitest";
import { TokenBucketLimiter } from "../src/rate-limit";

let time = 0;
const now = () => time;
beforeEach(() => {
  time = 0;
});

async function takeMany(limiter: TokenBucketLimiter, times: number, key = "a") {
  let allowed = 0;
  for (let i = 0; i < times; i++) {
    if ((await limiter.take(key)).allowed) allowed++;
  }
  return allowed;
}

describe("TokenBucketLimiter", () => {
  test("allows a burst of the capacity, then refuses", async () => {
    expect(await takeMany(new TokenBucketLimiter({ now }), 250)).toBe(100);
  });

  test("refills evenly, up to the capacity and no further", async () => {
    const limiter = new TokenBucketLimiter({ now });
    await takeMany(limiter, 100);
    time += 30_000;
    expect(await takeMany(limiter, 100)).toBe(50);
    time += 3_600_000; // an idle hour does not save up 6,000 calls
    expect(await takeMany(limiter, 250)).toBe(100);
  });

  test("many small waits add up: no fraction is lost", async () => {
    const limiter = new TokenBucketLimiter({ now });
    await takeMany(limiter, 100);
    let allowed = 0;
    for (let i = 0; i < 600; i++) {
      time += 100;
      allowed += await takeMany(limiter, 1);
    }
    expect(allowed).toBeGreaterThanOrEqual(99); // 60 seconds' worth
    expect(allowed).toBeLessThanOrEqual(100);
  });

  test("waiting as long as it says is enough", async () => {
    const limiter = new TokenBucketLimiter({ capacity: 1, perSeconds: 7, now });
    await limiter.take("a");
    const refused = await limiter.take("a");
    expect(refused).toEqual({ allowed: false, retryAfterSeconds: 7 });
    time += 6_000;
    expect(await limiter.take("a")).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
    time += 1_000;
    expect((await limiter.take("a")).allowed).toBe(true);
  });

  test("refused calls cost nothing: a client that keeps trying recovers", async () => {
    const limiter = new TokenBucketLimiter({ now });
    await takeMany(limiter, 5_000);
    time += 60_000;
    expect(await takeMany(limiter, 100)).toBe(100);
  });

  test("keys do not share", async () => {
    const limiter = new TokenBucketLimiter({ now });
    await takeMany(limiter, 200, "a");
    expect(await takeMany(limiter, 200, "b")).toBe(100);
  });

  test("calls at the same moment cannot overdraw it", async () => {
    const limiter = new TokenBucketLimiter({ capacity: 10, now });
    const results = await Promise.all(
      Array.from({ length: 50 }, () => limiter.take("a")),
    );
    expect(results.filter((r) => r.allowed)).toHaveLength(10);
  });

  test("full buckets are forgotten; a used-up one is not", async () => {
    const limiter = new TokenBucketLimiter({ now });
    await takeMany(limiter, 100, "busy");
    for (let i = 0; i < 2_000; i++) await limiter.take(`idle-${i}`);
    time += 1_000; // enough for the idle ones to fill up, not for "busy"
    await limiter.take("new");
    expect(limiter.size).toBeLessThan(10);
    expect(await takeMany(limiter, 100, "busy")).toBe(1);
  });

  test("the default clock is not the system clock", async () => {
    const real = Date.now;
    const limiter = new TokenBucketLimiter();
    await takeMany(limiter, 100);
    Date.now = () => real() + 3_600_000;
    try {
      expect((await limiter.take("a")).allowed).toBe(false);
    } finally {
      Date.now = real;
    }
  });
});
