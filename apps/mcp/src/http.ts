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

// Loopback by default: plain HTTP would show tokens to the network. Only the image sets another
// address, because a container's loopback cannot be reached from outside it; there the published
// port stays on the machine's loopback, behind Caddy and its HTTPS (docker-compose.prod.yml).
const address = z
  .union([z.ipv4(), z.ipv6()])
  .safeParse(process.env.MCP_LISTEN_ADDRESS || "127.0.0.1");
if (!address.success) {
  stop("MCP_LISTEN_ADDRESS must be an IP address, like 127.0.0.1.");
}

// The host name agents use, for the check of the Host header. Lower case, as it is compared.
const publicHost = z
  .hostname()
  .toLowerCase()
  .optional()
  .safeParse(process.env.MCP_PUBLIC_HOST || undefined);
if (!publicHost.success) {
  stop(
    "MCP_PUBLIC_HOST must be a host name only, like mcp.example.com (no https://, port or path).",
  );
}

const { app, close } = createApp({ publicHost: publicHost.data });

const server = app.listen(port.data, address.data, (error?: Error) => {
  if (error) {
    const inUse = (error as NodeJS.ErrnoException).code === "EADDRINUSE";
    stop(
      inUse
        ? `Port ${port.data} is in use. Stop the other process, or set MCP_PORT.`
        : error.message,
    );
  }
  console.error(
    `Incidex MCP server on http://${address.data}:${port.data}/mcp`,
  );
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    // Let calls in progress finish, but not for long: a client may hold a stream open.
    setTimeout(() => process.exit(0), 5_000).unref();
    await close();
    server.close(() => process.exit(0));
  });
}
