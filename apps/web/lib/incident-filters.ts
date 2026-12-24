// The incident list's filters live in its URL, so they survive a refresh and can be shared.
import {
  INCIDENT_STATUSES,
  type IncidentStatus,
  SEVERITIES,
  type Severity,
} from "@incidex/shared";

export interface IncidentFilters {
  statuses: IncidentStatus[];
  severities: Severity[];
  q: string;
}

/** What the URL asks for, for the controls. Anyone can edit a URL: unknown values are dropped. */
export function readFilters(params: URLSearchParams): IncidentFilters {
  const status = params.getAll("status");
  const severity = params.getAll("severity");
  return {
    statuses: INCIDENT_STATUSES.filter((s) => status.includes(s)),
    severities: SEVERITIES.filter((s) => severity.includes(s)),
    q: params.get("q")?.trim() ?? "",
  };
}

/** The list's URL with these filters. No cursor: other filters start at the first page. */
export function filtersHref(
  base: string,
  { statuses, severities, q }: IncidentFilters,
) {
  const params = new URLSearchParams();
  for (const status of statuses) params.append("status", status);
  for (const severity of severities) params.append("severity", severity);
  if (q) params.set("q", q);
  return params.size > 0 ? `${base}?${params}` : base;
}
