// The overview page's reads (step U.4): which incident leads, what waits for whom, recent
// activity, and that nothing of another workspace shows up.
import { incidents, timelineEvents } from "@incidex/db";
import type { IncidentStatus, Severity } from "@incidex/shared";
import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  createActionItem,
  setActionItemDone,
} from "../src/action-items/service";
import type { Actor } from "../src/actor";
import { recordAgentActivity } from "../src/agent-presence/service";
import { getDb } from "../src/db";
import { Conflict, Forbidden, NotFound } from "../src/errors";
import { addFinding } from "../src/findings/service";
import {
  createIncident,
  takeCommand,
  updateIncident,
} from "../src/incidents/service";
import { countOpenIncidents, overview } from "../src/overview/service";
import { suggestPostmortemSection } from "../src/postmortem-suggestions/service";
import { closeRedis } from "../src/redis";
import { recordSolution } from "../src/solutions/service";
import { addTimelineEvent } from "../src/timeline-events/service";
import { addMember, makeAgent, makeUser, makeWorkspace } from "./helpers";

afterAll(closeRedis);

async function setup() {
  const ana = await makeUser("Ana");
  const { actor: admin, workspace } = await makeWorkspace(ana);
  const { actor: responder } = await addMember(workspace, "Bo", "responder");
  const { actor: viewer } = await addMember(workspace, "Cy", "viewer");
  const { actor: agent } = await makeAgent(workspace, ana.id, "Claude");
  const open = async (
    title: string,
    severity: Severity = "SEV3",
    status?: IncidentStatus,
    actor: Actor = admin,
  ) => {
    const { id } = await createIncident(actor, { title, severity });
    if (status) await updateIncident(admin, { incidentId: id, status });
    return id;
  };
  return { ana, admin, responder, viewer, agent, workspace, open };
}

const titles = (rows: { title: string }[]) => rows.map((row) => row.title);

describe("the lead", () => {
  it("is the most severe open incident, then the newest; the others are counted", async () => {
    const { admin, open } = await setup();
    await open("newest", "SEV3");
    await open("older 2", "SEV2");
    await open("newer 2", "SEV2", "mitigated");
    await open("solved", "SEV1", "resolved");
    const { lead, open: count } = await overview(admin);
    expect(lead?.title).toBe("newer 2");
    expect(count).toBe(3);
    expect(await countOpenIncidents(admin)).toBe(3);
  });

  it("comes with its last events, who is working, and the best explanation", async () => {
    const { admin, agent, open } = await setup();
    const incidentId = await open("Checkout", "SEV1");
    for (let hour = 1; hour <= 5; hour++) {
      await addTimelineEvent(admin, {
        incidentId,
        eventType: "action",
        body: `${hour}h ago`,
        occurredAt: new Date(Date.now() - hour * 3_600_000).toISOString(),
      });
    }
    const find = (kind: string, confidence: string) =>
      addFinding(agent, {
        incidentId,
        kind,
        confidence,
        statement: `${confidence} ${kind}`,
      });
    const best = async () => (await overview(admin)).lead?.finding?.statement;
    expect(await best()).toBeUndefined();
    await find("hypothesis", "high");
    await find("hypothesis", "low");
    expect(await best()).toBe("high hypothesis");
    await find("root_cause", "low");
    expect(await best()).toBe("low root_cause");

    await recordAgentActivity(agent, incidentId);
    const { lead } = await overview(admin);
    expect(lead?.events.map((e) => e.text)).toEqual([
      "1h ago",
      "2h ago",
      "3h ago",
    ]);
    expect(lead?.workingAgents).toEqual(["Claude"]);
  });

  it("sends an excerpt, not a pasted log", async () => {
    const { admin } = await setup();
    await createIncident(admin, {
      title: "Long",
      severity: "SEV2",
      description: "x".repeat(5_000),
    });
    expect((await overview(admin)).lead?.excerpt).toHaveLength(240);
  });

  it("is missing when nothing is open, with the last ones resolved", async () => {
    const { admin, open } = await setup();
    expect(await overview(admin)).toEqual({
      open: 0,
      lead: undefined,
      resolved: [],
      waiting: {
        incidents: [],
        tasks: [],
        suggestions: [],
        approvals: [],
        total: 0,
      },
      activity: [],
    });
    const old = await open("long ago", "SEV1", "resolved");
    await getDb()
      .update(incidents)
      .set({
        startedAt: sql`now() - interval '41 days'`,
        resolvedAt: sql`now() - interval '40 days'`,
      })
      .where(eq(incidents.id, old));
    await open("today", "SEV4", "resolved");
    const quiet = await overview(admin);
    expect(quiet.lead).toBeUndefined();
    expect(titles(quiet.resolved)).toEqual(["today", "long ago"]);
  });
});

