// The MCP server over HTTP, at http://127.0.0.1:3002/mcp (`bun run dev` starts it).
import { z } from "zod";
import { createApp } from "./app";
import { requireIncidexFolder, stop } from "./process";

requireIncidexFolder("http.ts");

const port = z.coerce
  .number()
  .int()
  .min(1)
  .max(65_535)
  .safeParse(process.env.MCP_PORT || 3002);
if (!port.success) stop("MCP_PORT must be a port number, like 3002.");

const { app, close } = createApp();

// Loopback only: plain HTTP would show the token to the network. In production (3.7) Caddy
// terminates HTTPS in front.
const server = app.listen(port.data, "127.0.0.1", (error?: Error) => {
  if (error) {
    const inUse = (error as NodeJS.ErrnoException).code === "EADDRINUSE";
    stop(
      inUse
        ? `Port ${port.data} is in use. Stop the other process, or set MCP_PORT.`
        : error.message,
    );
  }
  console.error(`Incidex MCP server on http://127.0.0.1:${port.data}/mcp`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    // Let calls in progress finish, but not for long: a client may hold a stream open.
    setTimeout(() => process.exit(0), 5_000).unref();
    await close();
    server.close(() => process.exit(0));
  });
}
