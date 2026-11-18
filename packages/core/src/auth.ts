// Authentication: who is this person? (Authorization, what they may do, is `can` in 1.5.)
import { randomUUIDv7 } from "node:crypto";
import { accounts, sessions, users, verifications } from "@incidex/db";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@incidex/shared";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { getDb } from "./db";
import { env } from "./env";

function createAuth() {
  const {
    BETTER_AUTH_SECRET,
    BETTER_AUTH_URL,
    GITHUB_CLIENT_ID,
    GITHUB_CLIENT_SECRET,
  } = env();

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
      // Email verification arrives with Resend in step 1.4.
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
  const { id, name, email } = session.user;
  return { id, name, email };
}