describe("takeCommand", () => {
  it("fills an empty seat; one of two at once wins, and the other is told who", async () => {
    const { admin, responder, open } = await setup();
    for (let round = 0; round < 5; round++) {
      const incidentId = await open(`round ${round}`);
      const results = await Promise.allSettled([
        takeCommand(admin, { incidentId }),
        takeCommand(responder, { incidentId }),
      ]);
      const won = results.find((r) => r.status === "fulfilled");
      const lost = results.find((r) => r.status === "rejected");
      const name = won?.value.commanderName;
      expect(["Ana", "Bo"]).toContain(name);
      expect(lost?.reason).toBeInstanceOf(Conflict);
      expect(lost?.reason.message).toBe(`${name} is already the commander.`);
    }
  });

  it("is fine twice, and refused for viewers, agents and other workspaces", async () => {
    const { admin, viewer, agent, open } = await setup();
    const incidentId = await open("one");
    await takeCommand(admin, { incidentId });
    const again = await takeCommand(admin, { incidentId });
    expect(again.commanderName).toBe("Ana");
    await expect(takeCommand(viewer, { incidentId })).rejects.toThrow(
      Forbidden,
    );
    await expect(takeCommand(agent, { incidentId })).rejects.toThrow(Forbidden);
    const other = await setup();
    await expect(takeCommand(other.admin, { incidentId })).rejects.toThrow(
      NotFound,
    );
  });
});

describe("what waits for a person", () => {
  const waitingForMe = async (actor: Actor) => (await overview(actor)).waiting;

  it("has the open incidents without a commander, worst first, but not the lead", async () => {
    const { admin, responder, viewer, agent, open } = await setup();
    await open("lead", "SEV1");
    await open("minor", "SEV4");
    await open("major", "SEV2");
    await open("solved", "SEV1", "resolved");
    const taken = await open("taken", "SEV2");
    await takeCommand(responder, { incidentId: taken });
    const { incidents: free, total } = await waitingForMe(admin);
    expect(titles(free)).toEqual(["major", "minor"]);
    expect(total).toBe(2);
    expect((await waitingForMe(viewer)).total).toBe(0);
    expect((await waitingForMe(agent)).total).toBe(0);
  });

  it("lists my open tasks on any incident, earliest due first, undated last", async () => {
    const { admin, responder, open } = await setup();
    const a = await open("a");
    const b = await open("b", "SEV3", "resolved");
    const add = (incidentId: string, title: string, dueDate?: string) =>
      createActionItem(responder, {
        incidentId,
        title,
        ownerId: admin.id,
        dueDate,
      });
    await add(a, "undated");
    await add(b, "later", "2027-02-01");
    await add(a, "sooner", "2026-12-01");
    const done = await add(a, "done", "2026-11-01");
    await setActionItemDone(admin, { actionItemId: done.id, done: true });
    await createActionItem(admin, { incidentId: a, title: "nobody's" });

    const waiting = await waitingForMe(admin);
    expect(waiting.tasks.map((t) => [t.title, t.incidentTitle])).toEqual([
      ["sooner", "a"],
      ["later", "b"],
      ["undated", "a"],
    ]);
    expect(waiting.total).toBe(3);
    expect((await waitingForMe(responder)).tasks).toEqual([]);
  });

  it("has one row per postmortem with undecided suggestions, not while it is reopened", async () => {
    const { admin, viewer, agent, open } = await setup();
    const incidentId = await open("db", "SEV2", "resolved");
    for (const section of ["summary", "rootCauses"]) {
      await suggestPostmortemSection(agent, {
        incidentId,
        section,
        text: "It broke.",
      });
    }
    expect((await waitingForMe(admin)).suggestions).toEqual([
      {
        incidentId,
        incidentTitle: "db",
        suggestions: 2,
        agentNames: ["Claude"],
      },
    ]);
    expect((await waitingForMe(viewer)).suggestions).toEqual([]);
    await updateIncident(admin, { incidentId, status: "investigating" });
    expect((await waitingForMe(admin)).suggestions).toEqual([]);
  });
});

