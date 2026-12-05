// The real server: a separate Bun process, with clients connecting over WebSockets as browsers
// would. Restarts, crashes and a failing database are real too.
import { type ChildProcess, spawn } from "node:child_process";
import { request } from "node:http";
import { createServer } from "node:net";
import { resolve } from "node:path";
import {
  HocuspocusProvider,
  HocuspocusProviderWebsocket,
} from "@hocuspocus/provider";
import { createIncident, loadDocument } from "@incidex/core";
import {
  deleteIncidentRow,
  hideDocumentsTable,
  makeUser,
  makeWorkspace,
  testDatabaseUrl,
} from "@incidex/core/testing";
import { DOCUMENT_REFUSALS, documentName } from "@incidex/shared";
import { afterEach, describe, expect, test } from "vitest";
import * as Y from "yjs";

const appDir = resolve(import.meta.dirname, "..");
const ORIGIN = "http://localhost:3000";

// --- Server processes ------------------------------------------------------------------------

interface Running {
  child: ChildProcess;
  port: number;
  output: () => string;
  exited: Promise<number | null>;
}

const running: Running[] = [];

/** A port nothing listens on right now. */
async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  await new Promise((done) => server.close(done));
  if (address === null || typeof address === "string") throw new Error();
  return address.port;
}

function spawnServer(port: number, extra: Record<string, string> = {}) {
  const child = spawn("bun", ["src/main.ts"], {
    cwd: appDir,
    env: {
      PATH: process.env.PATH ?? "",
      DATABASE_URL: testDatabaseUrl(),
      BETTER_AUTH_URL: ORIGIN,
      REALTIME_PORT: String(port),
      ...extra,
    },
  });
  let output = "";
  child.stdout?.on("data", (chunk) => {
    output += chunk;
  });
  child.stderr?.on("data", (chunk) => {
    output += chunk;
  });
  const exited = new Promise<number | null>((done) =>
    child.on("exit", (code) => done(code)),
  );
  const server: Running = { child, port, output: () => output, exited };
  running.push(server);
  return server;
}

/** Starts the server and waits until it listens. */
async function start(port?: number): Promise<Running> {
  const server = spawnServer(port ?? (await freePort()));
  await waitFor(
    () =>
      server.output().includes("Incidex realtime server on") ||
      server.child.exitCode !== null,
  );
  if (server.child.exitCode !== null) throw new Error(server.output());
  return server;
}

/** Stops the server as Docker and Ctrl-C do, and waits for it to exit. */
async function stop(server: Running): Promise<number | null> {
  server.child.kill("SIGTERM");
  return server.exited;
}

async function crash(server: Running): Promise<void> {
  server.child.kill("SIGKILL");
  await server.exited;
}

// --- Clients ---------------------------------------------------------------------------------

/** Closes every client still open. */
const closers: (() => void)[] = [];
const closeAll = () => {
  for (const close of closers.splice(0)) close();
};

/**
 * A client like the browser page: one Y.Doc, its notes in the Y.Text "notes". Pass `doc` to
 * try again with what was typed, as the page does after a refusal.
 */
function open(port: number, name: string, doc = new Y.Doc()) {
  let refused: string | undefined;
  // Its own socket, as the reconnect settings live there. A provider given a socket does not
  // attach to it or close it by itself: `close` below does both.
  const socket = new HocuspocusProviderWebsocket({
    url: `ws://127.0.0.1:${port}`,
    // Node's WebSocket, passed explicitly: inside Vitest's module runner the provider does not
    // find the global on its own and never connects (plain Node and browsers do).
    WebSocketPolyfill: WebSocket,
    // Reconnect fast, so tests that restart the server do not wait for the 1 s, 2 s, ... steps.
    // minDelay too: left at its default (1 s) above maxDelay, the provider's retry library
    // refuses the settings and the provider never connects, saying nothing.
    delay: 100,
    factor: 1.5,
    minDelay: 100,
    maxDelay: 500,
    jitter: false,
  });
  const provider = new HocuspocusProvider({
    websocketProvider: socket,
    name,
    document: doc,
    onAuthenticationFailed: ({ reason }) => {
      refused = reason;
    },
  });
  provider.attach();
  const close = () => {
    provider.destroy();
    socket.destroy();
  };
  closers.push(close);
  const text = doc.getText("notes");
  return {
    doc,
    provider,
    close,
    text: () => text.toString(),
    type: (value: string) => text.insert(text.length, value),
    refused: async () => {
      await waitFor(() => refused !== undefined);
      return refused;
    },
    synced: () =>
      waitFor(() => provider.isSynced && provider.unsyncedChanges === 0),
  };
}

// --- Helpers ---------------------------------------------------------------------------------

