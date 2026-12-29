// Creates and revokes agent tokens from the command line, until the management page (7.3).
//
//   bun run agent:create-token --workspace acme --as ana@acme.test --agent "Claude Code" --scope read_write
//   bun run agent:revoke-token --workspace acme --as ana@acme.test [--token <token id>]
//
// Not a security boundary: whoever runs it already holds DATABASE_URL. `--as` names the member
// (admin or responder) who is accountable for the token, and that member's permissions are checked like anyone's.
import { parseArgs } from "node:util";
import type { Actor } from "../src/actor";
import {
  createAgent,
  createAgentToken,
  listAgents,
  listAgentTokens,
  revokeAgentToken,
} from "../src/agents/service";
import { getDb } from "../src/db";
import { CoreError } from "../src/errors";
import * as membersData from "../src/members/data";
import * as workspacesData from "../src/workspaces/data";

const USAGE = `Usage:
  bun run agent:create-token --workspace <slug> --as <member email> --agent <name> --scope read|read_write
  bun run agent:revoke-token --workspace <slug> --as <member email> [--token <token id>]
      without --token: lists the workspace's tokens and their ids`;

/** A mistake by the person running this: shown without a stack trace. */
class Mistake extends Error {}

async function main() {
  const { command, options } = readArguments();
  const actor = await actorFor(options.workspace, options.as);
  if (command === "create") return create(actor, options);
  if (command === "revoke") return revoke(actor, options);
  throw new Mistake(USAGE);
}

function readArguments() {
  try {
    const { positionals, values } = parseArgs({
      allowPositionals: true,
      options: {
        workspace: { type: "string" },
        as: { type: "string" },
        agent: { type: "string" },
        scope: { type: "string" },
        token: { type: "string" },
      },
    });
    return { command: positionals[0], options: values };
  } catch (error) {
    throw new Mistake(`${(error as Error).message}\n\n${USAGE}`);
  }
}

type Options = ReturnType<typeof readArguments>["options"];

async function actorFor(slug?: string, email?: string): Promise<Actor> {
  if (!slug || !email) throw new Mistake(USAGE);
  const db = getDb();
  const workspace = await workspacesData.findWorkspaceBySlug(db, slug);
  if (!workspace) throw new Mistake(`No workspace with the slug "${slug}".`);
  const members = await membersData.listMembers(db, workspace.id);
  const member = members.find(
    (m) => m.email.toLowerCase() === email.toLowerCase(),
  );
  if (!member) throw new Mistake(`${email} is not a member of "${slug}".`);
  return {
    type: "human",
    id: member.userId,
    workspaceId: workspace.id,
    role: member.role,
  };
}

async function create(actor: Actor, { agent: name, scope }: Options) {
  if (!name || !scope) throw new Mistake(USAGE);
  // Names are unique ignoring case, so a second token for "claude code" is for the same agent.
  const wanted = name.trim().toLowerCase();
  const existing = (await listAgents(actor)).find(
    (a) => a.name.toLowerCase() === wanted,
  );
  const agent = existing ?? (await createAgent(actor, { name }));
  const token = await createAgentToken(actor, { agentId: agent.id, scope });

  console.error(
    `${existing ? "Existing agent" : "New agent"} "${agent.name}", scope ${token.scope}, token id ${token.id}.
Copy the token now. It is not stored and cannot be shown again.`,
  );
  // Alone on stdout, so it can be piped.
  console.log(token.token);
}

async function revoke(actor: Actor, { token: tokenId }: Options) {
  if (!tokenId) {
    const tokens = await listAgentTokens(actor);
    console.table(
      tokens.map((t) => ({
        id: t.id,
        agent: t.agentName,
        scope: t.scope,
        created: t.createdAt.toISOString(),
        "last used": t.lastUsedAt?.toISOString() ?? "never",
        revoked: t.revokedAt?.toISOString() ?? "",
      })),
    );
    console.error("Revoke one with --token <id>.");
    return;
  }
  await revokeAgentToken(actor, { tokenId });
  console.error(`Token ${tokenId} is revoked. Its next use is refused.`);
}

try {
  await main();
  process.exit(0); // the pool would keep the process alive
} catch (error) {
  const expected = error instanceof Mistake || error instanceof CoreError;
  console.error(expected ? error.message : error);
  process.exit(1);
}
