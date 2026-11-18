import { randomUUIDv7 } from "node:crypto";
import { users } from "@incidex/db";
import type { SessionUser } from "../src/auth";
import { getDb } from "../src/db";
import { devOutbox } from "../src/email/mailer";
import {
  createWorkspace,
  getWorkspaceContext,
} from "../src/services/workspaces";

/** A user row, as Better Auth would create it after sign-up and email confirmation. */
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
  return user;
}

let counter = 0;

/** A new workspace with `admin` as its first admin; returns the admin's actor. */
export async function makeWorkspace(admin: SessionUser) {
  counter += 1;
  const slug = `ws-${counter}-${randomUUIDv7().slice(-6)}`;
  await createWorkspace(admin, { name: `Workspace ${counter}`, slug });
  return getWorkspaceContext(admin, slug);
}

/** The token from the last invite email sent to `email` (dev outbox). */
export function lastInviteToken(email: string): string {
  const mail = devOutbox.findLast((m) => m.to === email);
  const token = mail?.text.match(/\/invite\/([A-Za-z0-9_-]+)/)?.[1];
  if (!token) throw new Error(`no invite email to ${email}`);
  return token;
}
