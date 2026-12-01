// The server over HTTP: in this process (most tests), and as the real Bun process (the last).
import { type ChildProcess, spawn } from "node:child_process";
import { randomUUIDv7 } from "node:crypto";
import type { AddressInfo, Server } from "node:net";
import { createServer as createTcpServer } from "node:net";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import {
  type Actor,
  createAgentToken,
  createIncident,
  listIncidents,
  revokeAgentToken,
} from "@incidex/core";
import {
  makeAgent,
  makeUser,
  makeWorkspace,
  testDatabaseUrl,
} from "@incidex/core/testing";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "vitest";
import { createApp } from "../src/app";
import { TokenBucketLimiter } from "../src/rate-limit";

const appDir = resolve(import.meta.dirname, "..");
const WRONG_TOKEN = `inx_${"A".repeat(43)}`;

// Never reached here; the limit has its own tests, with their own app.
const { app, close } = createApp(new TokenBucketLimiter({ capacity: 10_000 }));

let http: Server;
let url: string;
let admin: Actor;
let agentId: string;
let readToken: string;
let writeToken: string;

const tokenFor = (scope: "read" | "read_write") =>
  createAgentToken(admin, { agentId, scope });

beforeAll(async () => {
  http = app.listen(0, "127.0.0.1");
  await new Promise((done) => http.once("listening", done));
  url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`;

  const ana = await makeUser("Ana");
  const made = await makeWorkspace(ana);
  admin = made.actor;
  agentId = (await makeAgent(made.workspace, ana.id, "Claude Code")).agent.id;
  readToken = (await tokenFor("read")).token;
  writeToken = (await tokenFor("read_write")).token;
  await createIncident(admin, { title: "Over HTTP", severity: "SEV2" });
});

afterAll(async () => {
  await close();
  http.close();
});

async function connect(token: string, at = url, mode?: "auto") {
  const client = new Client(
    { name: "test", version: "1.0.0" },
    mode && { versionNegotiation: { mode } },
  );
  const headers = { Authorization: `Bearer ${token}` };
  await client.connect(
    new StreamableHTTPClientTransport(new URL(at), {
      requestInit: { headers },
    }),
  );
  return client;
}

async function call(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
) {
  const result = await client.callTool({ name, arguments: args });
  return { isError: result.isError ?? false, text: JSON.stringify(result) };
}

/** Opens an incident, with a key of its own unless one is given. */
const create = (client: Client, idempotencyKey = `key-${randomUUIDv7()}`) =>
  call(client, "create_incident", {
    title: "From a tool",
    severity: "SEV4",
    idempotencyKey,
  });

/** One raw request, as a client that is not an SDK could send it. */
function post(
  headers: Record<string, string>,
  {
    at = url,
    body = { jsonrpc: "2.0", id: 1, method: "tools/list" } as unknown,
  } = {},
) {
  return fetch(at, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

describe("with a valid token", () => {
  test.each([undefined, "auto" as const])(
    "a client lists and calls tools (protocol negotiation: %s)",
    async (mode) => {
      const client = await connect(readToken, url, mode);
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toContain("get_incident");
      const { isError, text } = await call(client, "list_incidents");
      expect(isError, text).toBe(false);
      expect(text).toContain("Over HTTP");
      await client.close();
    },
  );

  test.each([undefined, "auto" as const])(
    "a client reads an incident and gets the prompt (protocol negotiation: %s)",
    async (mode) => {
      const client = await connect(readToken, url, mode);
      const { resources } = await client.listResources();
      const uri = resources.find((r) => r.title === "Over HTTP")?.uri ?? "";
      const result = await client.readResource({ uri });
      expect(JSON.stringify(result.contents)).toContain("Over HTTP");
      // A cached copy of an incident would be out of date, or someone else's.
      const { ttlMs = 0, cacheScope = "private" } = result as {
        ttlMs?: number;
        cacheScope?: string;
      };
      expect({ ttlMs, cacheScope }).toEqual({
        ttlMs: 0,
        cacheScope: "private",
      });

      const { messages } = await client.getPrompt({
        name: "investigate_incident",
        arguments: { incident: uri },
      });
      expect(JSON.stringify(messages)).toContain(uri.slice(11));
      await client.close();
    },
  );

  test("the scheme's case and extra spaces do not matter", async () => {
    const headers = { Authorization: `bearer   ${readToken} ` };
    expect((await post(headers)).status).toBe(200);
  });

  test("a read token cannot call a write tool; a read_write token can", async () => {
    const count = async () => (await listIncidents(admin)).items.length;
    const before = await count();

    const reader = await connect(readToken);
    const refused = await create(reader);
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatch(/read-only/);
    expect(await count()).toBe(before);

    const writer = await connect(writeToken);
    expect((await create(writer)).text).toMatch(/Claude Code/);
    expect(await count()).toBe(before + 1);
  });

  test("a retry on a new connection creates one incident: the key is in the database", async () => {
    const count = async () => (await listIncidents(admin)).items.length;
    const before = await count();
    const key = `key-${randomUUIDv7()}`;
    const first = await create(await connect(writeToken), key);
    const again = await create(await connect(writeToken), key);
    expect(first.isError || again.isError).toBe(false);
    expect(again.text).toContain("nothing new was written");
    expect(await count()).toBe(before + 1);
  });

  test("calls at the same moment with different tokens keep their own identity", async () => {
    const clients = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        connect(i % 2 ? writeToken : readToken),
      ),
    );
    const results = await Promise.all(clients.map((c) => create(c)));
    expect(results.map((r) => r.isError)).toEqual(
      clients.map((_, i) => i % 2 === 0),
    );
  });

  test("another workspace's token sees only its own incidents", async () => {
    const eve = await makeUser("Eve");
    const other = await makeWorkspace(eve);
    const { agent } = await makeAgent(other.workspace, eve.id);
    const { token } = await createAgentToken(other.actor, {
      agentId: agent.id,
      scope: "read",
    });
    const { text } = await call(await connect(token), "list_incidents");
    expect(text).not.toContain("Over HTTP");
  });
});

describe("rate limit over HTTP", () => {
  let limited: Server;
  let at: string;
  let stop: () => Promise<void>;

  beforeAll(async () => {
    // A clock that stands still: nothing is refilled during the tests.
    const limiter = new TokenBucketLimiter({ capacity: 5, now: () => 0 });
    const made = createApp(limiter);
    stop = made.close;
    limited = made.app.listen(0, "127.0.0.1");
    await new Promise((done) => limited.once("listening", done));
    at = `http://127.0.0.1:${(limited.address() as AddressInfo).port}/mcp`;
  });
  afterAll(async () => {
    await stop();
    limited.close();
  });

  const listCall = (id: number) => ({
    jsonrpc: "2.0",
    id,
    method: "tools/call",
    params: { name: "list_incidents", arguments: {} },
  });

  test("counts across requests and connections, not per server instance", async () => {
    const { token } = await tokenFor("read");
    for (let i = 0; i < 5; i++) {
      const { isError } = await call(
        await connect(token, at),
        "list_incidents",
      );
      expect(isError).toBe(false);
    }
    const { isError, text } = await call(
      await connect(token, at),
      "list_incidents",
    );
    expect(isError).toBe(true);
    expect(text).toMatch(/Too many calls/);
  });

  test("a batch in one request counts every call in it", async () => {
    const { token } = await tokenFor("read");
    const body = [1, 2, 3, 4, 5, 6, 7, 8].map(listCall);
    const text = await (await post(bearer(token), { at, body })).text();
    expect(text.match(/Too many calls/g)).toHaveLength(3);
  });

  test("another token of the same agent has its own allowance", async () => {
    const { token } = await tokenFor("read");
    const { isError } = await call(await connect(token, at), "list_incidents");
    expect(isError).toBe(false);
  });
});

