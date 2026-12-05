// Agent presence (step 4.6): which MCP calls show the agent on an incident's page.
import { randomUUIDv7 } from "node:crypto";
import {
  type Actor,
  authenticateAgentToken,
  closeRedis,
  createAgentToken,
  createIncident,
  listActiveAgents,
} from "@incidex/core";
import { makeAgent, makeUser, makeWorkspace } from "@incidex/core/testing";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { TokenBucketLimiter } from "../src/rate-limit";
import { createServer } from "../src/server";

let admin: Actor;
let workspace: { id: string; slug: string };
let agentId: string;
let client: Client;

beforeAll(async () => {
  const ana = await makeUser("Ana");
  ({ workspace, actor: admin } = await makeWorkspace(ana));
  agentId = (await makeAgent(workspace, ana.id, "Claude Code")).agent.id;
  const { token } = await createAgentToken(admin, {
    agentId,
    scope: "read_write",
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test", version: "1.0.0" });
  await createServer({
    getCaller: () => authenticateAgentToken(token),
    limiter: new TokenBucketLimiter({ capacity: 10_000 }),
  }).connect(serverSide);
  await client.connect(clientSide);
});

afterAll(() => closeRedis());

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function newIncident() {
  return (await createIncident(admin, { title: "Live", severity: "SEV2" })).id;
}

/** The agents listed on an incident, once presence (recorded after the call) has landed. */
async function listedOn(incidentId: string, expectSome: boolean) {
  const deadline = Date.now() + (expectSome ? 3_000 : 300);
  let names: string[] = [];
  while (Date.now() < deadline) {
    names = (await listActiveAgents(workspace.id, incidentId)).map(
      (agent) => agent.name,
    );
    if (expectSome && names.length > 0) break;
    await sleep(25);
  }
  return names;
}

async function callTool(name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });
  return result.isError ?? false;
}

describe("calls that show the agent", () => {
  test("a read about the incident", async () => {
    const incidentId = await newIncident();
    expect(await callTool("get_incident", { incidentId })).toBe(false);
    expect(await listedOn(incidentId, true)).toEqual(["Claude Code"]);
  });

  test("a write to the incident", async () => {
    const incidentId = await newIncident();
    const isError = await callTool("add_timeline_event", {
      incidentId,
      eventType: "detection",
      body: "Error rate at 20%.",
      idempotencyKey: `key-${randomUUIDv7()}`,
    });
    expect(isError).toBe(false);
    expect(await listedOn(incidentId, true)).toEqual(["Claude Code"]);
  });

  test("opening an incident shows the agent on the new one", async () => {
    const result = await client.callTool({
      name: "create_incident",
      arguments: {
        title: "Opened by an agent",
        severity: "SEV3",
        idempotencyKey: `key-${randomUUIDv7()}`,
      },
    });
    const [block] = result.content as { type: string; text: string }[];
    const { id } = JSON.parse(block?.text ?? "{}");
    expect(await listedOn(id, true)).toEqual(["Claude Code"]);
  });

  test("reading the incident as a resource", async () => {
    const incidentId = await newIncident();
    await client.readResource({ uri: `incident://${incidentId}` });
    expect(await listedOn(incidentId, true)).toEqual(["Claude Code"]);
  });
});

describe("calls that do not", () => {
  test("a call that fails shows the agent nowhere", async () => {
    const incidentId = await newIncident();
    // Invalid arguments: refused before any work.
    expect(
      await callTool("add_timeline_event", { incidentId, body: "no type" }),
    ).toBe(true);
    expect(await listedOn(incidentId, false)).toEqual([]);
  });

  test("another workspace's incident is NotFound, and the agent is listed nowhere", async () => {
    const bo = await makeUser("Bo");
    const other = await makeWorkspace(bo);
    const { id: foreign } = await createIncident(other.actor, {
      title: "Not yours",
      severity: "SEV2",
    });
    expect(await callTool("get_incident", { incidentId: foreign })).toBe(true);
    expect(await listedOn(foreign, false)).toEqual([]);
    expect(await listActiveAgents(other.workspace.id, foreign)).toEqual([]);
  });

  test("a prompt naming the incident is the person's request, not the agent's work", async () => {
    const incidentId = await newIncident();
    await client.getPrompt({
      name: "investigate_incident",
      arguments: { incident: incidentId },
    });
    expect(await listedOn(incidentId, false)).toEqual([]);
  });
});
