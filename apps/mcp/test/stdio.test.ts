// The real server: a separate Bun process, talked to over its pipes as a coding agent would.
import { spawn } from "node:child_process";
import { randomUUIDv7 } from "node:crypto";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { createIncident } from "@incidex/core";
import {
  makeAgent,
  makeUser,
  makeWorkspace,
  testDatabaseUrl,
} from "@incidex/core/testing";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { describe, expect, test } from "vitest";

const appDir = resolve(import.meta.dirname, "..");
const entry = resolve(appDir, "src/stdio.ts");

function env(extra: Record<string, string> = {}): Record<string, string> {
  return {
    PATH: process.env.PATH ?? "",
    DATABASE_URL: testDatabaseUrl(),
    ...extra,
  };
}

async function connect(extra: Record<string, string>) {
  const client = new Client({ name: "test", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: "bun",
    args: ["--cwd", appDir, "src/stdio.ts"],
    cwd: tmpdir(), // as a coding agent working in some other folder
    env: env(extra),
    stderr: "ignore",
  });
  await client.connect(transport);
  return client;
}

/** Starts the server without a client, closes its stdin, and waits for it to exit. */
function run(cwd: string, extra: Record<string, string> = {}) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>(
    (done, fail) => {
      const child = spawn("bun", [entry], { cwd, env: env(extra) });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk) => {
        stdout += chunk;
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunk;
      });
      child.on("error", fail);
      child.on("close", (code) => done({ code, stdout, stderr }));
      child.stdin.end();
    },
  );
}

describe("the stdio server", () => {
  test("lists and reads incidents as the agent in INCIDEX_AGENT_ID", async () => {
    const ana = await makeUser("Ana");
    const { workspace, actor } = await makeWorkspace(ana);
    const { agent } = await makeAgent(workspace, ana.id);
    const incident = await createIncident(actor, {
      title: "Over the wire",
      severity: "SEV2",
    });

    const client = await connect({ INCIDEX_AGENT_ID: agent.id });
    const list = await client.callTool({
      name: "list_incidents",
      arguments: {},
    });
    expect(JSON.stringify(list.content)).toContain(incident.id);
    const one = await client.callTool({
      name: "get_incident",
      arguments: { incidentId: incident.id },
    });
    expect(JSON.stringify(one.content)).toContain("Over the wire");
    await client.close();
  });

  test("an unknown agent id connects, and calls say which setting is wrong", async () => {
    const client = await connect({ INCIDEX_AGENT_ID: randomUUIDv7() });
    const result = await client.callTool({
      name: "list_incidents",
      arguments: {},
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toMatch(
      /INCIDEX_AGENT_ID.*not found/,
    );
    await client.close();
  });

  test("starts with the database down; calls fail without leaking why", async () => {
    const client = await connect({
      INCIDEX_AGENT_ID: randomUUIDv7(),
      DATABASE_URL: "postgres://incidex:incidex@localhost:1/incidex_test",
    });
    const result = await client.callTool({
      name: "list_incidents",
      arguments: {},
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toMatch(/Try again/);
    expect(JSON.stringify(result.content)).not.toMatch(/select|ECONNREFUSED/);
    await client.close();
  });

  test.each([
    ["missing", {}],
    ["empty", { INCIDEX_AGENT_ID: "" }],
    ["not an id", { INCIDEX_AGENT_ID: "claude" }],
  ])("a %s INCIDEX_AGENT_ID stops it at once", async (_, extra) => {
    const { code, stdout, stderr } = await run(appDir, extra);
    expect(code).toBe(1);
    expect(stderr).toMatch(/Set INCIDEX_AGENT_ID/);
    expect(stdout).toBe("");
  });

  test("refuses to start from another project's folder (its .env would be used)", async () => {
    const { code, stderr } = await run(tmpdir(), {
      INCIDEX_AGENT_ID: randomUUIDv7(),
    });
    expect(code).toBe(1);
    expect(stderr).toMatch(/outside Incidex.*--cwd/);
  });

  test("exits when the client goes away, although a database connection is open", async () => {
    const child = spawn("bun", [entry], {
      cwd: appDir,
      env: env({ INCIDEX_AGENT_ID: randomUUIDv7() }),
    });
    const lines: string[] = [];
    const answered = new Promise<void>((done) => {
      createInterface({ input: child.stdout }).on("line", (line) => {
        lines.push(line);
        if (JSON.parse(line).id === 2) done();
      });
    });
    const send = (message: object) =>
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
    send({
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "test", version: "1.0.0" },
      },
    });
    send({ method: "notifications/initialized" });
    // Looks the agent up, so the pool now holds a connection (idle for 10 s before it closes).
    send({ id: 2, method: "tools/call", params: { name: "list_incidents" } });
    await answered;

    const exited = new Promise((done) => child.once("close", done));
    const start = Date.now();
    child.stdin.end();
    expect(await exited).toBe(0);
    expect(Date.now() - start).toBeLessThan(2_000);
    // Every stdout line was JSON-RPC (JSON.parse above), one per request.
    expect(lines).toHaveLength(2);
  }, 15_000);
});
