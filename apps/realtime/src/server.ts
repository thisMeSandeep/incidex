// The WebSocket server: Hocuspocus on Bun.serve. Hocuspocus's own Server class runs only on
// Node (its WebSocket adapter refuses Bun), so this file does what that class does: hand each
// socket to Hocuspocus, pass on its messages, closes and pongs, and save before stopping.
import { Hocuspocus } from "@hocuspocus/server";
import { checkHealth, type OpenDraft } from "@incidex/core";
import { AgentPresence } from "./agents";
import { Authorization } from "./authorization";
import { openDraftDocument } from "./draft-document";
import { Persistence } from "./persistence";
import { Relay } from "./relay";

type ClientConnection = ReturnType<Hocuspocus["handleConnection"]>;

/** The largest WebSocket message accepted (step 4.3). */
export const MAX_MESSAGE_BYTES = 2 * 1024 * 1024;

interface SocketData {
  request: Request;
  connection?: ClientConnection;
}

export interface RealtimeOptions {
  port: number;
  address: string;
  /** The web app's origin. Browsers on any other page are refused. */
  allowedOrigin: string;
  /** How often open connections have their access checked again (role, membership, session). */
  accessCheckMs: number;
}

export interface Realtime {
  port: number;
  /** Resolves when row events from Redis are relayed (step 4.5); waits while Redis is down. */
  relaying: Promise<void>;
  /** Opens a postmortem for the draft job (step 6.4), in the memory its open pages share. */
  openDraft: OpenDraft;
  /**
   * Stops accepting connections, closes the open ones and saves every document, waiting at
   * most `timeoutMs`. Returns the names of documents that could not be saved in time.
   */
  stop(timeoutMs: number): Promise<string[]>;
}

/** Throws like Bun.serve, e.g. with `code: "EADDRINUSE"` when the port is taken. */
export function startRealtime({
  port,
  address,
  allowedOrigin,
  accessCheckMs,
}: RealtimeOptions): Realtime {
  const authorization = new Authorization();
  const agents = new AgentPresence();
  const hocuspocus = new Hocuspocus({
    name: "incidex-realtime",
    quiet: true,
    extensions: [authorization, new Persistence(), agents],
  });
  authorization.watch(hocuspocus, accessCheckMs);
  agents.attach(hocuspocus);
  const relay = new Relay(agents, authorization);
  const relaying = relay.start(hocuspocus);

  const server = Bun.serve<SocketData>({
    port,
    hostname: address,
    async fetch(request, server) {
      // For Docker's health check and the deploy workflow. Public, so it never says why. Redis
      // does not count: without it, documents still work.
      if (new URL(request.url).pathname === "/health") {
        const { ok } = await checkHealth();
        return Response.json(
          { status: ok ? "ok" : "unavailable" },
          { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
        );
      }
      // A browser always sends Origin with a WebSocket, and it cannot be faked by a page. Each
      // document also needs a token (authorization.ts), which another site cannot get: this
      // is a second wall, and it turns such sockets away before any work. Programs (tests,
      // later server jobs) send no Origin.
      const origin = request.headers.get("origin");
      if (origin !== null && origin !== allowedOrigin) {
        return new Response("This origin may not connect.\n", { status: 403 });
      }
      if (server.upgrade(request, { data: { request } })) return undefined;
      return new Response("Incidex realtime: connect with a WebSocket.\n", {
        status: 426,
        headers: { Upgrade: "websocket" },
      });
    },
    websocket: {
      // Bun's default is 16 MB. The editor keeps documents far smaller (DOCUMENT_MAX_SIZE), so a
      // bigger message is not from our page; Bun closes that socket with 1009.
      maxPayloadLength: MAX_MESSAGE_BYTES,
      open(ws) {
        ws.data.connection = hocuspocus.handleConnection(ws, ws.data.request);
      },
      message(ws, message) {
        // Yjs messages are binary. A text frame is not one of ours.
        if (typeof message === "string") {
          ws.close(1003, "Binary messages only");
          return;
        }
        ws.data.connection?.handleMessage(
          new Uint8Array(
            message.buffer,
            message.byteOffset,
            message.byteLength,
          ),
        );
      },
      close(ws, code, reason) {
        ws.data.connection?.handleClose({ code, reason });
      },
      // Bun pings idle sockets; an answer counts as activity, as in Hocuspocus's own server.
      pong(ws) {
        ws.data.connection?.touch();
      },
    },
  });

  async function stop(timeoutMs: number): Promise<string[]> {
    // No new connections. Open sockets stay until Hocuspocus closes them below.
    void server.stop();
    authorization.stop();
    void relay.stop();
    agents.stop();
    const allUnloaded = new Promise<void>((resolve) => {
      hocuspocus.configuration.extensions.push({
        async afterUnloadDocument({ instance }) {
          if (instance.getDocumentsCount() === 0) resolve();
        },
      });
      if (hocuspocus.getDocumentsCount() === 0) resolve();
    });
    // Closing the last connection of a document saves it at once; flushing saves the rest.
    // A document is unloaded only after it is saved (Persistence keeps unsaved ones).
    hocuspocus.closeConnections();
    hocuspocus.flushPendingStores();
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      allUnloaded,
      new Promise((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
    clearTimeout(timer);
    return [...hocuspocus.documents.keys()];
  }

  return {
    port: server.port ?? port,
    relaying,
    openDraft: (name) => openDraftDocument(hocuspocus, name),
    stop,
  };
}
