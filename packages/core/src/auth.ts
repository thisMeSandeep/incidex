// Authentication: who is this person? Authorization (what they may do) is `can` in actor.ts.
// Better Auth handles identity only; workspaces and members are ours (CLAUDE.md rule 9).
import { randomUUIDv7 } from "node:crypto";
import { accounts, sessions, users, verifications } from "@incidex/db";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@incidex/shared";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createElement } from "react";
import { getDb } from "./db";
import { sendEmail } from "./email/mailer";
import { AlreadyRegisteredEmail, VerifyEmail } from "./email/templates";
import { authEnv } from "./env";

function createAuth() {
  const {
    BETTER_AUTH_SECRET,
    BETTER_AUTH_URL,
    GITHUB_CLIENT_ID,
    GITHUB_CLIENT_SECRET,
  } = authEnv();

  return betterAuth({
    appName: "Incidex",
    secret: BETTER_AUTH_SECRET,
    baseURL: BETTER_AUTH_URL,
    database: drizzleAdapter(getDb(), {
      provider: "pg",
      // Better Auth's model names (keys) mapped to our tables (values).
      schema: {
        user: users,
        session: sessions,
        account: accounts,
        verification: verifications,
      },
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      // No session until the address is confirmed. Invites are matched by email, so an
      // unconfirmed address must not be able to claim one.
      requireEmailVerification: true,
      // Signing up with an address that already has an account returns the same "check your
      // inbox" response (so the form does not reveal which addresses exist). The real owner
      // gets this email instead of a confirmation.
      onExistingUserSignUp: async ({ user }) => {
        await sendEmail({
          to: user.email,
          subject: "You already have an Incidex account",
          react: createElement(AlreadyRegisteredEmail, {
            name: user.name,
            url: `${BETTER_AUTH_URL}/sign-in`,
          }),
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      // Signing in with an unconfirmed address sends a fresh link.
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60 * 24, // 24 hours
      sendVerificationEmail: async ({ user, url }) => {
        await sendEmail({
          to: user.email,
          subject: "Confirm your email for Incidex",
          react: createElement(VerifyEmail, { name: user.name, url }),
        });
      },
    },
    socialProviders:
      GITHUB_CLIENT_ID && GITHUB_CLIENT_SECRET
        ? {
            github: {
              clientId: GITHUB_CLIENT_ID,
              clientSecret: GITHUB_CLIENT_SECRET,
            },
          }
        : {},
    account: {
      // GitHub's access token can act on the user's GitHub account. Store it encrypted
      // (with BETTER_AUTH_SECRET), so a database dump does not leak it.
      encryptOAuthTokens: true,
    },
    advanced: {
      // Our id columns are uuid; Better Auth's default ids are random strings.
      database: { generateId: () => randomUUIDv7() },
    },
  });
}

type Auth = ReturnType<typeof createAuth>;
let auth: Auth | undefined;

/** The Better Auth instance, created on first use (it needs the environment and database). */
export function getAuth(): Auth {
  auth ??= createAuth();
  return auth;
}

/** What the app gets to know about the logged-in person. Narrow on purpose. */
export interface SessionUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
}

/**
 * The logged-in user for a request, or null. Checks the session token against the
 * database, so a logged-out or expired session is rejected here.
 */
export async function getSessionUser(
  headers: Headers,
): Promise<SessionUser | null> {
  const session = await getAuth().api.getSession({ headers });
  if (!session) return null;
  const { id, name, email, emailVerified } = session.user;
  return { id, name, email, emailVerified };
}
