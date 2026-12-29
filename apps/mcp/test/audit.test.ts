// The audit log (step 7.2): every way an agent can call leaves an entry.
import { randomUUIDv7 } from "node:crypto";
import {
  type Actor,
  authenticateAgentToken,
  createAgentToken,
  listAuditLog,
} from "@incidex/core";
import { makeAgent, makeUser, makeWorkspace } from "@incidex/core/testing";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { beforeEach, expect, test } from "vitest";
import { TokenBucketLimiter } from "../src/rate-limit";
import { createServer } from "../src/server";

let admin: Actor;
let token: string;

beforeEach(async () => {
  const ana = await makeUser("Ana");
  const made = await makeWorkspace(ana);
  admin = made.actor;
  const { agent } = await makeAgent(made.workspace, ana.id, "Claude Code");
  ({ token } = await createAgentToken(admin, {
    agentId: agent.id,
    scope: "read_write",
  }));
});

async function connect(capacity = 10_000) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1.0.0" });
  await createServer({
    getCaller: () => authenticateAgentToken(token),
    limiter: new TokenBucketLimiter({ capacity }),
  }).connect(serverSide);
  await client.connect(clientSide);
  return client;
}

/** Oldest first. */
const entries = async () => (await listAuditLog(admin)).items.toReversed();

test("the scenario run: every tool call is there, in order, with what it was about", async () => {
  const client = await connect();
  const idempotencyKey = () => `key-${randomUUIDv7()}`;
  const run = async (name: string, args: Record<string, unknown>) => {
    const { content, isError } = await client.callTool({
      name,
      arguments: args,
    });
    const [block] = content;
    const text = block?.type === "text" ? block.text : "";
    expect(isError ?? false, text).toBe(false);
    return JSON.parse(text);
  };
  await run("list_incidents", {});
  const { id: incidentId } = await run("create_incident", {
    title: "Tests fail",
    severity: "SEV3",
    idempotencyKey: idempotencyKey(),
  });
  await run("search_solutions", { q: "tests fail" });
  await run("search_similar_incidents", { q: "tests fail" });
  const event = {
    incidentId,
    eventType: "detection",
    body: "failed with DB_PASSWORD=hunter2hunter2",
    idempotencyKey: idempotencyKey(),
  };
  await run("add_timeline_event", event);
  await run("add_timeline_event", event);
  await run("add_finding", {
    incidentId,
    kind: "root_cause",
    statement: "Off by one",
    confidence: "high",
    idempotencyKey: idempotencyKey(),
  });
  await run("add_action_item", {
    incidentId,
    title: "Add a test",
    idempotencyKey: idempotencyKey(),
  });
  await run("record_solution", {
    incidentId,
    title: "Fix the pager",
    symptoms: "Tests fail",
    fix: "Start at zero",
    idempotencyKey: idempotencyKey(),
  });
  await run("update_status", {
    incidentId,
    status: "resolved",
    reason: "Tests pass.",
    idempotencyKey: idempotencyKey(),
  });
  await run("get_incident", { incidentId });

  const log = await entries();
  expect(log.map((entry) => [entry.name, entry.outcome])).toEqual([
    ["list_incidents", "ok"],
    ["create_incident", "ok"],
    ["search_solutions", "ok"],
    ["search_similar_incidents", "ok"],
    ["add_timeline_event", "ok"],
    ["add_timeline_event", "replayed"],
    ["add_finding", "ok"],
    ["add_action_item", "ok"],
    ["record_solution", "ok"],
    ["update_status", "ok"],
    ["get_incident", "ok"],
  ]);
  expect(log[1]).toMatchObject({ incidentId, incidentTitle: "Tests fail" });
  expect(log[0]?.incidentId).toBeNull();
  expect(JSON.stringify(log)).not.toContain("hunter2");
});

test("failed calls too: wrong arguments, and an incident that is not there", async () => {
  const client = await connect();
  await client.callTool({ name: "get_incident", arguments: { id: 7 } });
  const incidentId = randomUUIDv7();
  await client.callTool({ name: "get_incident", arguments: { incidentId } });
  expect(await entries()).toMatchObject([
    { outcome: "error", input: { id: 7 }, incidentId: null },
    {
      outcome: "error",
      input: { incidentId },
      error: "Incident not found",
      incidentId: null,
    },
  ]);
});

test("resources and prompts", async () => {
  const client = await connect();
  await client.listResources();
  const uri = `incident://${randomUUIDv7()}`;
  await client.readResource({ uri }).catch(() => {});
  await client.getPrompt({ name: "investigate_incident", arguments: {} });
  expect(await entries()).toMatchObject([
    { kind: "resource", name: "list", outcome: "ok" },
    { kind: "resource", name: "incident", outcome: "error", input: { uri } },
    { kind: "prompt", name: "investigate_incident", outcome: "ok" },
  ]);
});

test("a loop over the limit leaves one entry, not one per call", async () => {
  const client = await connect(1);
  for (let i = 0; i < 6; i++) {
    await client.callTool({ name: "list_incidents", arguments: {} });
  }
  expect((await entries()).map((entry) => entry.outcome)).toEqual([
    "ok",
    "limited",
  ]);
});