async function waitFor(check: () => boolean | Promise<boolean>, ms = 10_000) {
  const deadline = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error("timed out waiting");
    await sleep(25);
  }
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The notes text as stored in Postgres, or null if never saved. */
async function storedText(name: string): Promise<string | null> {
  const state = await loadDocument(name);
  if (!state) return null;
  const doc = new Y.Doc();
  Y.applyUpdate(doc, state);
  return doc.getText("notes").toString();
}

async function makeIncident() {
  const { actor, workspace } = await makeWorkspace(await makeUser("Ana"));
  const { id: incidentId } = await createIncident(actor, {
    title: "Checkout returns 500",
    severity: "SEV2",
  });
  const name = documentName({
    workspaceId: workspace.id,
    incidentId,
    kind: "notes",
  });
  return { workspace, incidentId, name };
}

/** Sends a WebSocket handshake with this Origin; resolves with the status (101 = accepted). */
function handshake(port: number, origin?: string): Promise<number> {
  return new Promise((done, fail) => {
    const req = request({
      host: "127.0.0.1",
      port,
      headers: {
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
        ...(origin ? { Origin: origin } : {}),
      },
    });
    req.on("upgrade", (res, socket) => {
      socket.destroy();
      done(res.statusCode ?? 0);
    });
    req.on("response", (res) => {
      res.resume();
      done(res.statusCode ?? 0);
    });
    req.on("error", fail);
    req.end();
  });
}

// A failed test never reaches its own cleanup, and would leave servers and sockets open.
afterEach(async () => {
  closeAll();
  for (const server of running.splice(0)) {
    if (server.child.exitCode === null && server.child.signalCode === null) {
      server.child.kill("SIGKILL");
      await server.exited;
    }
  }
});

// --- Tests -----------------------------------------------------------------------------------

describe("syncing", () => {
  test("two clients see each other's text, both ways", async () => {
    const { name } = await makeIncident();
    const server = await start();
    const ana = open(server.port, name);
    const bo = open(server.port, name);
    await Promise.all([ana.synced(), bo.synced()]);

    ana.type("Pool is full. ");
    await waitFor(() => bo.text() === "Pool is full. ");
    bo.type("Raised the limit.");
    await waitFor(() => ana.text() === "Pool is full. Raised the limit.");
  });

  test("garbage and text frames close only that socket; others keep working", async () => {
    const { name } = await makeIncident();
    const server = await start();
    const ana = open(server.port, name);
    await ana.synced();

    for (const frame of [new Uint8Array([255, 255, 255, 255, 1]), "hello"]) {
      const socket = new WebSocket(`ws://127.0.0.1:${server.port}`);
      await new Promise((done) => socket.addEventListener("open", done));
      const closed = new Promise<number>((done) =>
        socket.addEventListener("close", (event) => done(event.code)),
      );
      socket.send(frame);
      if (typeof frame === "string") {
        // 1003: "cannot accept this kind of data". Yjs messages are binary.
        expect(await closed).toBe(1003);
      } else {
        await sleep(100);
        socket.close();
      }
    }

    const bo = open(server.port, name);
    await bo.synced();
    ana.type("still here");
    await waitFor(() => bo.text() === "still here");
    expect(server.child.exitCode).toBeNull();
  });
});