describe("without a valid token", () => {
  test.each([
    ["no header", {}],
    ["a wrong token", bearer(WRONG_TOKEN)],
    ["a malformed token", bearer("hello")],
    ["no token after Bearer", { Authorization: "Bearer " }],
    ["another scheme", { Authorization: "Basic YTpi" }],
    ["two tokens", bearer(`${WRONG_TOKEN} ${WRONG_TOKEN}`)],
  ])("%s is 401, for any method", async (_, headers) => {
    const response = await post(headers as Record<string, string>);
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toMatch(/^Bearer/);
    expect(await response.json()).toMatchObject({ error: "invalid_token" });
    for (const method of ["GET", "DELETE"]) {
      const other = await fetch(url, {
        method,
        headers: headers as Record<string, string>,
      });
      expect(other.status).toBe(401);
    }
  });

  test("a token in the URL is not accepted", async () => {
    const at = `${url}?access_token=${readToken}&token=${readToken}`;
    expect((await post({}, { at })).status).toBe(401);
  });

  test("a wrong and a revoked token get the same answer", async () => {
    const { token, id: tokenId } = await tokenFor("read");
    const client = await connect(token);
    expect((await call(client, "list_incidents")).isError).toBe(false);

    await revokeAgentToken(admin, { tokenId });
    await expect(call(client, "list_incidents")).rejects.toThrow();
    const revoked = await post(bearer(token));
    const wrong = await post(bearer(WRONG_TOKEN));
    expect(revoked.status).toBe(401);
    expect(await revoked.text()).toBe(await wrong.text());
  });

  test("an unreadable body from a stranger is still 401: auth comes first", async () => {
    expect((await post({}, { body: "{nope" })).status).toBe(401);
  });
});

