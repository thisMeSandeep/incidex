// The process's Redis connection for commands (step 4.5; presence and rate limits use it from
// 4.6): publishing row events, agent presence, shared rate limits. Everything kept in Redis is
// short-lived and can be lost (learning/system-design/LEARN.md §4.4), so when Redis is down
// callers skip it or fall back, and never wait: `usableRedis()` answers at once.
import { Redis } from "ioredis";
import { redisEnv } from "./env";

/** The longest one command may take when Redis is up but slow. */
const COMMAND_TIMEOUT_MS = 500;

/** How long the first use in a process waits for the first connection. */
const FIRST_CONNECT_MS = 2_000;

let client: Redis | undefined;
let everReady = false;
let warnedDown = false;

function getClient(): Redis {
  if (!client) {
    client = new Redis(redisEnv().REDIS_URL, {
      // Down means "skip", not "queue and send later": a late event is a wrong event, and a
      // queued rate-limit check would hold the call.
      enableOfflineQueue: false,
      commandTimeout: COMMAND_TIMEOUT_MS,
      maxRetriesPerRequest: 0,
      connectTimeout: 2_000,
      // Keep reconnecting in the background, at most every 5 s.
      retryStrategy: (times) => Math.min(times * 200, 5_000),
    });
    client.on("ready", () => {
      everReady = true;
      if (warnedDown) console.error("Redis is back.");
      warnedDown = false;
    });
    // Without a listener, ioredis would print every failed reconnect.
    client.on("error", () => {});
  }
  return client;
}

/**
 * Resolves when the client is ready, when its first attempt fails (a refused connection fails
 * at once; waiting longer would only slow the call), or after `ms`.
 */
function readyWithin(redis: Redis, ms: number): Promise<void> {
  if (redis.status === "ready") return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      redis.off("ready", done);
      redis.off("error", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    redis.once("ready", done);
    redis.once("error", done);
  });
}

/**
 * The connection if Redis can be used now, otherwise undefined (logged once per outage). A new
 * process waits briefly for its first connection instead of skipping its first calls.
 */
export async function usableRedis(): Promise<Redis | undefined> {
  const redis = getClient();
  if (!everReady) await readyWithin(redis, FIRST_CONNECT_MS);
  if (redis.status === "ready") return redis;
  if (!warnedDown) {
    warnedDown = true;
    console.error(
      "Redis is unreachable: changes are saved, but open pages update only when they refetch, agents are not shown as present, and rate limits are kept per process.",
    );
  }
  return undefined;
}

/** A second connection for SUBSCRIBE, which cannot share one with commands. */
export function newSubscriberConnection(): Redis {
  return new Redis(redisEnv().REDIS_URL, {
    // Subscriptions are sent again after a reconnect (autoResubscribe, the default).
    retryStrategy: (times) => Math.min(times * 200, 5_000),
  });
}

/** Closes the command connection, so a script or test process can exit. */
export async function closeRedis(): Promise<void> {
  const redis = client;
  client = undefined;
  everReady = false;
  await redis?.quit().catch(() => redis.disconnect());
}
