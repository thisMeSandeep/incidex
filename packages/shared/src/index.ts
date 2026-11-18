import { z } from "zod";

export const SEVERITIES = ["SEV1", "SEV2", "SEV3", "SEV4"] as const;

// The message tells the caller (a person or an agent) exactly what to fix.
export const severitySchema = z.enum(SEVERITIES, {
  error: `severity must be one of ${SEVERITIES.join(", ")}`,
});

export type Severity = z.infer<typeof severitySchema>;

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
