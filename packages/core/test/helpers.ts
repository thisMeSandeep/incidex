import { randomUUIDv7 } from "node:crypto";
import { accounts, agents, members, sessions, users } from "@incidex/db";
import type { MemberRole } from "@incidex/shared";
import { hashPassword } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import type { Actor } from "../src/actor";
import type { SessionUser } from "../src/auth";
import { getDb } from "../src/db";
import { devOutbox } from "../src/email/mailer";
import {
  createWorkspace,
  getWorkspaceContext,
} from "../src/workspaces/service";

/**
 * A user row, as Better Auth would create it after sign-up and email confirmation, and a
 * login session for it (a day long), as after signing in.
 */
export async function makeUser(
  name: string,
  { emailVerified = true }: { emailVerified?: boolean } = {},
): Promise<SessionUser> {
  const user = {
    id: randomUUIDv7(),
    name,
    email: `${name.toLowerCase()}-${randomUUIDv7().slice(-8)}@test.local`,
    emailVerified,
  };
  await getDb().insert(users).values(user);
  const sessionId = randomUUIDv7();
  await getDb()
    .insert(sessions)
    .values({
      id: sessionId,
      userId: user.id,
      token: randomUUIDv7(),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });
  return { ...user, sessionId };
}

/** Lets a user from makeUser log in through the page (browser tests, step U.2). */
export async function givePassword(userId: string, password: string) {
  await getDb()
    .insert(accounts)
    .values({
      id: randomUUIDv7(),
      userId,
      accountId: userId,
      providerId: "credential",
      password: await hashPassword(password),
    });
}

/** Logs the session out, as Better Auth's sign-out does: its row is deleted. */
export async function endSession(sessionId: string) {
  await getDb().delete(sessions).where(eq(sessions.id, sessionId));
}

let counter = 0;

/** A new workspace with `admin` as its first admin; returns the admin's actor. */
export async function makeWorkspace(admin: SessionUser, name?: string) {
  counter += 1;
  const slug = `ws-${counter}-${randomUUIDv7().slice(-6)}`;
  await createWorkspace(admin, {
    name: name ?? `Workspace ${counter}`,
    slug,
  });
  return getWorkspaceContext(admin, slug);
}

/**
 * A new user who is already a member of the workspace with `role` (as if they had accepted
 * an invite); returns their actor.
 */
export async function addMember(
  workspace: { id: string; slug: string },
  name: string,
  role: MemberRole,
) {
  const user = await makeUser(name);
  await joinWorkspace(workspace, user, role);
  const { actor } = await getWorkspaceContext(user, workspace.slug);
  return { user, actor };
}

/** Adds an existing user, also one who already has a workspace (accepting an invite refuses). */
export async function joinWorkspace(
  workspace: { id: string },
  user: { id: string },
  role: MemberRole,
) {
  await getDb()
    .insert(members)
    .values({ workspaceId: workspace.id, userId: user.id, role });
}

/**
 * An agent in the workspace and its actor. Inserted directly: agents are created through
 * `core` from step 3.2 (token script) and 7.3 (management page). `role` stands in for the
 * token scope (3.2 maps read → viewer, read_write → responder).
 */
export async function makeAgent(
  workspace: { id: string },
  createdByUserId: string,
  name = `Agent ${randomUUIDv7().slice(-6)}`,
  role: MemberRole = "responder",
) {
  const agent = { id: randomUUIDv7(), workspaceId: workspace.id, name };
  await getDb()
    .insert(agents)
    .values({ ...agent, createdByUserId });
  const actor: Actor = {
    type: "agent",
    id: agent.id,
    workspaceId: workspace.id,
    role,
  };
  return { agent, actor };
}

/** Deletes an agent that has written nothing (one with history cannot be deleted). */
export async function deleteAgent(agentId: string) {
  await getDb().delete(agents).where(eq(agents.id, agentId));
}

/** The token from the last invite email sent to `email` (dev outbox). */
export function lastInviteToken(email: string): string {
  const mail = devOutbox.findLast((m) => m.to === email);
  const token = mail?.text.match(/\/invite\/([A-Za-z0-9_-]+)/)?.[1];
  if (!token) throw new Error(`no invite email to ${email}`);
  return token;
}

/**
 * Plays an admin demoting `userId` to viewer: changes the role in its own transaction and
 * holds it uncommitted until `release()`. Lets a test start a call while the demotion is in
 * flight, to prove the call waits for it (a deterministic version of the race).
 */
export async function holdDemotion(workspaceId: string, userId: string) {
  let changed!: () => void;
  const roleChanged = new Promise<void>((resolve) => {
    changed = resolve;
  });
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const done = getDb().transaction(async (tx) => {
    await tx
      .update(members)
      .set({ role: "viewer" })
      .where(
        and(eq(members.workspaceId, workspaceId), eq(members.userId, userId)),
      );
    changed();
    await released;
  });
  await roleChanged;
  return {
    /** Commits the demotion and waits for it. */
    commit: async () => {
      release();
      await done;
    },
  };
}

/** Whether `promise` is still pending after `ms` (i.e. blocked, not racing ahead). */
export async function stillPendingAfter(promise: Promise<unknown>, ms = 200) {
  let settled = false;
  promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  await new Promise((resolve) => setTimeout(resolve, ms));
  return !settled;
}
