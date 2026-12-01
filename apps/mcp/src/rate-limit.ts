// How many tool calls a token may make. In memory, so per process; phase 4 (4.6) moves the
// buckets to Redis, where every process shares them, behind the same interface.

export interface RateLimiter {
  /** Takes one call from the key's allowance, if there is one. */
  take(key: string): Promise<{ allowed: boolean; retryAfterSeconds: number }>;
  /** The allowance, for the error message. */
  readonly description: string;
}

/**
 * A token bucket per key: it holds `capacity` calls, refilled evenly over `perSeconds`. Allows
 * a burst, then a steady rate. Unlike counting per clock minute, there is no moment at which
 * two full allowances can be used back to back.
 */
export class TokenBucketLimiter implements RateLimiter {
  readonly description: string;
  readonly #buckets = new Map<string, { calls: number; at: number }>();
  readonly #capacity: number;
  readonly #perMs: number;
  readonly #now: () => number;

  /** `now` in milliseconds. Monotonic by default: changing the system clock has no effect. */
  constructor({
    capacity = 100,
    perSeconds = 60,
    now = () => performance.now(),
  } = {}) {
    this.#capacity = capacity;
    this.#perMs = capacity / (perSeconds * 1000);
    this.#now = now;
    this.description = `${capacity} calls per ${perSeconds} seconds`;
  }

  async take(key: string) {
    const now = this.#now();
    this.#forgetFull(now);
    const calls = this.#available(key, now);
    // A refused call takes nothing: otherwise a client that keeps trying never recovers.
    const allowed = calls >= 1;
    this.#buckets.set(key, { calls: allowed ? calls - 1 : calls, at: now });
    return {
      allowed,
      retryAfterSeconds: allowed
        ? 0
        : Math.ceil((1 - calls) / this.#perMs / 1000),
    };
  }

  #available(key: string, now: number): number {
    const bucket = this.#buckets.get(key);
    if (!bucket) return this.#capacity;
    const refilled = bucket.calls + (now - bucket.at) * this.#perMs;
    return Math.min(this.#capacity, refilled);
  }

  /** A full bucket is the same as none. Keeps the map from growing with every token seen. */
  #forgetFull(now: number): void {
    if (this.#buckets.size < 1000) return;
    for (const key of this.#buckets.keys()) {
      if (this.#available(key, now) >= this.#capacity)
        this.#buckets.delete(key);
    }
  }

  /** For tests. */
  get size(): number {
    return this.#buckets.size;
  }
}
