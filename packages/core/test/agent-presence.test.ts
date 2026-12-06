// Agent presence (step 4.6): which agents made a call about an incident in the last minute,
// kept in Redis, with a hint on the incident's channel when one appears. Real Redis.
import type { AgentsChanged } from "@incidex/shared";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
  vi,
} from "vitest";
import type { Actor } from "../src/actor";
import {
  AGENT_PRESENCE_MS,
  listActiveAgents,
  recordAgentActivity,
} from "../src/agent-presence/service";
import {
  type IncidentSubscription,
  subscribeIncidentEvents,
} from "../src/events/service";
import { createIncident } from "../src/incidents/service";
import { closeRedis, usableRedis } from "../src/redis";
import { deleteAgent, makeAgent, makeUser, makeWorkspace } from "./helpers";

let subscription: IncidentSubscription;
const hints: AgentsChanged[] = [];
let admin: Actor;
let ana: Awaited<ReturnType<typeof makeUser>>;
let workspace: { id: string; slug: string };

beforeAll(async () => {
  subscription = await subscribeIncidentEvents({
    onRow: () => {},
    onAgents: (hint) => hints.push(hint),
    onSuggestions: () => {},
    onResync: () => {},
  });
  ana = await makeUser("Ana");
  ({ actor: admin, workspace } = await makeWorkspace(ana));
});

afterAll(async () => {
  await subscription.stop();
  await closeRedis();
});

afterEach(() => vi.restoreAllMocks());

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function newIncident() {
  return (await createIncident(admin, { title: "Live", severity: "SEV2" })).id;
}

const hintsFor = (incidentId: string) =>
  hints.filter((hint) => hint.incidentId === incidentId);

async function waitForHints(incidentId: string, count: number) {
  const deadline = Date.now() + 5_000;
  while (hintsFor(incidentId).length < count) {
    if (Date.now() > deadline) throw new Error(`expected ${count} hints`);
    await sleep(10);
  }
}

describe("recording", () => {
  test("an agent's call lists it on that incident, by name, for a minute", async () => {
    const incidentId = await newIncident();
    const { actor } = await makeAgent(workspace, ana.id, "Claude Code");
    await recordAgentActivity(actor, incidentId);
    const [listed, ...rest] = await listActiveAgents(workspace.id, incidentId);
    expect(rest).toEqual([]);
    expect(listed).toMatchObject({ id: actor.id, name: "Claude Code" });
    expect(listed?.expiresInMs).toBeGreaterThan(AGENT_PRESENCE_MS - 2_000);
    expect(listed?.expiresInMs).toBeLessThanOrEqual(AGENT_PRESENCE_MS);
  });

  test("people are present through their own connection: recording them does nothing", async () => {
    const incidentId = await newIncident();
    await recordAgentActivity(admin, incidentId);
    expect(await listActiveAgents(workspace.id, incidentId)).toEqual([]);
    // Not even a hint (the list above would drop a person by name anyway).
    const { actor } = await makeAgent(workspace, ana.id);
    await recordAgentActivity(actor, incidentId);
    await waitForHints(incidentId, 1);
    await sleep(100);
    expect(hintsFor(incidentId)).toHaveLength(1);
  });

  test("the hint goes out when an agent appears, not on every call", async () => {
    const incidentId = await newIncident();
    const { actor } = await makeAgent(workspace, ana.id);
    for (let i = 0; i < 5; i++) await recordAgentActivity(actor, incidentId);
    await waitForHints(incidentId, 1);
    await sleep(100);
    expect(hintsFor(incidentId)).toEqual([
      { type: "agents", workspaceId: workspace.id, incidentId },
    ]);
  });

  test("an agent drops out when its time is up, and appearing again sends a new hint", async () => {
    const incidentId = await newIncident();
    const { actor } = await makeAgent(workspace, ana.id);
    await recordAgentActivity(actor, incidentId, { ttlMs: 300 });
    await sleep(400);
    expect(await listActiveAgents(workspace.id, incidentId)).toEqual([]);
    await recordAgentActivity(actor, incidentId, { ttlMs: 300 });
    await waitForHints(incidentId, 2);
  });

  test("a call before the time is up extends it", async () => {
    const incidentId = await newIncident();
    const { actor } = await makeAgent(workspace, ana.id);
    await recordAgentActivity(actor, incidentId, { ttlMs: 400 });
    await sleep(250);
    await recordAgentActivity(actor, incidentId, { ttlMs: 400 });
    await sleep(250);
    expect(await listActiveAgents(workspace.id, incidentId)).toHaveLength(1);
  });

  test("several agents are listed by name; a deleted agent drops out", async () => {
    const incidentId = await newIncident();
    const zed = await makeAgent(workspace, ana.id, "Zed bot");
    const able = await makeAgent(workspace, ana.id, "Able bot");
    await recordAgentActivity(zed.actor, incidentId);
    await recordAgentActivity(able.actor, incidentId);
    const names = async () =>
      (await listActiveAgents(workspace.id, incidentId)).map((a) => a.name);
    expect(await names()).toEqual(["Able bot", "Zed bot"]);
    await deleteAgent(zed.agent.id);
    expect(await names()).toEqual(["Able bot"]);
  });
});

describe("other workspaces", () => {
  test("an agent naming another workspace's incident is never listed there", async () => {
    const otherIncident = await newIncident();
    const bo = await makeUser("Bo");
    const other = await makeWorkspace(bo);
    const { actor: outsider } = await makeAgent(
      other.workspace,
      bo.id,
      "Outsider",
    );
    await recordAgentActivity(outsider, otherIncident);
    expect(await listActiveAgents(workspace.id, otherIncident)).toEqual([]);
    // Two walls, each checked alone. It is written only under its own workspace's key...
    const redis = await usableRedis();
    expect(await redis?.keys(`presence:agents:*${otherIncident}`)).toEqual([
      `presence:agents:${other.workspace.id}:${otherIncident}`,
    ]);
    // ...and even placed under this workspace's key, it would have no name here.
    await redis?.zadd(
      `presence:agents:${workspace.id}:${otherIncident}`,
      Date.now() + 60_000,
      outsider.id,
    );
    expect(await listActiveAgents(workspace.id, otherIncident)).toEqual([]);
    // Its hint names its own workspace, so the realtime server looks for a document that
    // cannot exist (that workspace has no such incident).
    await waitForHints(otherIncident, 1);
    expect(hintsFor(otherIncident)[0]?.workspaceId).toBe(other.workspace.id);
  });
});

describe("when Redis is down", () => {
  test("recording does nothing and never throws; listing throws, so the caller keeps its list", async () => {
    const incidentId = await newIncident();
    const { actor } = await makeAgent(workspace, ana.id);
    vi.stubEnv("REDIS_URL", "redis://127.0.0.1:1");
    vi.resetModules();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const presence = await import("../src/agent-presence/service");
    const redis = await import("../src/redis");
    try {
      await expect(
        presence.recordAgentActivity(actor, incidentId),
      ).resolves.toBeUndefined();
      await expect(
        presence.listActiveAgents(workspace.id, incidentId),
      ).rejects.toThrow("Redis is unreachable");
    } finally {
      await redis.closeRedis();
      vi.unstubAllEnvs();
    }
  });
});