describe("recentActivity", () => {
  it("folds a run by one author, and leaves the lead out", async () => {
    const { admin, responder, agent, open } = await setup();
    const lead = await open("Lead", "SEV1");
    await addTimelineEvent(admin, {
      incidentId: lead,
      eventType: "action",
      body: "shown with the lead",
    });
    const incidentId = await open("Checkout");
    const add = (actor: Actor, body: string) =>
      addTimelineEvent(actor, { incidentId, eventType: "action", body });
    await add(responder, "Paged the team.");
    for (let i = 1; i <= 12; i++) await add(admin, `line ${i}`);
    await addFinding(agent, {
      incidentId,
      kind: "hypothesis",
      statement: "The pool is full.",
      confidence: "low",
    });
    await recordSolution(admin, {
      title: "Raise the pool",
      symptoms: "Timeouts",
      fix: "DB_POOL_MAX=50",
    });

    const { activity: lines } = await overview(admin);
    expect(
      lines.map((l) => [l.kind, l.createdByName, l.text, l.earlier]),
    ).toEqual([
      ["solution", "Ana", "Raise the pool", 0],
      ["finding", "Claude", "The pool is full.", 0],
      ["event", "Ana", "line 12", 11],
      ["event", "Bo", "Paged the team.", 0],
      ["incident", "Ana", "", 0],
    ]);
    expect(lines[1]?.createdByType).toBe("agent");
    expect(lines[0]?.incidentId).toBeNull();
  });

  it("orders by when something was added, not when it happened", async () => {
    const { admin, open } = await setup();
    const incidentId = await open("one", "SEV3", "resolved");
    await addTimelineEvent(admin, {
      incidentId,
      eventType: "detection",
      body: "It began last week.",
      occurredAt: new Date(Date.now() - 7 * 86_400_000).toISOString(),
    });
    expect((await overview(admin)).activity[0]?.text).toBe(
      "It began last week.",
    );
  });
});

it("shows nothing of another workspace", async () => {
  const theirs = await setup();
  const incidentId = await theirs.open("secret", "SEV1");
  await createActionItem(theirs.admin, {
    incidentId,
    title: "secret task",
    ownerId: theirs.admin.id,
  });
  const mine = await setup();
  expect(await countOpenIncidents(mine.admin)).toBe(0);
  const { lead, activity } = await overview(mine.admin);
  expect(lead).toBeUndefined();
  expect(activity).toEqual([]);
  // Even for the same person, in their other workspace.
  const sameId = { ...theirs.admin, workspaceId: mine.workspace.id };
  expect((await overview(sameId)).waiting.tasks).toEqual([]);
});

it("reads a big workspace without an index of its own", async () => {
  const { admin, workspace } = await setup();
  const db = getDb();
  // Three busy years: 400 incidents, 20,000 events.
  await db.execute(sql`
    INSERT INTO incidents (id, workspace_id, title, severity, created_by_user_id, started_at, created_at)
    SELECT gen_random_uuid(), ${workspace.id}, 'i' || n, 'SEV3', ${admin.id}, now() - n * interval '2 days', now() - n * interval '2 days'
    FROM generate_series(1, 400) n`);
  await db.execute(sql`
    INSERT INTO timeline_events (id, workspace_id, incident_id, occurred_at, event_type, body, created_by_user_id, created_at)
    SELECT gen_random_uuid(), i.workspace_id, i.id, i.started_at, 'action', 'event ' || n, ${admin.id}, i.started_at + n * interval '1 minute'
    FROM incidents i, generate_series(1, 50) n WHERE i.workspace_id = ${workspace.id}`);
  expect(
    await db.$count(
      timelineEvents,
      eq(timelineEvents.workspaceId, workspace.id),
    ),
  ).toBe(20_000);
  await overview(admin);
  const start = performance.now();
  await overview(admin);
  const ms = performance.now() - start;
  expect(ms).toBeLessThan(500);
});
