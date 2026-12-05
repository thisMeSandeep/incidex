// How many tool calls a token may make. Shared by every process through Redis since step 4.6
// (SharedRateLimiter); in memory per process (TokenBucketLimiter) while Redis is unreachable.
import { type BucketResult, takeFromSharedBucket } from "@incidex/core";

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

type TakeShared = (
  key: string,
  settings: { capacity: number; perSeconds: number },
) => Promise<BucketResult | undefined>;

/**
 * The same token bucket, kept in Redis, so every MCP process takes from one allowance per
 * token. While Redis is unreachable or failing, each process limits on its own (the memory
 * bucket): agents keep working, at up to one allowance per process. Logged once per outage.
 */
export class SharedRateLimiter implements RateLimiter {
  readonly description: string;
  readonly #capacity: number;
  readonly #perSeconds: number;
  readonly #fallback: TokenBucketLimiter;
  readonly #takeShared: TakeShared;
  #fallingBack = false;

  /** `takeShared` is for tests. */
  constructor({
    capacity = 100,
    perSeconds = 60,
    takeShared = takeFromSharedBucket as TakeShared,
  } = {}) {
    this.#capacity = capacity;
    this.#perSeconds = perSeconds;
    this.#takeShared = takeShared;
    this.#fallback = new TokenBucketLimiter({ capacity, perSeconds });
    this.description = this.#fallback.description;
  }

  async take(key: string) {
    try {
      const shared = await this.#takeShared(`mcp:${key}`, {
        capacity: this.#capacity,
        perSeconds: this.#perSeconds,
      });
      if (shared) {
        if (this.#fallingBack) {
          this.#fallingBack = false;
          console.error("Rate limits are shared through Redis again.");
        }
        return shared;
      }
    } catch (error) {
      if (!this.#fallingBack) {
        console.error(
          "Could not check the shared rate limit; limiting in this process for now:",
          error,
        );
      }
    }
    this.#fallingBack = true;
    return this.#fallback.take(key);
  }
}