describe("saving", () => {
  test("text typed just before a normal stop is saved, and an open tab does not double it", async () => {
    const { name } = await makeIncident();
    const first = await start();
    const ana = open(first.port, name);
    await ana.synced();
    ana.type("Rolled back the deploy.");
    await ana.synced();

    // Well inside the 2-second save delay: only the save on stop can have stored it.
    expect(await stop(first)).toBe(0);
    expect(await storedText(name)).toBe("Rolled back the deploy.");

    // Ana's tab still holds the document. The new server loads the saved binary state, with the
    // same ids, so her reconnecting tab merges into one copy, not two.
    const second = await start(first.port);
    await ana.synced();
    const bo = open(second.port, name);
    await bo.synced();
    expect(bo.text()).toBe("Rolled back the deploy.");
    expect(ana.text()).toBe("Rolled back the deploy.");
  });

  test("after a crash, an open tab gives back what was never saved", async () => {
    const { name } = await makeIncident();
    const first = await start();
    const ana = open(first.port, name);
    await ana.synced();
    ana.type("Typed before the crash.");
    await ana.synced();

    await crash(first);
    expect(await storedText(name)).toBeNull();

    const second = await start(first.port);
    await ana.synced();
    const bo = open(second.port, name);
    await waitFor(() => bo.text() === "Typed before the crash.");
    // Bo leaves last; the server saves once nobody is connected.
    closeAll();
    await waitFor(async () => (await storedText(name)) !== null);
    expect(await storedText(name)).toBe("Typed before the crash.");
  });

  test("a failed save is retried, and the document stays in memory until it works", async () => {
    const { name } = await makeIncident();
    const server = await start();
    const ana = open(server.port, name);
    await ana.synced();

    const restore = await hideDocumentsTable();
    try {
      ana.type("Kept while the database was away.");
      // The save 2 s after typing fails while Ana is still connected...
      await waitFor(() => server.output().includes("trying again in"));
      // ...then she leaves. Nothing is waiting to be saved any more, so on its own Hocuspocus
      // would now unload the document, and the text would be gone.
      ana.close();
      await sleep(300);
    } finally {
      await restore();
    }

    await waitFor(async () => (await storedText(name)) !== null);
    expect(await storedText(name)).toBe("Kept while the database was away.");
    expect(server.output()).toMatch(/Saved .* after \d+ failed attempts/);
  });

  test("a document that cannot be loaded is refused as unavailable, never served empty", async () => {
    const { name } = await makeIncident();
    const server = await start();
    const ana = open(server.port, name);
    await ana.synced();
    ana.type("Stored text.");
    ana.close();
    await waitFor(async () => (await storedText(name)) === "Stored text.");

    const restore = await hideDocumentsTable();
    let bo: ReturnType<typeof open>;
    try {
      bo = open(server.port, name);
      // "unavailable", not "permission-denied": the page tries again instead of giving up.
      expect(await bo.refused()).toBe(DOCUMENT_REFUSALS.unavailable);
      expect(bo.provider.isSynced).toBe(false);
      bo.type("Typed while refused. ");
    } finally {
      await restore();
    }

    // Trying again with the same document keeps what was typed, and adds the stored text.
    bo.close();
    const retry = open(server.port, name, bo.doc);
    await retry.synced();
    expect(retry.text()).toContain("Stored text.");
    expect(retry.text()).toContain("Typed while refused. ");
  });

  test("a deleted incident's document is dropped, not retried forever", async () => {
    const { workspace, incidentId, name } = await makeIncident();
    const server = await start();
    const ana = open(server.port, name);
    await ana.synced();
    await deleteIncidentRow(workspace.id, incidentId);
    ana.type("Nowhere to go.");
    await ana.synced();
    ana.close();

    await waitFor(() => server.output().includes("no longer exists"));
    await sleep(1_500);
    expect(server.output()).not.toContain("trying again in");
    // Nothing is left unsaved, so the server stops at once and cleanly.
    expect(await stop(server)).toBe(0);
  });
});

describe("refusing", () => {
  test.each([
    ["not a document name", () => "notes"],
    // Postgres would find the row either way; the server would hold two copies of it.
    [
      "ids in capitals",
      (name: string) =>
        name.replace(/[0-9a-f-]{36}/g, (id) => id.toUpperCase()),
    ],
  ])("refuses %s", async (_, rename) => {
    const { name } = await makeIncident();
    const server = await start();
    const bad = open(server.port, rename(name));
    expect(await bad.refused()).toBe(DOCUMENT_REFUSALS.notFound);
    expect(bad.provider.isSynced).toBe(false);
  });

  test("refuses another workspace's incident, either way round, storing nothing", async () => {
    const mine = await makeIncident();
    const other = await makeIncident();
    const server = await start();
    const wrong = documentName({
      workspaceId: other.workspace.id,
      incidentId: mine.incidentId,
      kind: "notes",
    });
    const client = open(server.port, wrong);
    client.type("Should go nowhere.");
    expect(await client.refused()).toBe(DOCUMENT_REFUSALS.notFound);
    expect(client.provider.isSynced).toBe(false);
    const unknown = open(
      server.port,
      documentName({
        workspaceId: mine.workspace.id,
        incidentId: other.incidentId,
        kind: "notes",
      }),
    );
    expect(await unknown.refused()).toBe(DOCUMENT_REFUSALS.notFound);
    expect(await storedText(mine.name)).toBeNull();
    expect(await storedText(other.name)).toBeNull();
  });

  test("accepts the web app's pages and programs; refuses other web pages", async () => {
    const server = await start();
    expect(await handshake(server.port, ORIGIN)).toBe(101);
    expect(await handshake(server.port)).toBe(101);
    for (const origin of [
      "http://evil.test",
      "http://localhost:3000.evil.test",
      "http://localhost:3001",
      "https://localhost:3000",
      "null",
    ]) {
      expect(await handshake(server.port, origin)).toBe(403);
    }
  });
});

describe("starting", () => {
  test.each([
    [{ REALTIME_PORT: "abc" }, /REALTIME_PORT must be a port number/],
    [{ REALTIME_LISTEN_ADDRESS: "localhost" }, /must be an IP address/],
    [{ BETTER_AUTH_URL: "not a url" }, /BETTER_AUTH_URL must be/],
  ])("refuses bad settings: %o", async (extra, message) => {
    const server = spawnServer(await freePort(), extra);
    expect(await server.exited).toBe(1);
    expect(server.output()).toMatch(message);
  });

  test("says so when the port is taken", async () => {
    const first = await start();
    const second = spawnServer(first.port);
    expect(await second.exited).toBe(1);
    expect(second.output()).toMatch(/Port \d+ is in use/);
  });
});
