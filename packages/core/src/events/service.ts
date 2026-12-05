// Live row events (step 4.5): after a write commits, the row goes to Redis on the incident's
// channel; apps/realtime relays it to the pages that have the incident open.
//
// After the commit, never before: published first, a transaction that then failed would show
// everyone a row that does not exist. Never part of the write's success either: the row is
// saved, and pages refetch on reconnect and focus, so a lost message only delays a page.
// That is why publishing swallows every error, and does not wait for a Redis that is down.
import {
  INCIDENT_CHANNELS,
  incidentChannel,
  parseLiveMessage,
  type RowEntity,
  type RowEvent,
} from "@incidex/shared";
import { Redis } from "ioredis";
import { redisEnv } from "../env";

/** The longest a publish may add to a write when Redis is up but slow. */
const PUBLISH_TIMEOUT_MS = 500;

/** How long the first publish of a process waits for the first connection. */
const FIRST_CONNECT_MS = 2_000;

let publisher: Redis | undefined;
let everReady = false;
let warnedDown = false;

function getPublisher(): Redis {
  if (!publisher) {
    publisher = new Redis(redisEnv().REDIS_URL, {
      // Down means "skip", not "queue and send later": a late event is a wrong event.
      enableOfflineQueue: false,
      commandTimeout: PUBLISH_TIMEOUT_MS,
      maxRetriesPerRequest: 0,
      connectTimeout: 2_000,
      // Keep reconnecting in the background, at most every 5 s.
      retryStrategy: (times) => Math.min(times * 200, 5_000),
    });
    publisher.on("ready", () => {
      everReady = true;
      if (warnedDown) console.error("Redis is back: live updates resume.");
      warnedDown = false;
    });
    // Without a listener, ioredis would print every failed reconnect.
    publisher.on("error", () => {});
  }
  return publisher;
}

/**
 * Resolves when the client is ready, when its first attempt fails (a refused connection fails
 * at once; waiting longer would only slow the write), or after `ms`.
 */
function readyWithin(client: Redis, ms: number): Promise<void> {
  if (client.status === "ready") return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      client.off("ready", done);
      client.off("error", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    client.once("ready", done);
    client.once("error", done);
  });
}

/** What a write publishes: the row after the commit, or the id of the row it deleted. */
export type RowChange =
  | { op: "upsert"; row: { id: string; updatedAt: Date | string } }
  | { op: "delete"; id: string };

/**
 * Tells pages with this incident open about a committed change. Call it after the transaction
 * commits. Never throws, and takes at most about half a second.
 */
export async function publishRowEvent(
  workspaceId: string,
  incidentId: string,
  entity: RowEntity,
  change: RowChange,
): Promise<void> {
  try {
    const client = getPublisher();
    // A new process: give the first connection a moment instead of dropping its first events.
    if (!everReady) await readyWithin(client, FIRST_CONNECT_MS);
    if (client.status !== "ready") {
      if (!warnedDown) {
        warnedDown = true;
        console.error(
          "Redis is unreachable: changes are saved, but open pages update only when they refetch.",
        );
      }
      return;
    }
    const event = { workspaceId, incidentId, entity, ...change };
    // JSON turns the row's Dates into ISO strings, which is what pages hold.
    await client.publish(incidentChannel(incidentId), JSON.stringify(event));
  } catch (error) {
    console.error(`Could not publish a ${entity} event:`, error);
  }
}

export interface RowEventSubscription {
  stop(): Promise<void>;
}

/**
 * Listens to every incident's row events (apps/realtime). `onEvent` gets the event and the
 * message as it was published, to pass on unchanged. `onResync` is called after the
 * connection came back from a drop: events published meanwhile are lost, so pages must
 * refetch. Resolves once the subscription is in place.
 */
export async function subscribeRowEvents(handlers: {
  onEvent: (event: RowEvent, message: string) => void;
  onResync: () => void;
}): Promise<RowEventSubscription> {
  const subscriber = new Redis(redisEnv().REDIS_URL, {
    // Subscriptions are sent again after a reconnect (autoResubscribe, the default).
    retryStrategy: (times) => Math.min(times * 200, 5_000),
  });
  // Set while the connection is down (also before the first one): events published meanwhile
  // never arrive, so the next "ready" tells pages to refetch.
  let missed = false;
  let warned = false;
  const down = () => {
    missed = true;
    if (!warned) {
      warned = true;
      console.error(
        "Cannot reach Redis: live updates pause until it is back (pages still refetch on focus).",
      );
    }
  };
  subscriber.on("ready", () => {
    if (missed) {
      console.error("Redis is back: asking open pages to refetch.");
      handlers.onResync();
    }
    missed = false;
    warned = false;
  });
  subscriber.on("close", () => {
    // `quit()` from stop() closes it too: not an outage.
    if (!stopping) down();
  });
  subscriber.on("error", down);
  let stopping = false;
  subscriber.on("pmessage", (_pattern, _channel, message: string) => {
    const event = parseLiveMessage(message);
    // Only core publishes here, but a bad message must not reach pages either way.
    if (event && "op" in event) handlers.onEvent(event, message);
  });
  await subscriber.psubscribe(INCIDENT_CHANNELS);
  return {
    async stop() {
      stopping = true;
      await subscriber.quit().catch(() => subscriber.disconnect());
    },
  };
}

/** Closes the publisher, so a script or test process can exit. */
export async function closePublisher(): Promise<void> {
  const client = publisher;
  publisher = undefined;
  everReady = false;
  await client?.quit().catch(() => client.disconnect());
}
