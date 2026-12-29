// The audit log's filters live in its URL, like the incident list's (incident-filters.ts).
import { AUDIT_OUTCOMES, type AuditOutcome } from "@incidex/shared";

export interface AuditFilters {
  agentId?: string;
  /** Of a tool, a resource or a prompt. */
  name?: string;
  outcome?: AuditOutcome;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Anyone can edit a URL: what makes no sense is dropped. `before` starts an older page. */
export function readAuditFilters(
  params: URLSearchParams,
): AuditFilters & { before?: string } {
  const agentId = params.get("agent") ?? "";
  const name = params.get("name") ?? "";
  const before = params.get("before") ?? "";
  const outcome = AUDIT_OUTCOMES.find((o) => o === params.get("outcome"));
  return {
    ...(UUID.test(agentId) && { agentId }),
    ...(/^[\w-]{1,100}$/.test(name) && { name }),
    ...(outcome && { outcome }),
    ...(UUID.test(before) && { before }),
  };
}

export function auditHref(
  base: string,
  { agentId, name, outcome }: AuditFilters,
  before?: string,
): string {
  const params = new URLSearchParams();
  if (agentId) params.set("agent", agentId);
  if (name) params.set("name", name);
  if (outcome) params.set("outcome", outcome);
  if (before) params.set("before", before);
  return params.size > 0 ? `${base}?${params}` : base;
}

export const OUTCOME_CONFIG: Record<
  AuditOutcome,
  { label: string; badge: "success" | "destructive" | "warning" | "outline" }
> = {
  ok: { label: "Done", badge: "success" },
  replayed: { label: "Repeated", badge: "outline" },
  error: { label: "Failed", badge: "destructive" },
  limited: { label: "Too many calls", badge: "warning" },
};
