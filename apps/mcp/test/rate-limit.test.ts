import { randomUUIDv7 } from "node:crypto";
import { closeRedis, takeFromSharedBucket } from "@incidex/core";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";
import {
  type RateLimiter,
  SharedRateLimiter,
  TokenBucketLimiter,
} from "../src/rate-limit";

let time = 0;
const now = () => time;
beforeEach(() => {
  time = 0;
});

afterAll(() => closeRedis());
afterEach(() => vi.restoreAllMocks());

async function takeMany(
  limiter: Pick<RateLimiter, "take">,
  times: number,
  key = "a",
) {
  let allowed = 0;
  for (let i = 0; i < times; i++) {
    if ((await limiter.take(key)).allowed) allowed++;
  }
  return allowed;
}

interface Settings {
  capacity?: number;
  perSeconds?: number;
}

/** The same bucket kept in Redis (step 4.6), on the test's clock; fresh keys per limiter. */
function redisBucket({ capacity = 100, perSeconds = 60 }: Settings = {}) {
  const prefix = `test:${randomUUIDv7()}:`;
  return {
    async take(key: string) {
      const result = await takeFromSharedBucket(prefix + key, {
        capacity,
        perSeconds,
        now: time,
      });
      if (!result) throw new Error("Redis is not running");
      return result;
    },
  };
}

// The same cases for both buckets: the one in memory and the one in Redis.
describe.each([
  {
    bucket: "in memory",
    make: (settings: Settings = {}) =>
      new TokenBucketLimiter({ ...settings, now }),
  },
  { bucket: "in Redis", make: redisBucket },
])("token bucket $bucket", ({ make }) => {
  test("allows a burst of the capacity, then refuses", async () => {
    expect(await takeMany(make(), 250)).toBe(100);
  });

  test("refills evenly, up to the capacity and no further", async () => {
    const limiter = make();
    await takeMany(limiter, 100);
    time += 30_000;
    expect(await takeMany(limiter, 100)).toBe(50);
    time += 3_600_000; // an idle hour does not save up 6,000 calls
    expect(await takeMany(limiter, 250)).toBe(100);
  });

  test("many small waits add up: no fraction is lost", async () => {
    const limiter = make();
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
    const limiter = make({ capacity: 1, perSeconds: 7 });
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
    const limiter = make();
    await takeMany(limiter, 5_000);
    time += 60_000;
    expect(await takeMany(limiter, 100)).toBe(100);
  });

  test("keys do not share", async () => {
    const limiter = make();
    await takeMany(limiter, 200, "a");
    expect(await takeMany(limiter, 200, "b")).toBe(100);
  });

  test("calls at the same moment cannot overdraw it", async () => {
    const limiter = make({ capacity: 10 });
    const results = await Promise.all(
      Array.from({ length: 50 }, () => limiter.take("a")),
    );
    expect(results.filter((r) => r.allowed)).toHaveLength(10);
  });
});

describe("TokenBucketLimiter", () => {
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

describe("SharedRateLimiter", () => {
  test("two processes share one allowance per token", async () => {
    const one = new SharedRateLimiter({ capacity: 10 });
    const two = new SharedRateLimiter({ capacity: 10 });
    const token = randomUUIDv7();
    const results = await Promise.all(
      Array.from({ length: 30 }, (_, i) => (i % 2 ? one : two).take(token)),
    );
    expect(results.filter((r) => r.allowed)).toHaveLength(10);
  });

  test("tokens do not share", async () => {
    const limiter = new SharedRateLimiter({ capacity: 3 });
    await takeMany(limiter, 5, randomUUIDv7());
    expect(await takeMany(limiter, 5, randomUUIDv7())).toBe(3);
  });

  test("Redis unreachable: limits in this process, then shares again when it is back", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    let up = false;
    const limiter = new SharedRateLimiter({
      capacity: 5,
      takeShared: async () =>
        up ? { allowed: true, retryAfterSeconds: 0 } : undefined,
    });
    // Still limited while Redis is down: the memory bucket.
    expect(await takeMany(limiter, 10)).toBe(5);
    up = true;
    expect(await takeMany(limiter, 10)).toBe(10);
    expect(errors.mock.calls.map((call) => String(call[0]))).toEqual([
      "Rate limits are shared through Redis again.",
    ]);
  });

  test("a failing check (slow Redis) falls back too, logged once per outage", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const limiter = new SharedRateLimiter({
      capacity: 5,
      takeShared: async () => {
        throw new Error("Command timed out");
      },
    });
    expect(await takeMany(limiter, 10)).toBe(5);
    expect(errors).toHaveBeenCalledTimes(1);
  });

  test("the refusal says what the allowance is", () => {
    expect(new SharedRateLimiter().description).toBe(
      "100 calls per 60 seconds",
    );
  });
});
