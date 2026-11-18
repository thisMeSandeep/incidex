import { loadRootEnv } from "@incidex/db";
import { z } from "zod";

// Server configuration, read and checked on first use rather than at import, so that
// `next build` (which imports this code but serves no requests) needs no secrets.

const databaseSchema = z.object({ DATABASE_URL: z.url() });

const authSchema = z.object({
  // Signs session cookies and encrypts OAuth tokens. Generate: openssl rand -base64 32
  BETTER_AUTH_SECRET: z.string().min(32),
  // The app's public origin, for example http://localhost:3000. Also used in email links.
  BETTER_AUTH_URL: z.url(),
  // GitHub login is turned on only when both are set.
  GITHUB_CLIENT_ID: z.string().min(1).optional(),
  GITHUB_CLIENT_SECRET: z.string().min(1).optional(),
});

const emailSchema = z.object({
  // Without these, emails are printed to the server console instead of sent (local dev).
  RESEND_API_KEY: z.string().min(1).optional(),
  // A sender address on the domain verified in Resend: "invites@mail.example.com" or
  // "Incidex <invites@mail.example.com>". A bare domain is not an address.
  EMAIL_FROM: z
    .string()
    .regex(
      /^(?:[^<>]+<[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>|[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+)$/,
      'must be an address like invites@your-domain or "Incidex <invites@your-domain>"',
    )
    .optional(),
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

/** Only what the database needs, so core's tests run without auth or email secrets. */
export const databaseEnv = reader(databaseSchema);
export const authEnv = reader(authSchema);
export const emailEnv = reader(emailSchema);
