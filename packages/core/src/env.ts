import { loadRootEnv } from "@incidex/db";
import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.url(),
  // Signs session cookies and encrypts tokens. Generate with: openssl rand -base64 32
  BETTER_AUTH_SECRET: z.string().min(32),
  // The app's public origin, for example http://localhost:3000
  BETTER_AUTH_URL: z.url(),
  // GitHub login is turned on only when both are set.
  GITHUB_CLIENT_ID: z.string().min(1).optional(),
  GITHUB_CLIENT_SECRET: z.string().min(1).optional(),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

/**
 * Server configuration, read and checked on first use rather than at import, so that
 * `next build` (which imports this code but serves no requests) needs no secrets.
 */
export function env(): Env {
  if (!cached) {
    loadRootEnv();
    const result = envSchema.safeParse(process.env);
    if (!result.success) {
      throw new Error(
        `Invalid environment (see .env.example):\n${z.prettifyError(result.error)}`,
      );
    }
    cached = result.data;
  }
  return cached;
}
