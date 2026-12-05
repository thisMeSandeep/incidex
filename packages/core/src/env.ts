import { loadRootEnv } from "@incidex/db";
import { z } from "zod";

// Server configuration, read and checked on first use rather than at import, so that
// `next build` (which imports this code but serves no requests) needs no secrets.

const databaseSchema = z.object({ DATABASE_URL: z.url() });

/**
 * An optional variable. Empty counts as unset: `NAME=` in a .env file and Docker Compose's
 * `${NAME:-}` both pass "", which means "not configured", not "configured as nothing".
 */
function optional<T extends z.ZodType>(schema: T) {
  return z.preprocess(
    (value) => (value === "" ? undefined : value),
    schema.optional(),
  );
}

const authSchema = z.object({
  // Signs session cookies and encrypts OAuth tokens. Generate: openssl rand -base64 32
  BETTER_AUTH_SECRET: z.string().min(32),
  // The app's public origin, for example http://localhost:3000. Also used in email links.
  BETTER_AUTH_URL: z.url(),
  // GitHub login is turned on only when both are set.
  GITHUB_CLIENT_ID: optional(z.string().min(1)),
  GITHUB_CLIENT_SECRET: optional(z.string().min(1)),
});

const emailSchema = z.object({
  // Without these, emails are printed to the server console instead of sent (local dev).
  RESEND_API_KEY: optional(z.string().min(1)),
  // A sender address on the domain verified in Resend: "invites@mail.example.com" or
  // "Incidex <invites@mail.example.com>". A bare domain is not an address.
  EMAIL_FROM: optional(
    z
      .string()
      .regex(
        /^(?:[^<>]+<[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>|[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+)$/,
        'must be an address like invites@your-domain or "Incidex <invites@your-domain>"',
      ),
  ),
});

function reader<T extends z.ZodType>(schema: T): () => z.output<T> {
  let cached: z.output<T> | undefined;
  return () => {
    if (cached === undefined) {
      loadRootEnv();
      const result = schema.safeParse(process.env);
      if (!result.success) {
        throw new Error(
          `Invalid environment (see .env.example):\n${z.prettifyError(result.error)}`,
        );
      }
      cached = result.data;
    }
    return cached as z.output<T>;
  };
}

/** The web app's origin alone, for apps/realtime: it checks browsers' Origin, without secrets. */
const appSchema = z.object({
  BETTER_AUTH_URL: authSchema.shape.BETTER_AUTH_URL,
});

/** Shared by apps/web (signs document tokens) and apps/realtime (checks them), step 4.2. */
const realtimeSchema = z.object({
  // Not BETTER_AUTH_SECRET: the realtime server never holds the key to session cookies.
  // Generate: openssl rand -base64 32
  REALTIME_TOKEN_SECRET: z.string().min(32),
});

/** Redis (step 4.5): pub/sub for live row updates. */
const redisSchema = z.object({
  // Local Docker Compose by default; production sets it (docker-compose.prod.yml).
  REDIS_URL: optional(z.url()).transform(
    (url) => url ?? "redis://127.0.0.1:6379",
  ),
});

/** Only what the database needs, so core's tests run without auth or email secrets. */
export const databaseEnv = reader(databaseSchema);
export const realtimeEnv = reader(realtimeSchema);
export const redisEnv = reader(redisSchema);
export const authEnv = reader(authSchema);
export const emailEnv = reader(emailSchema);
const appEnv = reader(appSchema);

/**
 * The web app's origin (scheme, host and port), such as http://localhost:3000: what a browser
 * on its pages sends as `Origin`. Throws if BETTER_AUTH_URL is missing or not a URL.
 */
export function appOrigin(): string {
  return new URL(appEnv().BETTER_AUTH_URL).origin;
}
