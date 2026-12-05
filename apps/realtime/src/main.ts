// The realtime server, at ws://127.0.0.1:3004 (`bun run dev` starts it).
import { appOrigin } from "@incidex/core";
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

// Loopback by default: there is no authentication until step 4.2, and plain ws:// would show
// everything to the network.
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

let realtime: Realtime;
try {
  realtime = startRealtime({
    port: port.data,
    address: address.data,
    allowedOrigin,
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

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    // A second Ctrl-C does not cut the save short; the time limit below ends it.
    if (stopping) return;
    stopping = true;
    // Under Docker's 10-second grace period, so the log line below is written.
    const unsaved = await realtime.stop(8_000);
    if (unsaved.length > 0) {
      console.error(
        `Stopped with ${unsaved.length} document(s) not saved: ${unsaved.join(", ")}`,
      );
      process.exit(1);
    }
    process.exit(0);
  });
}
