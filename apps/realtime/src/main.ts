// The realtime server, at ws://127.0.0.1:3004 (`bun run dev` starts it).
import {
  appOrigin,
  realtimeEnv,
  startEmbeddingWorker,
  startPostmortemWorker,
} from "@incidex/core";
import { z } from "zod";
import { type Realtime, startRealtime } from "./server";

/** Ends the process with a message for the person who started it. */
function stop(message: string): never {
  console.error(`Incidex realtime server: ${message}`);
  process.exit(1);
}

const port = z.coerce
  .number()
  .int()
  .min(1)
  .max(65_535)
  .safeParse(process.env.REALTIME_PORT || 3004);
if (!port.success) stop("REALTIME_PORT must be a port number, like 3004.");

// Loopback by default: plain ws:// would show notes and tokens to the network. In production
// (step 4.9) nginx on the VM is in front of it (wss://).
const address = z
  .union([z.ipv4(), z.ipv6()])
  .safeParse(process.env.REALTIME_LISTEN_ADDRESS || "127.0.0.1");
if (!address.success) {
  stop("REALTIME_LISTEN_ADDRESS must be an IP address, like 127.0.0.1.");
}

let allowedOrigin: string;
try {
  allowedOrigin = appOrigin();
} catch {
  stop(
    "BETTER_AUTH_URL must be the web app's URL, like http://localhost:3000: only its pages may connect.",
  );
}

// Checked now, not at the first connection: without it nobody could open a document.
try {
  realtimeEnv();
} catch {
  stop(
    "REALTIME_TOKEN_SECRET must be set (at least 32 characters), the same as the web app's. Generate one with: openssl rand -base64 32",
  );
}

// How often open connections are checked again: the longest a demoted, removed or logged-out
// person keeps their access. Tests set it short.
const accessCheck = z.coerce
  .number()
  .int()
  .min(1)
  .max(3_600)
  .safeParse(process.env.REALTIME_ACCESS_CHECK_SECONDS || 60);
if (!accessCheck.success) {
  stop(
    "REALTIME_ACCESS_CHECK_SECONDS must be a whole number of seconds, 1 to 3600.",
  );
}

let realtime: Realtime;
try {
  realtime = startRealtime({
    port: port.data,
    address: address.data,
    allowedOrigin,
    accessCheckMs: accessCheck.data * 1000,
  });
} catch (error) {
  const inUse = (error as NodeJS.ErrnoException).code === "EADDRINUSE";
  stop(
    inUse
      ? `Port ${port.data} is in use. Stop the other process, or set REALTIME_PORT.`
      : String(error),
  );
}
console.error(
  `Incidex realtime server on ws://${address.data}:${realtime.port} (for pages on ${allowedOrigin})`,
);
// Not awaited: documents are served while Redis is down; live row updates start when it is up.
void realtime.relaying.then(() =>
  console.error("Relaying live row updates from Redis."),
);

// The embeddings worker (step 5.3): jobs the web app and the MCP server queue after a save.
// It shares this process, not its work: notes keep working when OpenRouter or the key fails.
const embeddings = startEmbeddingWorker();
console.error(
  embeddings
    ? `Embedding saved solutions and incidents with ${embeddings.model}.`
    : "Embeddings are off: set OPENROUTER_API_KEY to embed solutions and incidents (for search by meaning).",
);

// The postmortem worker (step 6.4): writes AI drafts into the documents this process holds.
const postmortems = startPostmortemWorker(realtime.openDraft);
console.error(
  postmortems
    ? `Writing postmortem drafts with ${postmortems.model}.`
    : "Postmortem drafts are off: set OPENROUTER_API_KEY to write them with AI.",
);

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    // A second Ctrl-C does not cut the save short; the time limit below ends it.
    if (stopping) return;
    stopping = true;
    // Under Docker's 10-second grace period, so the log line below is written.
    const [unsaved] = await Promise.all([
      realtime.stop(8_000),
      embeddings?.close(),
      // Puts a running draft back in the queue and lets go of its document, so it can be saved.
      postmortems?.close(),
    ]);
    if (unsaved.length > 0) {
      console.error(
        `Stopped with ${unsaved.length} document(s) not saved: ${unsaved.join(", ")}`,
      );
      process.exit(1);
    }
    process.exit(0);
  });
}
