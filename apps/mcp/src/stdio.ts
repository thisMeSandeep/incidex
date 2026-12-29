// The MCP server over stdio, for local development. The client (a coding agent) starts this
// process and talks to it over stdin and stdout:
//
//   bun --cwd <path to incidex>/apps/mcp src/stdio.ts
import { authenticateAgentToken } from "@incidex/core";
import { agentTokenSchema } from "@incidex/shared";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { requireIncidexFolder, stop } from "./process";
import { SharedRateLimiter } from "./rate-limit";
import { createServer } from "./server";

// stdout carries the protocol: one stray line there breaks the connection.
console.log = console.info = console.debug = console.error;

requireIncidexFolder("stdio.ts");

// Which agent this is, and what it may do. The same tokens as over HTTP (app.ts). Set in the
// client's MCP configuration, so each agent has its own. The message never repeats the value.
const parsed = agentTokenSchema.safeParse(process.env.INCIDEX_AGENT_TOKEN);
if (!parsed.success) {
  stop(
    "Set INCIDEX_AGENT_TOKEN, in the MCP client's configuration for this server, to an agent token (inx_...). Create one on the Agents page of your workspace.",
  );
}
const token = parsed.data;

// The client is gone: exit now, rather than when the last idle database connection closes.
process.stdin.once("end", () => process.exit(0));
process.stdin.once("close", () => process.exit(0));

// The token is checked on every call, so a revoked one stops working while connected.
const context = {
  getCaller: () => authenticateAgentToken(token),
  limiter: new SharedRateLimiter(),
};
// A token that is not valid, or no database: it starts all the same, and every call says why.
const connect = async () =>
  createServer(
    context,
    await authenticateAgentToken(token).catch(() => undefined),
  );
serveStdio(connect, {
  onerror: (error) => console.error("MCP connection error", error),
});
console.error("Incidex MCP server running on stdio");
