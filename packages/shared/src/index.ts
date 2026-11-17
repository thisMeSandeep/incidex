import { z } from "zod";

export const SEVERITIES = ["SEV1", "SEV2", "SEV3", "SEV4"] as const;

// The message tells the caller (a person or an agent) exactly what to fix.
export const severitySchema = z.enum(SEVERITIES, {
  error: `severity must be one of ${SEVERITIES.join(", ")}`,
});

export type Severity = z.infer<typeof severitySchema>;
