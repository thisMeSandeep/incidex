// Timeline events with ids chosen by the browser (step 4.7): sending the same event again
// (a lost answer, an offline outbox replayed) must never add it twice.
import { randomUUIDv7 } from "node:crypto";
import { timelineEvents } from "@incidex/db";
import { uuidv7 } from "@incidex/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { Actor } from "../src/actor";
import { getDb } from "../src/db";
import { Conflict, ValidationFailed } from "../src/errors";
import {
  type IncidentSubscription,
  subscribeIncidentEvents,
} from "../src/events/service";
import { createIncident } from "../src/incidents/service";
import { closeRedis } from "../src/redis";
import { addTimelineEvent } from "../src/timeline-events/service";
import { addMember, makeUser, makeWorkspace } from "./helpers";

let ana: Actor;
let bo: Actor;
let incidentId: string;
let workspace: { id: string; slug: string };
let subscription: IncidentSubscription;
const published: string[] = [];

beforeAll(async () => {
  const user = await makeUser("Ana");
  ({ actor: ana, workspace } = await makeWorkspace(user));
  bo = (await addMember(workspace, "Bo", "responder")).actor;
  incidentId = (await createIncident(ana, { title: "Live", severity: "SEV2" }))
    .id;
  subscription = await subscribeIncidentEvents({
    onRow: (event) => {
      if (event.op === "upsert") published.push(event.row.id);
    },
    onAgents: () => {},
    onSuggestions: () => {},
    onResync: () => {},
  });
});

afterAll(async () => {
  await subscription.stop();
  await closeRedis();
});

const rowsWithId = async (id: string) =>
  getDb().select().from(timelineEvents).where(eq(timelineEvents.id, id));

const event = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  incidentId,
  eventType: "action",
  body: "Rolled back.",
  occurredAt: "2026-12-05T10:00:00Z",
  ...extra,
});

describe("an id chosen by the browser", () => {
  test("is the saved event's id", async () => {
    const id = uuidv7();
    const saved = await addTimelineEvent(ana, event(id));
    expect(saved.id).toBe(id);
  });

  test("sent again (the answer was lost): the saved event comes back, still one row, announced once", async () => {
    const id = uuidv7();
    const first = await addTimelineEvent(ana, event(id));
    const again = await addTimelineEvent(ana, event(id));
    expect(again).toEqual(first);
    expect(await rowsWithId(id)).toHaveLength(1);
    await new Promise((done) => setTimeout(done, 200));
    expect(published.filter((p) => p === id)).toHaveLength(1);
  });

  test("sent twice at the same moment: one row, both calls succeed", async () => {
    const id = uuidv7();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => addTimelineEvent(ana, event(id))),
    );
    expect(new Set(results.map((r) => r.id))).toEqual(new Set([id]));
    expect(await rowsWithId(id)).toHaveLength(1);
  });

  test("a repeat with other text keeps what was saved first", async () => {
    const id = uuidv7();
    await addTimelineEvent(ana, event(id));
    const again = await addTimelineEvent(ana, event(id, { body: "Changed" }));
    expect(again.body).toBe("Rolled back.");
  });

  test("another person's id is refused, and their event is untouched", async () => {
    const id = uuidv7();
    await addTimelineEvent(ana, event(id));
    await expect(
      addTimelineEvent(bo, event(id, { body: "Bo's" })),
    ).rejects.toThrow(Conflict);
    const [row] = await rowsWithId(id);
    expect(row?.body).toBe("Rolled back.");
  });

  test("the same id on another incident is refused", async () => {
    const id = uuidv7();
    await addTimelineEvent(ana, event(id));
    const { id: other } = await createIncident(ana, {
      title: "Other",
      severity: "SEV3",
    });
    await expect(
      addTimelineEvent(ana, event(id, { incidentId: other })),
    ).rejects.toThrow(Conflict);
  });

  test("another workspace's id is refused without saying what is there", async () => {
    const id = uuidv7();
    await addTimelineEvent(ana, event(id));
    const stranger = await makeWorkspace(await makeUser("Cy"));
    const { id: theirs } = await createIncident(stranger.actor, {
      title: "Theirs",
      severity: "SEV3",
    });
    const error = await addTimelineEvent(
      stranger.actor,
      event(id, { incidentId: theirs }),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Conflict);
    expect(String((error as Error).message)).not.toContain("Rolled back");
  });

  test("not a UUID: refused", async () => {
    await expect(addTimelineEvent(ana, event("not-an-id"))).rejects.toThrow(
      ValidationFailed,
    );
  });

  test("without an id, the server still chooses one", async () => {
    const { id: _ignored, ...withoutId } = event(randomUUIDv7());
    const saved = await addTimelineEvent(ana, withoutId);
    expect(saved.id).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("uuidv7", () => {
  test("is a version 7 UUID that starts with the time", () => {
    const id = uuidv7(Date.UTC(2026, 11, 5));
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(Number.parseInt(id.replace(/-/g, "").slice(0, 12), 16)).toBe(
      Date.UTC(2026, 11, 5),
    );
    expect(uuidv7()).not.toBe(uuidv7());
  });

  test("later ids sort after earlier ones", () => {
    expect(uuidv7(1_000) < uuidv7(2_000)).toBe(true);
  });
});
