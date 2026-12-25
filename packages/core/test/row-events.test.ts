// Live row events (step 4.5): core publishes each committed write to Redis, on the incident's
// channel, with the row as it was committed. Real Redis from Docker Compose, as in production.
import { randomUUIDv7 } from "node:crypto";
import type { RowEvent } from "@incidex/shared";
import { Redis } from "ioredis";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
  vi,
} from "vitest";
import {
  createActionItem,
  deleteActionItem,
  setActionItemDone,
  updateActionItem,
} from "../src/action-items/service";
import type { Actor } from "../src/actor";
import {
  authenticateAgentToken,
  createAgentToken,
} from "../src/agents/service";
import { NotFound, ValidationFailed } from "../src/errors";
import {
  type IncidentSubscription,
  subscribeIncidentEvents,
} from "../src/events/service";
import {
  addFinding,
  deleteFinding,
  updateFinding,
} from "../src/findings/service";
import {
  createIncident,
  deleteIncident,
  updateIncident,
} from "../src/incidents/service";
import { closeRedis } from "../src/redis";
import {
  deleteSolution,
  recordSolution,
  updateSolution,
} from "../src/solutions/service";
import {
  addTimelineEvent,
  deleteTimelineEvent,
  updateTimelineEvent,
} from "../src/timeline-events/service";
import { makeAgent, makeUser, makeWorkspace } from "./helpers";

let subscription: IncidentSubscription;
const received: { event: RowEvent; message: string }[] = [];
let admin: Actor;
let ana: { id: string };
let workspace: { id: string; slug: string };

beforeAll(async () => {
  subscription = await subscribeIncidentEvents({
    onRow: (event, message) => received.push({ event, message }),
    onAgents: () => {},
    onSuggestions: () => {},
    onResync: () => {},
  });
  ana = await makeUser("Ana");
  ({ actor: admin, workspace } = await makeWorkspace(
    ana as Awaited<ReturnType<typeof makeUser>>,
  ));
});

