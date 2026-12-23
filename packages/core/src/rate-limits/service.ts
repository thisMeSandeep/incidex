// Rate limits shared by every process (step 4.6): a token bucket per key in Redis, so two MCP
// processes allow one allowance between them, not one each. apps/mcp falls back to a bucket in
// its own memory while Redis is unreachable.
import { TooManyRequests } from "../errors";
import { usableRedis } from "../redis";

// Read, refill, take and write in one atomic step: two processes taking the last call at the
// same moment cannot both get it. Time comes from Redis (one clock for every process), or
// ARGV[3] in tests. The key expires once the bucket would be full again: a full bucket and a
// missing one are the same, so idle keys never pile up.
const TAKE = `
local capacity = tonumber(ARGV[1])
local perMs = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
if not now then
  local t = redis.call('TIME')
  now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
end
local calls = capacity
local saved = redis.call('HMGET', KEYS[1], 'calls', 'at')
if saved[1] then
  -- A clock behind the last one (another machine's) refills nothing, and the bucket keeps
  -- the later time, so the next call cannot count the difference twice.
  local elapsed = math.max(0, now - tonumber(saved[2]))
  calls = math.min(capacity, tonumber(saved[1]) + elapsed * perMs)
  now = math.max(now, tonumber(saved[2]))
end
local allowed = 0
local retry = 0
if calls >= 1 then
  allowed = 1
  calls = calls - 1
else
  retry = math.ceil((1 - calls) / perMs / 1000)
end
redis.call('HSET', KEYS[1], 'calls', tostring(calls), 'at', tostring(now))
redis.call('PEXPIRE', KEYS[1], math.ceil((capacity - calls) / perMs) + 1000)
return {allowed, retry}
`;

export interface BucketResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

/**
 * Takes one call from the bucket `key`, which holds `capacity` calls refilled evenly over
 * `perSeconds`. A refused call takes nothing. Returns undefined when Redis is unreachable, and
 * throws when a command fails (slow Redis): either way the caller decides what to do instead.
 * `now` (milliseconds) is for tests.
 */
export async function takeFromSharedBucket(
  key: string,
  {
    capacity,
    perSeconds,
    now,
  }: { capacity: number; perSeconds: number; now?: number },
): Promise<BucketResult | undefined> {
  const redis = await usableRedis();
  if (!redis) return undefined;
  const [allowed, retry] = (await redis.eval(
    TAKE,
    1,
    `rate:${key}`,
    String(capacity),
    String(capacity / (perSeconds * 1000)),
    now === undefined ? "" : String(now),
  )) as [number, number];
  return { allowed: allowed === 1, retryAfterSeconds: retry };
}

/**
 * Takes one call to the AI model from a person's allowance (steps 6.2, 6.4), or throws
 * TooManyRequests with `refusal`. Not checked while Redis is down: the feature keeps working,
 * and the OpenRouter account has its own spending limit.
 */
export async function takeAiAllowance(
  key: string,
  allowance: { capacity: number; perSeconds: number },
  refusal: string,
): Promise<void> {
  const taken = await takeFromSharedBucket(key, allowance).catch((error) => {
    console.error(`Could not check the limit ${key}:`, error);
    return undefined;
  });
  if (!taken || taken.allowed) return;
  throw new TooManyRequests(
    `${refusal} Try again in ${taken.retryAfterSeconds} seconds.`,
  );
}
