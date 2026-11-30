// The MCP server over stdio, for local development. The client (a coding agent) starts this
// process and talks to it over stdin and stdout:
//
//   bun --cwd <path to incidex>/apps/mcp src/stdio.ts
import { relative, resolve } from "node:path";
import { getAgentContext, NotFound } from "@incidex/core";
import { agentIdSchema } from "@incidex/shared";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createServer } from "./server";

// stdout carries the protocol: one stray line there breaks the connection.
console.log = console.info = console.debug = console.error;

// Bun has already loaded .env from the folder it was started in. Started from another
// project, that is the other project's DATABASE_URL, so stop instead of using it.
const appDir = resolve(import.meta.dirname, "..");
const root = resolve(appDir, "../..");
if (relative(root, process.cwd()).startsWith("..")) {
  stop(
    `Started from ${process.cwd()}, outside Incidex. Use: bun --cwd ${appDir} src/stdio.ts`,
  );
}

// Which agent this is. Set in the client's MCP configuration, so each agent has its own.
const identity = agentIdSchema.safeParse({
  agentId: process.env.INCIDEX_AGENT_ID,
});
if (!identity.success) {
  stop(
    "Set INCIDEX_AGENT_ID, in the MCP client's configuration for this server, to the id of an agent (a UUID from the agents table).",
  );
}
const { agentId } = identity.data;

// The client is gone: exit now, rather than when the last idle database connection closes.
process.stdin.once("end", () => process.exit(0));
process.stdin.once("close", () => process.exit(0));

serveStdio(() => createServer(getActor), {
  onerror: (error) => console.error("MCP connection error", error),
});
console.error("Incidex MCP server running on stdio");

/** Looked up on every call, so an agent removed while connected loses access. */
async function getActor() {
  try {
    return (await getAgentContext({ agentId })).actor;
  } catch (error) {
    if (error instanceof NotFound) {
      throw new NotFound(`Agent ${agentId} (INCIDEX_AGENT_ID)`);
    }
    throw error;
  }
}

function stop(message: string): never {
  console.error(`Incidex MCP server: ${message}`);
  process.exit(1);
}