afterAll(async () => {
  await subscription.stop();
  await closeRedis();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The events received so far for one incident, in order. */
const eventsFor = (incidentId: string) =>
  received.filter(({ event }) => event.incidentId === incidentId);

async function waitForEvents(incidentId: string, count: number) {
  const deadline = Date.now() + 5_000;
  while (eventsFor(incidentId).length < count) {
    if (Date.now() > deadline) {
      throw new Error(
        `expected ${count} events, got ${eventsFor(incidentId).length}`,
      );
    }
    await sleep(10);
  }
  return eventsFor(incidentId).map(({ event }) => event);
}

/** A row as a page receives it: dates as ISO strings. */
const asJson = (row: unknown) => JSON.parse(JSON.stringify(row));

async function newIncident() {
  const incident = await createIncident(admin, {
    title: `Live ${randomUUIDv7().slice(-6)}`,
    severity: "SEV2",
  });
  await waitForEvents(incident.id, 1);
  received.splice(0);
  return incident;
}

describe("timeline events", () => {
  test("adding publishes the committed row on the incident's channel", async () => {
    const { id: incidentId } = await newIncident();
    const event = await addTimelineEvent(admin, {
      incidentId,
      eventType: "detection",
      body: "Error rate at 20%.",
    });
    const [published] = await waitForEvents(incidentId, 1);
    expect(published).toEqual({
      workspaceId: workspace.id,
      incidentId,
      entity: "timelineEvent",
      op: "upsert",
      row: asJson(event),
    });
  });

  test("editing publishes the newer row; deleting publishes its id", async () => {
    const { id: incidentId } = await newIncident();
    const added = await addTimelineEvent(admin, {
      incidentId,
      eventType: "action",
      body: "Rolled back.",
    });
    const edited = await updateTimelineEvent(admin, {
      timelineEventId: added.id,
      body: "Rolled back to v41.",
    });
    await deleteTimelineEvent(admin, { timelineEventId: added.id });
    const [, update, removal] = await waitForEvents(incidentId, 3);
    expect(update).toMatchObject({ op: "upsert", row: asJson(edited) });
    expect(
      Date.parse((update as { row: { updatedAt: string } }).row.updatedAt),
    ).toBeGreaterThanOrEqual(added.updatedAt.getTime());
    expect(removal).toEqual({
      workspaceId: workspace.id,
      incidentId,
      entity: "timelineEvent",
      op: "delete",
      id: added.id,
    });
  });

  test("a failed write publishes nothing", async () => {
    const { id: incidentId } = await newIncident();
    await expect(
      addTimelineEvent(admin, {
        incidentId,
        eventType: "detection",
        body: "",
      }),
    ).rejects.toThrow(ValidationFailed);
    await expect(
      updateTimelineEvent(admin, {
        timelineEventId: randomUUIDv7(),
        body: "Nothing to edit.",
      }),
    ).rejects.toThrow(NotFound);
    // A marker after the failures: once it arrives, anything they published would have too.
    await addTimelineEvent(admin, {
      incidentId,
      eventType: "detection",
      body: "marker",
    });
    const events = await waitForEvents(incidentId, 1);
    await sleep(100);
    expect(eventsFor(incidentId)).toHaveLength(1);
    expect(events[0]).toMatchObject({ row: { body: "marker" } });
  });
});

describe("incidents", () => {
  test("a status change publishes the incident and its new timeline event, once", async () => {
    const { id: incidentId } = await newIncident();
    const updated = await updateIncident(admin, {
      incidentId,
      status: "mitigated",
    });
    const events = await waitForEvents(incidentId, 2);
    expect(events[0]).toMatchObject({
      entity: "incident",
      op: "upsert",
      row: asJson(updated),
    });
    expect(events[1]).toMatchObject({
      entity: "timelineEvent",
      op: "upsert",
      row: { body: "Status changed from investigating to mitigated." },
    });
  });

  test("an idempotent replay announces the incident again but not a second status event", async () => {
    const { id: incidentId } = await newIncident();
    const { agent } = await makeAgent(workspace, ana.id, "Claude Code");
    const { token } = await createAgentToken(admin, {
      agentId: agent.id,
      scope: "read_write",
    });
    const { actor, tokenId } = await authenticateAgentToken(token);
    const key = `replay-${randomUUIDv7()}`;
    const call = () =>
      updateIncident(
        actor,
        { incidentId, status: "mitigated" },
        { tokenId, key },
      );
    await call();
    await waitForEvents(incidentId, 2);
    await call();
    await waitForEvents(incidentId, 3);
    await sleep(100);
    const entities = eventsFor(incidentId).map(({ event }) => event.entity);
    expect(entities).toEqual(["incident", "timelineEvent", "incident"]);
  });
});

describe("findings and action items", () => {
  test("every write publishes", async () => {
    const { id: incidentId } = await newIncident();
    const finding = await addFinding(admin, {
      incidentId,
      kind: "hypothesis",
      statement: "The pool is too small.",
      confidence: "medium",
    });
    await updateFinding(admin, { findingId: finding.id, confidence: "high" });
    await deleteFinding(admin, { findingId: finding.id });
    const item = await createActionItem(admin, {
      incidentId,
      title: "Raise the pool limit",
    });
    await updateActionItem(admin, {
      actionItemId: item.id,
      title: "Raise the pool limit to 50",
    });
    await setActionItemDone(admin, { actionItemId: item.id, done: true });
    await deleteActionItem(admin, { actionItemId: item.id });
    const events = await waitForEvents(incidentId, 7);
    expect(events.map((e) => [e.entity, e.op])).toEqual([
      ["finding", "upsert"],
      ["finding", "upsert"],
      ["finding", "delete"],
      ["actionItem", "upsert"],
      ["actionItem", "upsert"],
      ["actionItem", "upsert"],
      ["actionItem", "delete"],
    ]);
    expect(events[5]).toMatchObject({ row: { id: item.id } });
    const done = events[5];
    expect(done?.op === "upsert" && done.row.doneAt).toBeTruthy();
  });
});

describe("solutions", () => {
  const solution = (incidentId?: string) => ({
    incidentId,
    title: "Pool too small",
    symptoms: "remaining connection slots are reserved",
    fix: "DB_POOL_SIZE=50",
  });

  test("on the linked incident's channel; a move tells both incidents; an unlinked one tells none", async () => {
    const { id: first } = await newIncident();
    const { id: second } = await newIncident();
    const recorded = await recordSolution(admin, solution(first));
    const [upsert] = await waitForEvents(first, 1);
    expect(upsert).toMatchObject({
      entity: "solution",
      op: "upsert",
      row: asJson(recorded),
    });

    // Moved: the first incident's page drops it, the second one's shows it.
    await updateSolution(admin, {
      solutionId: recorded.id,
      incidentId: second,
    });
    const [left] = (await waitForEvents(first, 2)).slice(1);
    expect(left).toMatchObject({ op: "delete", id: recorded.id });
    const [arrived] = await waitForEvents(second, 1);
    expect(arrived).toMatchObject({ op: "upsert", row: { id: recorded.id } });

    // Unlinked: the second incident's page drops it; nobody gets the row.
    await updateSolution(admin, { solutionId: recorded.id, incidentId: null });
    const [unlinked] = (await waitForEvents(second, 2)).slice(1);
    expect(unlinked).toMatchObject({ op: "delete", id: recorded.id });

    const before = received.length;
    const free = await recordSolution(admin, solution());
    await updateSolution(admin, { solutionId: free.id, fix: "Restart" });
    await deleteSolution(admin, { solutionId: free.id });
    await sleep(200);
    expect(received.length).toBe(before);
  });

  test("an edit and a delete on the incident's channel", async () => {
    const { id: incidentId } = await newIncident();
    const recorded = await recordSolution(admin, solution(incidentId));
    await updateSolution(admin, { solutionId: recorded.id, fix: "Pool 60" });
    await deleteSolution(admin, { solutionId: recorded.id });
    const events = await waitForEvents(incidentId, 3);
    expect(events.map((e) => e.op)).toEqual(["upsert", "upsert", "delete"]);
    expect(events[1]).toMatchObject({ row: { fix: "Pool 60" } });
  });
});

describe("when a publish fails", () => {
  test("Redis up but the publish times out: the write still succeeds, and the failure is logged", async () => {
    const { id: incidentId } = await newIncident();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(Redis.prototype, "publish").mockRejectedValue(
      new Error("Command timed out"),
    );
    const event = await addTimelineEvent(admin, {
      incidentId,
      eventType: "detection",
      body: "Saved anyway.",
    });
    expect(event.body).toBe("Saved anyway.");
    expect(String(errors.mock.calls[0]?.[0])).toContain(
      "Could not publish a timelineEvent event",
    );
  });
});

describe("when Redis is down", () => {
  test("writes still succeed, without waiting, and the outage is logged once", async () => {
    const { id: incidentId } = await newIncident();
    // Fresh copies of core's modules, pointed at a port nothing listens on.
    vi.stubEnv("REDIS_URL", "redis://127.0.0.1:1");
    vi.resetModules();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const timeline = await import("../src/timeline-events/service");
    const redis = await import("../src/redis");
    try {
      const started = Date.now();
      const first = await timeline.addTimelineEvent(admin, {
        incidentId,
        eventType: "detection",
        body: "Saved without Redis.",
      });
      await timeline.addTimelineEvent(admin, {
        incidentId,
        eventType: "detection",
        body: "Also saved.",
      });
      expect(Date.now() - started).toBeLessThan(1_500);
      expect(first.body).toBe("Saved without Redis.");
      const warnings = errors.mock.calls.filter((call) =>
        String(call[0]).includes("Redis is unreachable"),
      );
      expect(warnings).toHaveLength(1);
    } finally {
      await redis.closeRedis();
      vi.unstubAllEnvs();
    }
  });
});

test("a deleted incident tells the pages that have it open", async () => {
  const { id } = await createIncident(admin, {
    title: "Opened twice",
    severity: "SEV4",
  });
  await waitForEvents(id, 1);
  await deleteIncident(admin, { incidentId: id });
  await waitForEvents(id, 2);
  expect(eventsFor(id)[1]?.event).toMatchObject({
    entity: "incident",
    op: "delete",
    id,
  });
});
