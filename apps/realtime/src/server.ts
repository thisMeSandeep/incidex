// The WebSocket server: Hocuspocus on Bun.serve. Hocuspocus's own Server class runs only on
// Node (its WebSocket adapter refuses Bun), so this file does what that class does: hand each
// socket to Hocuspocus, pass on its messages, closes and pongs, and save before stopping.
import { Hocuspocus } from "@hocuspocus/server";
import { Persistence } from "./persistence";

type ClientConnection = ReturnType<Hocuspocus["handleConnection"]>;

interface SocketData {
  request: Request;
  connection?: ClientConnection;
}

export interface RealtimeOptions {
  port: number;
  address: string;
  /** The web app's origin. Browsers on any other page are refused. */
  allowedOrigin: string;
}

export interface Realtime {
  port: number;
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
}: RealtimeOptions): Realtime {
  const hocuspocus = new Hocuspocus({
    name: "incidex-realtime",
    quiet: true,
    extensions: [new Persistence()],
  });

  const server = Bun.serve<SocketData>({
    port,
    hostname: address,
    fetch(request, server) {
      // A browser always sends Origin with a WebSocket, and it cannot be faked by a page. Until
      // step 4.2 there is no other check, so without this any web page open in the person's
      // browser could read and change notes. Programs (tests, later server jobs) send none.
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

  return { port: server.port ?? port, stop };
}
