// The real server: a separate Bun process, with clients connecting over WebSockets as browsers
// would. Restarts, crashes and a failing database are real too.
import { type ChildProcess, spawn } from "node:child_process";
import {
  createServer as createHttpServer,
  type Server as HttpServer,
  request,
} from "node:http";
import { connect, createServer, type Socket } from "node:net";
import { resolve } from "node:path";
import {
  HocuspocusProvider,
  HocuspocusProviderWebsocket,
} from "@hocuspocus/provider";
import {
  addTimelineEvent,
  changeMemberRole,
  closeRedis,
  createIncident,
  issueDocumentToken,
  loadDocument,
  markSolutionUsed,
  recordAgentActivity,
  recordSolution,
  removeMember,
  requestPostmortemDraft,
  updateIncident,
} from "@incidex/core";
import {
  addMember,
  deleteIncidentRow,
  endSession,
  hideTable,
  makeAgent,
  makeUser,
  makeWorkspace,
  signTestDocumentToken,
  TEST_REALTIME_TOKEN_SECRET,
  testDatabaseUrl,
} from "@incidex/core/testing";
import {
  DOCUMENT_REFUSALS,
  type DocumentKind,
  documentName,
  parseLiveMessage,
  userColor,
} from "@incidex/shared";
import { afterAll, afterEach, describe, expect, test } from "vitest";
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
      REALTIME_TOKEN_SECRET: TEST_REALTIME_TOKEN_SECRET,
      // No embeddings worker: it would call OpenRouter with a key from the developer's .env.
      OPENROUTER_API_KEY: "",
      // Every second instead of every minute, so role changes show up quickly.
      REALTIME_ACCESS_CHECK_SECONDS: "1",
      ...(process.env.REDIS_URL ? { REDIS_URL: process.env.REDIS_URL } : {}),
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
async function start(
  port?: number,
  extra: Record<string, string> = {},
): Promise<Running> {
  const server = spawnServer(port ?? (await freePort()), extra);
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

/** Gives a document token; called for each connection attempt, as the page does. */
type TokenSource = () => Promise<string>;

/**
 * A client like the browser page: one Y.Doc, its notes in the Y.Text "notes". Pass `doc` to
 * try again with what was typed, as the page does after a refusal. It sends whatever is typed,
 * also when the server said read-only: a changed client, which the server must stop.
 */
function open(
  port: number,
  name: string,
  token: TokenSource,
  doc = new Y.Doc(),
) {
  let refused: string | undefined;
  let closedFor: string | undefined;
  /** Stateless messages from the server, as received. */
  const messages: { at: number; payload: string }[] = [];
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
    token,
    onAuthenticationFailed: ({ reason }) => {
      refused = reason;
    },
    // The server closing this document (not the socket): the reason says why.
    onClose: ({ event }) => {
      if (event.reason) closedFor = event.reason;
    },
    onStateless: ({ payload }) => {
      messages.push({ at: Date.now(), payload });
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
    messages,
    type: (value: string) => text.insert(text.length, value),
    refused: async () => {
      await waitFor(() => refused !== undefined);
      return refused;
    },
    closedFor: async () => {
      await waitFor(() => closedFor !== undefined);
      return closedFor;
    },
    /** What the server said this connection may do: "read-write" or "readonly". */
    scope: async () => {
      await waitFor(() => provider.isAuthenticated);
      return provider.authorizedScope;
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

/**
 * An incident in a new workspace whose admin is Ana. `token` gets her a token the way the web
 * app does (issueDocumentToken).
 */
async function makeIncident(kind: DocumentKind = "notes") {
  const ana = await makeUser("Ana");
  const { actor: admin, workspace } = await makeWorkspace(ana);
  const { id: incidentId } = await createIncident(admin, {
    title: "Checkout returns 500",
    severity: "SEV2",
  });
  const name = documentName({
    workspaceId: workspace.id,
    incidentId,
    kind,
  });
  const token: TokenSource = async () =>
    (
      await issueDocumentToken(admin, ana.sessionId, {
        incidentId,
        kind,
      })
    ).token;
  return { ana, admin, workspace, incidentId, name, token };
}

/** A token for any name, signed for `user` (who may have no access to it). */
function signedFor(
  user: { id: string; sessionId: string },
  name: string,
): TokenSource {
  return async () =>
    signTestDocumentToken({
      document: name,
      userId: user.id,
      sessionId: user.sessionId,
    });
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
    const { name, token } = await makeIncident();
    const server = await start();
    const ana = open(server.port, name, token);
    const bo = open(server.port, name, token);
    await Promise.all([ana.synced(), bo.synced()]);

    ana.type("Pool is full. ");
    await waitFor(() => bo.text() === "Pool is full. ");
    bo.type("Raised the limit.");
    await waitFor(() => ana.text() === "Pool is full. Raised the limit.");
  });

  test("garbage and text frames close only that socket; others keep working", async () => {
    const { name, token } = await makeIncident();
    const server = await start();
    const ana = open(server.port, name, token);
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

    const bo = open(server.port, name, token);
    await bo.synced();
    ana.type("still here");
    await waitFor(() => bo.text() === "still here");
    expect(server.child.exitCode).toBeNull();
  });
});

describe("saving", () => {
  test("text typed just before a normal stop is saved, and an open tab does not double it", async () => {
    const { name, token } = await makeIncident();
    const first = await start();
    const ana = open(first.port, name, token);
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
    const bo = open(second.port, name, token);
    await bo.synced();
    expect(bo.text()).toBe("Rolled back the deploy.");
    expect(ana.text()).toBe("Rolled back the deploy.");
  });

  test("after a crash, an open tab gives back what was never saved", async () => {
    const { name, token } = await makeIncident();
    const first = await start();
    const ana = open(first.port, name, token);
    await ana.synced();
    ana.type("Typed before the crash.");
    await ana.synced();

    await crash(first);
    expect(await storedText(name)).toBeNull();

    const second = await start(first.port);
    await ana.synced();
    const bo = open(second.port, name, token);
    await waitFor(() => bo.text() === "Typed before the crash.");
    // Bo leaves last; the server saves once nobody is connected.
    closeAll();
    await waitFor(async () => (await storedText(name)) !== null);
    expect(await storedText(name)).toBe("Typed before the crash.");
  });

  test("a failed save is retried, and the document stays in memory until it works", async () => {
    const { name, token } = await makeIncident();
    const server = await start();
    const ana = open(server.port, name, token);
    await ana.synced();

    const restore = await hideTable("documents");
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
    const { name, token } = await makeIncident();
    const server = await start();
    const ana = open(server.port, name, token);
    await ana.synced();
    ana.type("Stored text.");
    ana.close();
    await waitFor(async () => (await storedText(name)) === "Stored text.");

    const restore = await hideTable("documents");
    let bo: ReturnType<typeof open>;
    try {
      bo = open(server.port, name, token);
      // "unavailable", not "permission-denied": the page tries again instead of giving up.
      expect(await bo.refused()).toBe(DOCUMENT_REFUSALS.unavailable);
      expect(bo.provider.isSynced).toBe(false);
      bo.type("Typed while refused. ");
    } finally {
      await restore();
    }

    // Trying again with the same document keeps what was typed, and adds the stored text.
    bo.close();
    const retry = open(server.port, name, token, bo.doc);
    await retry.synced();
    expect(retry.text()).toContain("Stored text.");
    expect(retry.text()).toContain("Typed while refused. ");
  });

  test("a deleted incident's document is dropped, not retried forever", async () => {
    const { workspace, incidentId, name, token } = await makeIncident();
    // No access check during the test: it would close Ana's connection (tested below), and
    // this is about the save that can still come between the deletion and that check.
    const server = await start(undefined, {
      REALTIME_ACCESS_CHECK_SECONDS: "3600",
    });
    const ana = open(server.port, name, token);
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
  ])("refuses %s, even with a token for it", async (_, rename) => {
    const { ana, name } = await makeIncident();
    const server = await start();
    const bad = open(server.port, rename(name), signedFor(ana, rename(name)));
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
    // Signed tokens, as if the web app had a bug: the database check still refuses them.
    const client = open(server.port, wrong, signedFor(mine.ana, wrong));
    client.type("Should go nowhere.");
    expect(await client.refused()).toBe(DOCUMENT_REFUSALS.notFound);
    expect(client.provider.isSynced).toBe(false);
    const unknownName = documentName({
      workspaceId: mine.workspace.id,
      incidentId: other.incidentId,
      kind: "notes",
    });
    const unknown = open(
      server.port,
      unknownName,
      signedFor(mine.ana, unknownName),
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

describe("authorization", () => {
  test("refuses no token, a changed one, an expired one and one for another document", async () => {
    const { ana, admin, name } = await makeIncident();
    const { id: otherIncident } = await createIncident(admin, {
      title: "Search is slow",
      severity: "SEV3",
    });
    const otherName = name.replace(
      /[0-9a-f-]{36}\/notes$/,
      `${otherIncident}/notes`,
    );
    const server = await start();
    const valid = signTestDocumentToken({
      document: name,
      userId: ana.id,
      sessionId: ana.sessionId,
    });
    const tokens: [string, string][] = [
      ["none", ""],
      ["changed", `${valid.slice(0, -2)}AA`],
      [
        "expired",
        signTestDocumentToken({
          document: name,
          userId: ana.id,
          sessionId: ana.sessionId,
          expiresAt: Math.floor(Date.now() / 1000) - 1,
        }),
      ],
      ["for another document", await signedFor(ana, otherName)()],
    ];
    for (const [, token] of tokens) {
      const client = open(server.port, name, async () => token);
      client.type("Should go nowhere.");
      expect(await client.refused()).toBe(DOCUMENT_REFUSALS.invalidToken);
      expect(client.provider.isSynced).toBe(false);
      client.close();
    }
    expect(await storedText(name)).toBeNull();
    // A refusal is not a server fault: no stack trace per attempt.
    expect(server.output()).not.toContain("[onAuthenticate]");
  });

  test("refuses a logged-out session and a non-member", async () => {
    const { ana, name, token } = await makeIncident();
    const server = await start();
    const bo = await makeUser("Bo");
    const stranger = open(server.port, name, signedFor(bo, name));
    expect(await stranger.refused()).toBe(DOCUMENT_REFUSALS.notFound);

    const tokenBeforeLogout = await token();
    await endSession(ana.sessionId);
    const loggedOut = open(server.port, name, async () => tokenBeforeLogout);
    expect(await loggedOut.refused()).toBe(DOCUMENT_REFUSALS.signedOut);
  });

  test("a viewer reads, and the server drops the edits their client sends anyway", async () => {
    const { workspace, name, token } = await makeIncident();
    const server = await start();
    const ana = open(server.port, name, token);
    await ana.synced();
    ana.type("Root cause: pool size.");
    await ana.synced();

    const vic = await addMember(workspace, "Vic", "viewer");
    const viewer = open(server.port, name, signedFor(vic.user, name));
    expect(await viewer.scope()).toBe("readonly");
    await waitFor(() => viewer.text() === "Root cause: pool size.");

    // The test client ignores "readonly" and sends the edit, as a changed browser would.
    viewer.type(" (viewer was here)");
    await sleep(500);
    // Not confirmed by the server, not seen by Ana, never stored.
    expect(viewer.provider.unsyncedChanges).toBeGreaterThan(0);
    expect(ana.text()).toBe("Root cause: pool size.");
    ana.close();
    viewer.close();
    await waitFor(async () => (await storedText(name)) !== null);
    expect(await storedText(name)).toBe("Root cause: pool size.");
    // Ana's own connection could write.
    expect(await ana.scope()).toBe("read-write");
  });

  test("a viewer's offline edits, sent in the first sync, are dropped too", async () => {
    const { workspace, name, token } = await makeIncident();
    const server = await start();
    const vic = await addMember(workspace, "Vic", "viewer");
    // Typed before connecting: they travel in the sync handshake, not as a separate update.
    const doc = new Y.Doc();
    doc.getText("notes").insert(0, "Offline viewer edit.");
    const viewer = open(server.port, name, signedFor(vic.user, name), doc);
    expect(await viewer.scope()).toBe("readonly");
    await sleep(500);

    const ana = open(server.port, name, token);
    await ana.synced();
    expect(ana.text()).toBe("");
  });

  test("a demotion closes the document; the reconnect is read-only, and a promotion undoes it", async () => {
    const { admin, workspace, name } = await makeIncident();
    const server = await start();
    const rey = await addMember(workspace, "Rey", "responder");
    const first = open(server.port, name, signedFor(rey.user, name));
    expect(await first.scope()).toBe("read-write");

    await changeMemberRole(admin, { userId: rey.user.id, role: "viewer" });
    expect(await first.closedFor()).toBe(DOCUMENT_REFUSALS.roleChanged);
    first.close();
    const second = open(server.port, name, signedFor(rey.user, name));
    expect(await second.scope()).toBe("readonly");

    await changeMemberRole(admin, { userId: rey.user.id, role: "responder" });
    expect(await second.closedFor()).toBe(DOCUMENT_REFUSALS.roleChanged);
    second.close();
    const third = open(server.port, name, signedFor(rey.user, name));
    expect(await third.scope()).toBe("read-write");
  });

  test("removal, logout and a deleted incident close open documents for good", async () => {
    const { admin, workspace, incidentId, name, token } = await makeIncident();
    const server = await start();
    const rey = await addMember(workspace, "Rey", "responder");
    const vic = await addMember(workspace, "Vic", "viewer");
    const asAna = open(server.port, name, token);
    const asRey = open(server.port, name, signedFor(rey.user, name));
    const asVic = open(server.port, name, signedFor(vic.user, name));
    await Promise.all([asAna.scope(), asRey.scope(), asVic.scope()]);

    await removeMember(admin, { userId: rey.user.id });
    await endSession(vic.user.sessionId);
    expect(await asRey.closedFor()).toBe(DOCUMENT_REFUSALS.notFound);
    expect(await asVic.closedFor()).toBe(DOCUMENT_REFUSALS.signedOut);

    // Typing after the incident is gone would never be saved: the check closes it too.
    await deleteIncidentRow(workspace.id, incidentId);
    expect(await asAna.closedFor()).toBe(DOCUMENT_REFUSALS.notFound);
  });

  test("a database outage during a check keeps open documents open", async () => {
    const { name, token } = await makeIncident();
    const server = await start();
    const ana = open(server.port, name, token);
    await ana.synced();
    const bo = open(server.port, name, token);
    await bo.synced();

    const restore = await hideTable("members");
    try {
      await waitFor(() => server.output().includes("Could not recheck access"));
    } finally {
      await restore();
    }
    ana.type("Still connected.");
    await waitFor(() => bo.text() === "Still connected.");
  });

  test("a database outage while connecting is 'unavailable', which the page retries", async () => {
    const { name, token } = await makeIncident();
    const server = await start();
    const restore = await hideTable("members");
    try {
      const ana = open(server.port, name, token);
      expect(await ana.refused()).toBe(DOCUMENT_REFUSALS.unavailable);
    } finally {
      await restore();
    }
  });
});

describe("cursors", () => {
  /** The awareness `user` that `observer` sees for the tab with this Yjs client id. */
  const userSeenBy = (observer: ReturnType<typeof open>, clientId: number) =>
    observer.provider.awareness?.getStates().get(clientId)?.user as
      | { id: string; name: string; color: string }
      | undefined;

  test("names and colours come from the session, not from what the browser claims", async () => {
    const { ana, name, token } = await makeIncident();
    const server = await start();
    const mine = open(server.port, name, token);
    const observer = open(server.port, name, token);
    await Promise.all([mine.synced(), observer.synced()]);

    mine.provider.setAwarenessField("user", {
      name: "Somebody Else",
      color: "#000000",
    });
    await waitFor(() => userSeenBy(observer, mine.doc.clientID) !== undefined);
    expect(userSeenBy(observer, mine.doc.clientID)).toEqual({
      id: ana.id,
      name: "Ana",
      color: userColor(ana.id),
    });
  });

  test("nobody can change or remove another person's cursor", async () => {
    const { workspace, name, token } = await makeIncident();
    const server = await start();
    const ana = open(server.port, name, token);
    const observer = open(server.port, name, token);
    await Promise.all([ana.synced(), observer.synced()]);
    ana.provider.setAwarenessField("cursor", "ana's place");
    await waitFor(
      () =>
        observer.provider.awareness?.getStates().get(ana.doc.clientID)
          ?.cursor === "ana's place",
    );

    // Bo's changed client uses Ana's awareness id, then leaves (which removes "its" state).
    const bo = await addMember(workspace, "Bo", "responder");
    const forged = new Y.Doc();
    forged.clientID = ana.doc.clientID;
    const mallory = open(server.port, name, signedFor(bo.user, name), forged);
    await mallory.synced();
    mallory.provider.setAwarenessField("cursor", "somewhere else");
    await sleep(300);
    mallory.close();
    await sleep(300);

    const state = observer.provider.awareness
      ?.getStates()
      .get(ana.doc.clientID);
    expect(state?.cursor).toBe("ana's place");
    expect(state?.user?.name).toBe("Ana");
  });

  test("a message over 2 MB closes only that socket", async () => {
    const { name, token } = await makeIncident();
    const server = await start();
    const ana = open(server.port, name, token);
    const bo = open(server.port, name, token);
    await Promise.all([ana.synced(), bo.synced()]);

    const socket = new WebSocket(`ws://127.0.0.1:${server.port}`);
    await new Promise((done) => socket.addEventListener("open", done));
    const closed = new Promise<number>((done) =>
      socket.addEventListener("close", (event) => done(event.code)),
    );
    socket.send(new Uint8Array(2 * 1024 * 1024 + 1));
    // 1009: "message too big".
    expect(await closed).toBe(1009);

    ana.type("still fine");
    await waitFor(() => bo.text() === "still fine");
    expect(server.child.exitCode).toBeNull();
  });
});

describe("presence", () => {
  /** The user ids in `observer`'s awareness, other than its own tab. */
  const idsSeenBy = (observer: ReturnType<typeof open>) =>
    [...(observer.provider.awareness?.getStates() ?? new Map())]
      .filter(([clientId]) => clientId !== observer.doc.clientID)
      .map(([, state]) => (state as { user?: { id: string } }).user?.id);

  test("viewers count as here; closing a tab removes it from the others at once", async () => {
    const { workspace, name, token } = await makeIncident();
    const server = await start();
    const ana = open(server.port, name, token);
    await ana.synced();
    const vic = await addMember(workspace, "Vic", "viewer");
    const viewer = open(server.port, name, signedFor(vic.user, name));
    await viewer.synced();
    // What the editor does on load: announce who is here.
    viewer.provider.setAwarenessField("user", { name: "Vic" });

    await waitFor(() => idsSeenBy(ana).includes(vic.user.id));
    const started = Date.now();
    viewer.close();
    await waitFor(() => !idsSeenBy(ana).includes(vic.user.id));
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  test("a member removed while here disappears from the others", async () => {
    const { admin, workspace, name, token } = await makeIncident();
    const server = await start();
    const ana = open(server.port, name, token);
    await ana.synced();
    const rey = await addMember(workspace, "Rey", "responder");
    const removed = open(server.port, name, signedFor(rey.user, name));
    await removed.synced();
    removed.provider.setAwarenessField("user", { name: "Rey" });
    await waitFor(() => idsSeenBy(ana).includes(rey.user.id));

    await removeMember(admin, { userId: rey.user.id });
    // The access check (every second in tests) closes Rey's document.
    await waitFor(() => !idsSeenBy(ana).includes(rey.user.id));
  });

  test("a tab that goes silent without closing (laptop lid) is gone within about 30 s", {
    timeout: 50_000,
  }, async () => {
    const { workspace, name, token } = await makeIncident();
    const server = await start();
    const ana = open(server.port, name, token);
    await ana.synced();
    const bo = await addMember(workspace, "Bo", "responder");
    const sleeper = open(server.port, name, signedFor(bo.user, name));
    await sleeper.synced();
    sleeper.provider.setAwarenessField("user", { name: "Bo" });
    await waitFor(() => idsSeenBy(ana).includes(bo.user.id));

    // Stop the 15-second renewal; the socket stays open, as with a suspended laptop.
    clearInterval(
      (sleeper.provider.awareness as unknown as { _checkInterval: number })
        ._checkInterval,
    );
    const started = Date.now();
    await waitFor(() => !idsSeenBy(ana).includes(bo.user.id), 40_000);
    const seconds = (Date.now() - started) / 1000;
    expect(seconds).toBeGreaterThan(14);
    expect(seconds).toBeLessThan(35);
  });
});

describe("health", () => {
  test("is ok while Postgres answers, and says only 'unavailable' when it does not", async () => {
    const healthy = await start();
    const broken = await start(undefined, {
      DATABASE_URL: `postgres://nobody:secret@127.0.0.1:${await freePort()}/none`,
    });
    const ok = await fetch(`http://127.0.0.1:${healthy.port}/health`);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ status: "ok" });
    const down = await fetch(`http://127.0.0.1:${broken.port}/health`);
    expect(down.status).toBe(503);
    expect(await down.json()).toEqual({ status: "unavailable" });
  });

  test("does not count Redis: documents work without it", async () => {
    const server = await start(undefined, {
      REDIS_URL: `redis://127.0.0.1:${await freePort()}`,
    });
    const response = await fetch(`http://127.0.0.1:${server.port}/health`);
    expect(response.status).toBe(200);
  });
});

describe("starting", () => {
  test.each([
    [{ REALTIME_PORT: "abc" }, /REALTIME_PORT must be a port number/],
    [{ REALTIME_LISTEN_ADDRESS: "localhost" }, /must be an IP address/],
    [{ BETTER_AUTH_URL: "not a url" }, /BETTER_AUTH_URL must be/],
    [{ REALTIME_TOKEN_SECRET: "" }, /REALTIME_TOKEN_SECRET must be set/],
    [{ REALTIME_TOKEN_SECRET: "too short" }, /REALTIME_TOKEN_SECRET must/],
    [{ REALTIME_ACCESS_CHECK_SECONDS: "0" }, /REALTIME_ACCESS_CHECK_SECONDS/],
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

describe("live rows", () => {
  afterAll(() => closeRedis());

  /** The server, once it relays row events. */
  async function startRelaying(extra: Record<string, string> = {}) {
    const server = await start(undefined, extra);
    await waitFor(() => server.output().includes("Relaying live row updates"));
    return server;
  }

  /** Row events this client received, parsed. */
  const rowEvents = (client: ReturnType<typeof open>) =>
    client.messages.flatMap(({ payload }) => {
      const message = parseLiveMessage(payload);
      return message && "op" in message ? [message] : [];
    });

  test("an added event reaches everyone with the incident open, viewers too, within 500 ms", async () => {
    const { admin, workspace, incidentId, name, token } = await makeIncident();
    const vic = await addMember(workspace, "Vic", "viewer");
    const server = await startRelaying();
    const ana = open(server.port, name, token);
    const viewer = open(server.port, name, signedFor(vic.user, name));
    await ana.synced();
    await viewer.synced();

    const sent = Date.now();
    const event = await addTimelineEvent(admin, {
      incidentId,
      eventType: "detection",
      body: "Agent: error rate at 20%.",
    });
    await waitFor(
      () => rowEvents(ana).length > 0 && rowEvents(viewer).length > 0,
    );
    for (const client of [ana, viewer]) {
      expect(rowEvents(client)).toEqual([
        expect.objectContaining({
          entity: "timelineEvent",
          op: "upsert",
          row: expect.objectContaining({ id: event.id, body: event.body }),
        }),
      ]);
      expect((client.messages[0]?.at ?? Infinity) - sent).toBeLessThan(500);
    }
  });

  test("another incident's events do not arrive, also in the same workspace", async () => {
    const { admin, name, token } = await makeIncident();
    const { id: otherIncident } = await createIncident(admin, {
      title: "Search is slow",
      severity: "SEV3",
    });
    const elsewhere = await makeIncident();
    const server = await startRelaying();
    const ana = open(server.port, name, token);
    await ana.synced();

    await addTimelineEvent(admin, {
      incidentId: otherIncident,
      eventType: "detection",
      body: "Not for this page.",
    });
    await addTimelineEvent(elsewhere.admin, {
      incidentId: elsewhere.incidentId,
      eventType: "detection",
      body: "Another workspace.",
    });
    await sleep(300);
    expect(rowEvents(ana)).toEqual([]);
  });

  test("a suggestions hint (5.5) reaches that incident's pages, and only them", async () => {
    const { admin, incidentId, name, token } = await makeIncident();
    const { id: otherIncident } = await createIncident(admin, {
      title: "Search is slow",
      severity: "SEV3",
    });
    const fix = await recordSolution(admin, {
      title: "Raised the pool",
      symptoms: "slots reserved",
      fix: "DB_POOL_SIZE=50",
    });
    const server = await startRelaying();
    const ana = open(server.port, name, token);
    await ana.synced();
    const hints = () =>
      ana.messages.flatMap(({ payload }) => {
        const message = parseLiveMessage(payload);
        return message && "type" in message && message.type === "suggestions"
          ? [message]
          : [];
      });

    await markSolutionUsed(admin, {
      solutionId: fix.id,
      incidentId: otherIncident,
    });
    await markSolutionUsed(admin, { solutionId: fix.id, incidentId });
    await waitFor(() => hints().length > 0);
    await sleep(200);
    expect(hints()).toEqual([
      { type: "suggestions", workspaceId: admin.workspaceId, incidentId },
    ]);
  });

  test("a client's own stateless message reaches nobody else", async () => {
    const { name, token, admin, incidentId } = await makeIncident();
    const server = await startRelaying();
    const ana = open(server.port, name, token);
    const other = open(server.port, name, token);
    await ana.synced();
    await other.synced();

    // What a changed page could send to make others show a row nobody wrote.
    ana.provider.sendStateless(
      JSON.stringify({
        workspaceId: "00000000-0000-4000-8000-000000000000",
        incidentId,
        entity: "timelineEvent",
        op: "delete",
        id: "00000000-0000-4000-8000-000000000001",
      }),
    );
    // A real event afterwards: once it arrives, the fake one would have too.
    await addTimelineEvent(admin, {
      incidentId,
      eventType: "action",
      body: "marker",
    });
    await waitFor(() => rowEvents(other).length > 0);
    expect(rowEvents(other)).toEqual([
      expect.objectContaining({ op: "upsert" }),
    ]);
  });

  test("with Redis unreachable, documents still work; when it is back, pages are told to refetch and events flow again", async () => {
    const proxy = await redisProxy();
    const { admin, incidentId, name, token } = await makeIncident();
    proxy.cut();
    const server = await start(undefined, {
      REDIS_URL: `redis://127.0.0.1:${proxy.port}`,
    });
    const ana = open(server.port, name, token);
    const other = open(server.port, name, token);
    await ana.synced();
    await other.synced();
    ana.type("still editing");
    await waitFor(() => other.text() === "still editing");
    await waitFor(() => server.output().includes("Cannot reach Redis"));

    proxy.resume();
    await waitFor(() =>
      ana.messages.some(({ payload }) => payload.includes('"resync"')),
    );
    await waitFor(() => server.output().includes("Relaying live row updates"));
    await addTimelineEvent(admin, {
      incidentId,
      eventType: "action",
      body: "After the outage.",
    });
    await waitFor(() => rowEvents(ana).length > 0);

    // A drop while running: the same again.
    const before = ana.messages.length;
    proxy.cut();
    await sleep(300);
    proxy.resume();
    await waitFor(() =>
      ana.messages
        .slice(before)
        .some(({ payload }) => payload.includes('"resync"')),
    );
    await proxy.close();
  });
});

describe("postmortem", () => {
  afterAll(() => closeRedis());

  /** Access is checked every minute here, so what is quick comes from the incident's event. */
  async function startSlowChecks() {
    const server = await start(undefined, {
      REALTIME_ACCESS_CHECK_SECONDS: "60",
    });
    await waitFor(() => server.output().includes("Relaying live row updates"));
    return server;
  }

  test("two people write it together, section by section, and it is saved apart from the notes", async () => {
    const { admin, incidentId, name, token } = await makeIncident("postmortem");
    await updateIncident(admin, { incidentId, status: "resolved" });
    const server = await start();
    const ana = open(server.port, name, token);
    const bo = open(server.port, name, token);
    await Promise.all([ana.synced(), bo.synced()]);

    const write = (client: typeof ana, field: string, text: string) =>
      client.doc.getXmlFragment(field).push([new Y.XmlText(text)]);
    write(ana, "summary", "Checkout failed.");
    write(bo, "impact", "20% of orders.");
    const both = (client: typeof ana) =>
      `${client.doc.getXmlFragment("summary")}|${client.doc.getXmlFragment("impact")}`;
    for (const client of [ana, bo]) {
      await waitFor(() => both(client) === "Checkout failed.|20% of orders.");
    }
    await waitFor(async () => (await loadDocument(name)) !== null);
    expect(await loadDocument(name.replace(/postmortem$/, "notes"))).toBeNull();
  });

  test("opens for writing when the incident is resolved and closes when it is reopened, at once", async () => {
    const { admin, incidentId, name, token } = await makeIncident("postmortem");
    const server = await startSlowChecks();
    const early = open(server.port, name, token);
    expect(await early.scope()).toBe("readonly");
    early.type("Too early.");

    await updateIncident(admin, { incidentId, status: "resolved" });
    expect(await early.closedFor()).toBe(DOCUMENT_REFUSALS.roleChanged);
    early.close();
    const ana = open(server.port, name, token);
    expect(await ana.scope()).toBe("read-write");
    await ana.synced();
    expect(ana.text()).toBe("");
    ana.type("Written while resolved.");
    await ana.synced();

    await updateIncident(admin, { incidentId, status: "investigating" });
    expect(await ana.closedFor()).toBe(DOCUMENT_REFUSALS.roleChanged);
    ana.close();
    await waitFor(
      async () => (await storedText(name)) === "Written while resolved.",
    );
    const late = open(server.port, name, token);
    expect(await late.scope()).toBe("readonly");
    await waitFor(() => late.text() === "Written while resolved.");
  });

  test("a changed title does not disturb the people writing", async () => {
    const { admin, incidentId, name, token } = await makeIncident("postmortem");
    await updateIncident(admin, { incidentId, status: "resolved" });
    const server = await startSlowChecks();
    const ana = open(server.port, name, token);
    await ana.synced();
    await updateIncident(admin, { incidentId, title: "Checkout was down" });
    await waitFor(() =>
      ana.messages.some((m) => m.payload.includes("was down")),
    );
    ana.type("Still writing.");
    await ana.synced();
    expect(await ana.scope()).toBe("read-write");
  });

  test("its page gets timeline events and active agents, like the incident page", async () => {
    const {
      ana: user,
      admin,
      workspace,
      incidentId,
      name,
      token,
    } = await makeIncident("postmortem");
    const server = await startSlowChecks();
    const ana = open(server.port, name, token);
    await ana.synced();
    const event = await addTimelineEvent(admin, {
      incidentId,
      eventType: "finding",
      body: "Pool exhausted.",
    });
    const { actor: agent } = await makeAgent(workspace, user.id, "Claude");
    await recordAgentActivity(agent, incidentId);
    await waitFor(() => ana.messages.some((m) => m.payload.includes(event.id)));
    await waitFor(() => ana.messages.some((m) => m.payload.includes("Claude")));
  });
});

describe("postmortem drafts", () => {
  const model = { server: undefined as HttpServer | undefined, asked: 0 };
  afterEach(() => {
    model.server?.closeAllConnections();
    model.server?.close();
    model.asked = 0;
    delete process.env.OPENROUTER_API_KEY;
  });

  /** A stand-in for OpenRouter: streams `words` one by one, `pauseMs` apart. */
  async function openRouter(words: string[], pauseMs: number) {
    const server = createHttpServer(async (req, res) => {
      if (!req.url?.endsWith("/chat/completions")) {
        res.writeHead(400).end("{}"); // embeddings
        return;
      }
      model.asked += 1;
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      const send = (delta: object, finish_reason: string | null = null) =>
        res.write(
          `data: ${JSON.stringify({ id: "c", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason }] })}\n\n`,
        );
      for (const content of words) {
        if (res.destroyed) return;
        send({ role: "assistant", content });
        await sleep(pauseMs);
      }
      send({}, "stop");
      res.end("data: [DONE]\n\n");
    });
    model.server = server;
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error();
    // This process queues the job, and only checks that there is a key.
    process.env.OPENROUTER_API_KEY = "test-key";
    return {
      OPENROUTER_API_KEY: "test-key",
      OPENROUTER_BASE_URL: `http://127.0.0.1:${address.port}/api/v1`,
      REALTIME_ACCESS_CHECK_SECONDS: "60",
    };
  }

  async function resolved() {
    const made = await makeIncident("postmortem");
    const { admin, incidentId } = made;
    await updateIncident(admin, { incidentId, status: "resolved" });
    return made;
  }
  const summary = (doc: Y.Doc) => doc.getXmlFragment("summary").toString();
  const drafting = (doc: Y.Doc) => doc.getMap("drafts").size;

  test("streams into every open page, and is saved", async () => {
    const env = await openRouter(
      ["It was ", "resolved [[e", "vt:1]].", " Done."],
      150,
    );
    const { admin, incidentId, name, token } = await resolved();
    const server = await start(undefined, env);
    const ana = open(server.port, name, token);
    const bo = open(server.port, name, token);
    await Promise.all([ana.synced(), bo.synced()]);

    const asked = Date.now();
    await requestPostmortemDraft(admin, { incidentId });
    await Promise.all(
      [ana, bo].map((c) => waitFor(() => summary(c.doc).includes("It was"))),
    );
    expect(Date.now() - asked).toBeLessThan(3_000);
    // The text shows while the model still writes.
    expect(summary(ana.doc)).not.toContain("Done");
    expect(drafting(ana.doc)).toBeGreaterThan(0);

    await waitFor(() => summary(bo.doc).includes("Done."));
    await waitFor(() => drafting(bo.doc) === 0);
    expect(model.asked).toBe(7);
    expect(summary(bo.doc)).toMatch(/resolved.*\d\d:\d\d UTC.*\. Done\./);
    await waitFor(async () => {
      const state = await loadDocument(name);
      const saved = new Y.Doc();
      if (state) Y.applyUpdate(saved, state);
      return summary(saved).includes("Done.") && drafting(saved) === 0;
    });
  });

  test("is written and saved with nobody there", async () => {
    const env = await openRouter(["Alone."], 10);
    const { admin, incidentId, name } = await resolved();
    await start(undefined, env);
    await requestPostmortemDraft(admin, { incidentId });
    await waitFor(async () => {
      const state = await loadDocument(name);
      const saved = new Y.Doc();
      if (state) Y.applyUpdate(saved, state);
      return summary(saved).includes("Alone.") && drafting(saved) === 0;
    });
  });

  test("a restart in the middle writes the unfinished sections again, once", async () => {
    const words = Array.from({ length: 30 }, (_, i) => `w${i} `);
    const env = await openRouter(words, 100);
    const { admin, incidentId, name, token } = await resolved();
    const first = await start(undefined, env);
    const ana = open(first.port, name, token);
    await ana.synced();
    await requestPostmortemDraft(admin, { incidentId });
    await waitFor(() => summary(ana.doc).includes("w3"));
    expect(await stop(first)).toBe(0);
    expect(first.output()).not.toContain("not saved");

    // The page reconnects by itself, still holding the half-written text.
    await start(first.port, env);
    await waitFor(() => summary(ana.doc).includes("w29"), 20_000);
    await waitFor(() => drafting(ana.doc) === 0);
    expect(summary(ana.doc).match(/w0 /g)).toHaveLength(1);
    expect(model.asked).toBe(14);
  });

  test("a model that cannot be reached is noted for everyone, and trying again works", async () => {
    const env = await openRouter(["Fine."], 10);
    const { admin, incidentId, name, token } = await resolved();
    const server = await start(undefined, {
      ...env,
      // Nothing listens there: OpenRouter unreachable.
      OPENROUTER_BASE_URL: `http://127.0.0.1:${await freePort()}/api/v1`,
    });
    const ana = open(server.port, name, token);
    await ana.synced();
    await requestPostmortemDraft(admin, { incidentId });
    await waitFor(
      () => server.output().includes("7 section(s) not written"),
      20_000,
    );
    const note = (doc: Y.Doc) => doc.getMap("drafts").get("summary");
    const failed = { failed: "unavailable", replaces: false };
    await waitFor(
      () => drafting(ana.doc) === 7 && "failed" in (note(ana.doc) as object),
    );
    expect(note(ana.doc)).toEqual(failed);
    expect(summary(ana.doc)).toBe("");
    ana.close();
    await stop(server);

    const next = await start(undefined, env);
    const bo = open(next.port, name, token);
    await bo.synced();
    // Saved with the document: also there for someone who opens the page later.
    expect(note(bo.doc)).toEqual(failed);
    await requestPostmortemDraft(admin, { incidentId, section: "summary" });
    await waitFor(() => summary(bo.doc).includes("Fine."));
    await waitFor(() => note(bo.doc) === undefined);
    // Only that section was asked for.
    expect(drafting(bo.doc)).toBe(6);
    expect(model.asked).toBe(1);
  });
});

describe("agents here", () => {
  afterAll(() => closeRedis());

  async function startRelaying() {
    const server = await start();
    await waitFor(() => server.output().includes("Relaying live row updates"));
    return server;
  }

  /** The agent lists this client received, as names. */
  const agentLists = (client: ReturnType<typeof open>) =>
    client.messages.flatMap(({ payload }) => {
      const message = parseLiveMessage(payload);
      return message && "agents" in message
        ? [message.agents.map((agent) => agent.name)]
        : [];
    });
  const lastList = (client: ReturnType<typeof open>) =>
    agentLists(client).at(-1);

  test("an agent's call shows it to everyone with the incident open, viewers too, and only there", async () => {
    const { ana, workspace, incidentId, name, token, admin } =
      await makeIncident();
    const { id: otherIncident } = await createIncident(admin, {
      title: "Search is slow",
      severity: "SEV3",
    });
    const otherName = documentName({
      workspaceId: workspace.id,
      incidentId: otherIncident,
      kind: "notes",
    });
    const vic = await addMember(workspace, "Vic", "viewer");
    const server = await startRelaying();
    const responder = open(server.port, name, token);
    const viewer = open(server.port, name, signedFor(vic.user, name));
    const elsewhere = open(server.port, otherName, signedFor(ana, otherName));
    for (const client of [responder, viewer, elsewhere]) await client.synced();
    // Each page is told on connecting: nobody yet.
    await waitFor(() => lastList(responder)?.length === 0);

    const { actor } = await makeAgent(workspace, ana.id, "Claude Code");
    await recordAgentActivity(actor, incidentId);
    await waitFor(() => lastList(responder)?.[0] === "Claude Code");
    await waitFor(() => lastList(viewer)?.[0] === "Claude Code");
    await sleep(200);
    expect(agentLists(elsewhere).flat()).toEqual([]);
  });

  test("a page opened while an agent is active sees it at once", async () => {
    const { ana, workspace, incidentId, name, token } = await makeIncident();
    const server = await startRelaying();
    const first = open(server.port, name, token);
    await first.synced();
    const { actor } = await makeAgent(workspace, ana.id, "Cursor");
    await recordAgentActivity(actor, incidentId);
    await waitFor(() => lastList(first)?.[0] === "Cursor");

    const later = open(server.port, name, token);
    await waitFor(() => lastList(later)?.[0] === "Cursor");
  });

  test("an agent that stops calling is dropped when its time is up; one that keeps calling stays", async () => {
    const { ana, workspace, incidentId, name, token } = await makeIncident();
    const server = await startRelaying();
    const page = open(server.port, name, token);
    await page.synced();
    const busy = await makeAgent(workspace, ana.id, "Busy bot");
    const idle = await makeAgent(workspace, ana.id, "Idle bot");
    await recordAgentActivity(busy.actor, incidentId, { ttlMs: 1_500 });
    await recordAgentActivity(idle.actor, incidentId, { ttlMs: 1_500 });
    await waitFor(() => lastList(page)?.length === 2);

    // Busy calls again before its time is up; Idle does not.
    await sleep(1_000);
    await recordAgentActivity(busy.actor, incidentId, { ttlMs: 1_500 });
    await waitFor(() => lastList(page)?.join() === "Busy bot", 3_000);
    // Then Busy stops too.
    await waitFor(() => lastList(page)?.length === 0, 3_000);
    // Never a list without Busy while it was still calling.
    const lists = agentLists(page).map((names) => names.join());
    expect(lists.slice(lists.indexOf("Busy bot,Idle bot"))).toEqual([
      "Busy bot,Idle bot",
      "Busy bot",
      "",
    ]);
  });

  test("an agent that appeared while Redis was unreachable for the server shows once it is back", async () => {
    const proxy = await redisProxy();
    const { ana, workspace, incidentId, name, token } = await makeIncident();
    const server = await start(undefined, {
      REDIS_URL: `redis://127.0.0.1:${proxy.port}`,
    });
    await waitFor(() => server.output().includes("Relaying live row updates"));
    const page = open(server.port, name, token);
    await page.synced();
    await waitFor(() => lastList(page)?.length === 0);

    proxy.cut();
    // Recorded straight in Redis (this test's own connection): the server misses the hint.
    const { actor } = await makeAgent(workspace, ana.id, "Claude Code");
    await recordAgentActivity(actor, incidentId);
    await sleep(500);
    expect(lastList(page)).toEqual([]);

    proxy.resume();
    await waitFor(() => lastList(page)?.[0] === "Claude Code", 15_000);
    await proxy.close();
  }, 30_000);
});

/**
 * A TCP proxy in front of the real Redis that the test can cut: `cut()` closes every connection
 * through it and refuses new ones, `resume()` lets them through again.
 */
async function redisProxy() {
  const target = new URL(process.env.REDIS_URL ?? "redis://127.0.0.1:6379");
  const sockets = new Set<Socket>();
  let open = true;
  const server = createServer((client) => {
    if (!open) {
      client.destroy();
      return;
    }
    const upstream = connect(Number(target.port || 6379), target.hostname);
    for (const socket of [client, upstream]) {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
      socket.on("error", () => {});
    }
    client.pipe(upstream).pipe(client);
    client.on("close", () => upstream.destroy());
    upstream.on("close", () => client.destroy());
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error();
  return {
    port: address.port,
    cut() {
      open = false;
      for (const socket of sockets) socket.destroy();
    },
    resume() {
      open = true;
    },
    close: () =>
      new Promise<void>((done) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => done());
      }),
  };
}
