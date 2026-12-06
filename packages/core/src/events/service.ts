// Live row events (step 4.5): after a write commits, the row goes to Redis on the incident's
// channel; apps/realtime relays it to the pages that have the incident open.
//
// After the commit, never before: published first, a transaction that then failed would show
// everyone a row that does not exist. Never part of the write's success either: the row is
// saved, and pages refetch on reconnect and focus, so a lost message only delays a page.
// That is why publishing swallows every error, and does not wait for a Redis that is down.
import {
  type AgentsChanged,
  INCIDENT_CHANNELS,
  incidentChannel,
  parseChannelMessage,
  type RowEntity,
  type RowEvent,
  type SuggestionsChanged,
} from "@incidex/shared";
import { newSubscriberConnection, usableRedis } from "../redis";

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
    const redis = await usableRedis();
    if (!redis) return;
    const event = { workspaceId, incidentId, entity, ...change };
    // JSON turns the row's Dates into ISO strings, which is what pages hold.
    await redis.publish(incidentChannel(incidentId), JSON.stringify(event));
  } catch (error) {
    console.error(`Could not publish a ${entity} event:`, error);
  }
}

/**
 * Tells pages with this incident open that its suggestions changed (step 5.5): its embedding
 * was stored, or a fix was marked used. They fetch them again. Never throws.
 */
export async function publishSuggestionsChanged(
  workspaceId: string,
  incidentId: string,
): Promise<void> {
  try {
    const redis = await usableRedis();
    if (!redis) return;
    const hint: SuggestionsChanged = {
      type: "suggestions",
      workspaceId,
      incidentId,
    };
    await redis.publish(incidentChannel(incidentId), JSON.stringify(hint));
  } catch (error) {
    console.error("Could not publish a suggestions hint:", error);
  }
}

export interface IncidentSubscription {
  stop(): Promise<void>;
}

/**
 * Listens to every incident's channel (apps/realtime). `onRow` gets a row event and the
 * message as it was published, to pass on unchanged; `onAgents` an agent presence hint (4.6);
 * `onSuggestions` a suggestions hint (5.5), also passed on unchanged.
 * `onResync` is called after the connection came back from a drop: messages published
 * meanwhile are lost, so pages must refetch. Resolves once the subscription is in place.
 */
export async function subscribeIncidentEvents(handlers: {
  onRow: (event: RowEvent, message: string) => void;
  onAgents: (hint: AgentsChanged) => void;
  /** The incident's suggestions changed (5.5): pass the message on to its pages. */
  onSuggestions: (hint: SuggestionsChanged, message: string) => void;
  onResync: () => void;
}): Promise<IncidentSubscription> {
  const subscriber = newSubscriberConnection();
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
    const event = parseChannelMessage(message);
    // Only core publishes here, but a bad message must not reach pages either way.
    if (!event) return;
    if ("op" in event) handlers.onRow(event, message);
    else if (event.type === "agents") handlers.onAgents(event);
    else handlers.onSuggestions(event, message);
  });
  await subscriber.psubscribe(INCIDENT_CHANNELS);
  return {
    async stop() {
      stopping = true;
      await subscriber.quit().catch(() => subscriber.disconnect());
    },
  };
}
