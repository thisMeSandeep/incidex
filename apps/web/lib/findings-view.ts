// Which findings are shown: a search and the kinds, and how they live in the URL.
import { FINDING_KINDS, type FindingKind } from "@incidex/shared";
import { matches } from "./matches";

export const KIND_LABELS: Record<FindingKind, string> = {
  hypothesis: "Hypothesis",
  root_cause: "Root cause",
};

export interface FindingsView {
  q: string;
  /** None chosen means any. */
  kinds: FindingKind[];
}
export const ALL_FINDINGS: FindingsView = { q: "", kinds: [] };

export function readFindingsView(params: URLSearchParams): FindingsView {
  const kinds = params.getAll("findings-kind");
  return {
    q: (params.get("findings-q") ?? "").slice(0, 200),
    kinds: FINDING_KINDS.filter((kind) => kinds.includes(kind)),
  };
}

/** `search` with this view in it. What else it holds is kept. */
export function writeFindingsView(search: string, view: FindingsView): string {
  const params = new URLSearchParams(search);
  for (const name of ["findings-q", "findings-kind"]) params.delete(name);
  const q = view.q.trim();
  if (q) params.set("findings-q", q);
  for (const kind of view.kinds) params.append("findings-kind", kind);
  return params.size > 0 ? `?${params}` : "";
}

export function inFindingsView(
  finding: {
    kind: FindingKind;
    statement: string;
    evidence: string;
    createdByName: string;
    updatedByName: string | null;
  },
  { q, kinds }: FindingsView,
): boolean {
  if (kinds.length > 0 && !kinds.includes(finding.kind)) return false;
  return matches(q, [
    finding.statement,
    finding.evidence,
    KIND_LABELS[finding.kind],
    finding.createdByName,
    finding.updatedByName,
  ]);
}
