import { z } from "zod";

export const SEVERITIES = ["SEV1", "SEV2", "SEV3", "SEV4"] as const;

// The message tells the caller (a person or an agent) exactly what to fix.
export const severitySchema = z.enum(SEVERITIES, {
  error: `severity must be one of ${SEVERITIES.join(", ")}`,
});

export type Severity = z.infer<typeof severitySchema>;

/** One message per field, from a failed safeParse. For forms (and later MCP error results). */
export function firstFieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "form");
    out[field] ??= issue.message;
  }
  return out;
}

// --- Accounts ---------------------------------------------------------------------------
// Used by the sign-up and log-in forms, and by Better Auth's config in packages/core.

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export const signUpSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter your name")
    .max(100, "Name must be at most 100 characters"),
  email: z.email("Enter a valid email address"),
  password: z
    .string()
    .min(
      PASSWORD_MIN_LENGTH,
      `Password must be at least ${PASSWORD_MIN_LENGTH} characters`,
    )
    .max(
      PASSWORD_MAX_LENGTH,
      `Password must be at most ${PASSWORD_MAX_LENGTH} characters`,
    ),
});

export type SignUpInput = z.infer<typeof signUpSchema>;

// Log-in checks only that fields are filled: the length rules belong to sign-up, and a
// detailed error here would tell an attacker which part was wrong.
export const signInSchema = z.object({
  email: z.email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});

export type SignInInput = z.infer<typeof signInSchema>;

// --- Incidents --------------------------------------------------------------------------

// In lifecycle order; the database enum keeps this order, so ORDER BY status follows it.
export const INCIDENT_STATUSES = [
  "investigating",
  "identified",
  "mitigated",
  "resolved",
] as const;

export const incidentStatusSchema = z.enum(INCIDENT_STATUSES, {
  error: `status must be one of ${INCIDENT_STATUSES.join(", ")}`,
});

export type IncidentStatus = z.infer<typeof incidentStatusSchema>;