describe("hostile or broken requests", () => {
  test("a web page's request is refused, even with a valid token", async () => {
    const headers = { ...bearer(readToken), Origin: "https://evil.example" };
    expect((await post(headers)).status).toBe(403);
  });

  test("a local page (MCP Inspector) is allowed", async () => {
    const headers = { ...bearer(readToken), Origin: "http://localhost:6274" };
    expect((await post(headers)).status).toBe(200);
  });

  test("a body that is not JSON, and one that is too large, are 4xx without a stack trace", async () => {
    for (const [body, status] of [
      ["{nope", 400],
      [`"${"x".repeat(300 * 1024)}"`, 413],
    ] as const) {
      const response = await post(bearer(readToken), { body });
      expect(response.status).toBe(status);
      expect(await response.text()).not.toMatch(/\.ts|node_modules/);
    }
  });

  test("the longest allowed text fits, however it is escaped", async () => {
    const body = {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "list_incidents", arguments: { q: "x" } },
      padding: "\u0001".repeat(20_000), // 6 bytes each in JSON
    };
    expect((await post(bearer(readToken), { body })).status).not.toBe(413);
  });

  test("other paths are a plain 404 and say nothing about the server", async () => {
    const response = await fetch(new URL("/admin", url));
    expect(response.status).toBe(404);
    expect(response.headers.get("x-powered-by")).toBeNull();
  });
});

describe("the real process, under Bun", () => {
  // A failed test never reaches its own kill, and would leave a server running.
  const children: ChildProcess[] = [];
  afterEach(() => {
    for (const child of children.splice(0)) child.kill("SIGKILL");
  });

  function start(cwd: string, extra: Record<string, string> = {}) {
    const child = spawn("bun", [resolve(appDir, "src/http.ts")], {
      cwd,
      env: {
        PATH: process.env.PATH ?? "",
        DATABASE_URL: testDatabaseUrl(),
        ...extra,
      },
    });
    children.push(child);
    let stderr = "";
    const ready = new Promise<void>((done) => {
      child.stderr.on("data", (chunk) => {
        stderr += chunk;
        if (stderr.includes("MCP server on")) done();
      });
    });
    const exited = new Promise<number | null>((done) =>
      child.once("close", (code) => done(code)),
    );
    return { child, ready, exited, stderr: () => stderr };
  }

  async function freePort() {
    const probe = createTcpServer().listen(0, "127.0.0.1");
    await new Promise((done) => probe.once("listening", done));
    const { port } = probe.address() as AddressInfo;
    await new Promise((done) => probe.close(done));
    return port;
  }

  test("serves a client, refuses a wrong token and a web page, and stops on SIGTERM", async () => {
    const port = await freePort();
    const server = start(appDir, { MCP_PORT: String(port) });
    await server.ready;
    const at = `http://127.0.0.1:${port}/mcp`;

    const client = await connect(readToken, at);
    expect((await call(client, "list_incidents")).text).toContain("Over HTTP");
    await client.close();
    expect((await post(bearer(WRONG_TOKEN), { at })).status).toBe(401);
    const origin = { ...bearer(readToken), Origin: "https://evil.example" };
    expect((await post(origin, { at })).status).toBe(403);
    const large = { at, body: `"${"x".repeat(300 * 1024)}"` };
    expect((await post(bearer(readToken), large)).status).toBe(413);

    server.child.kill("SIGTERM");
    expect(await server.exited).toBe(0);
    // Nothing above, refused tokens included, put a token in the log.
    expect(server.stderr()).not.toContain("inx_");
  }, 15_000);

  test("with the database down, a token is answered 503, not 401", async () => {
    const port = await freePort();
    const server = start(appDir, {
      MCP_PORT: String(port),
      DATABASE_URL: "postgres://incidex:incidex@localhost:1/incidex_test",
    });
    await server.ready;
    const at = `http://127.0.0.1:${port}/mcp`;
    const response = await post(bearer(readToken), { at });
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("5");
    expect(await response.text()).not.toMatch(/select|ECONNREFUSED/);
    server.child.kill("SIGTERM");
    await server.exited;
    expect(server.stderr()).not.toContain(readToken);
  }, 15_000);

  test("a port in use, a bad port and another project's folder stop it with a message", async () => {
    const { port } = http.address() as AddressInfo;
    for (const [cwd, extra, message] of [
      [appDir, { MCP_PORT: String(port) }, /in use/],
      [appDir, { MCP_PORT: "http" }, /must be a port number/],
      [tmpdir(), {}, /outside Incidex/],
    ] as const) {
      const server = start(cwd, extra);
      expect(await server.exited).toBe(1);
      expect(server.stderr()).toMatch(message);
    }
  }, 15_000);
});
