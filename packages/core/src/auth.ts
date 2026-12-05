// Authentication: who is this person? Authorization (what they may do) is `can` in actor.ts.
// Better Auth handles identity only; workspaces and members are ours (CLAUDE.md rule 9).
import { randomUUIDv7 } from "node:crypto";
import { accounts, sessions, users, verifications } from "@incidex/db";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@incidex/shared";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createElement } from "react";
import { getDb } from "./db";
import { type Email, EmailNotSent, sendEmail } from "./email/mailer";
import { AlreadyRegisteredEmail, VerifyEmail } from "./email/templates";
import { authEnv } from "./env";

/**
 * Auth emails never throw, even when Resend is down after retries (sendEmail logs that).
 * Better Auth answers "check your inbox" the same way whether or not an account exists; on
 * POST /send-verification-email an error from here would reach the client only for a real,
 * unconfirmed account, revealing that it exists. The person recovers by pressing "Resend
 * email", or by logging in, which sends a fresh link.
 */
async function sendAuthEmail(email: Email): Promise<void> {
  try {
    await sendEmail(email);
  } catch (error) {
    // EmailNotSent is already logged by the mailer. Anything else (a template bug) is not.
    if (!(error instanceof EmailNotSent)) {
      console.error(`${email.kind} email failed before sending`, error);
    }
  }
}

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
        await sendAuthEmail({
          to: user.email,
          subject: "You already have an Incidex account",
          kind: "already-registered",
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
      // Also sent by POST /api/auth/send-verification-email ("Resend email" in the UI),
      // which Better Auth rate-limits to 3 per minute per IP.
      sendVerificationEmail: async ({ user, url }) => {
        await sendAuthEmail({
          to: user.email,
          subject: "Confirm your email for Incidex",
          kind: "verify-email",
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
  /**
   * The login session this request came with (not its secret token). Document tokens name it,
   * so the realtime server can tell when the person logged out (step 4.2).
   */
  sessionId: string;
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
  return { id, name, email, emailVerified, sessionId: session.session.id };
}
