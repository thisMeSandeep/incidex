// The parts of an incident's page, each with its own address: ?tab=findings.
export const INCIDENT_TABS = {
  timeline: "Timeline",
  findings: "Findings",
  notes: "Notes",
  actions: "Action items",
  fixes: "Fixes",
} as const;
export type IncidentTab = keyof typeof INCIDENT_TABS;

/** Where an address without a tab leads, or with one nobody knows. */
const FIRST: IncidentTab = "timeline";

export function readTab(params: URLSearchParams): IncidentTab {
  const asked = params.get("tab") ?? "";
  return Object.hasOwn(INCIDENT_TABS, asked) ? (asked as IncidentTab) : FIRST;
}

/** `search` with this tab in it. What else it holds (the timeline's filters) is kept. */
export function tabSearch(search: string, tab: IncidentTab): string {
  const params = new URLSearchParams(search);
  if (tab === FIRST) params.delete("tab");
  else params.set("tab", tab);
  return `?${params}`;
}
