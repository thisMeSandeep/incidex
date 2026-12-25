// How a status and a severity look, the same on every page.
import type { IncidentStatus, Severity } from "@incidex/shared";
import { Badge } from "@/components/ui/badge";

export const STATUS_LABELS: Record<IncidentStatus, string> = {
  investigating: "Investigating",
  identified: "Identified",
  mitigated: "Mitigated",
  resolved: "Resolved",
};

/** What each severity means, for whoever has to choose one in a hurry. */
export const SEVERITY_MEANING: Record<Severity, string> = {
  SEV1: "Critical. Most people can't use the product.",
  SEV2: "Major. An important part is broken.",
  SEV3: "Minor. Some people are affected, or there is a workaround.",
  SEV4: "Low. Nobody is affected yet.",
};

const SEVERITY_BADGE = {
  SEV1: "destructive",
  SEV2: "warning",
  SEV3: "default",
  SEV4: "outline",
} as const;

export function SeverityBadge({ severity }: { severity: Severity }) {
  return <Badge variant={SEVERITY_BADGE[severity]}>{severity}</Badge>;
}

/** How much of the ring is filled: the further along, the fuller. */
const FILLED = { investigating: 0, identified: 0.5, mitigated: 0.75 };
const AROUND = 2 * Math.PI * 2; // The filled part is a thick stroke on a circle of radius 2.

const STATUS_COLOUR = {
  investigating: "text-warning",
  identified: "text-link",
  mitigated: "text-success",
};

/** A ring that fills up as the incident moves on, then a green tick. Needs its label beside it. */
export function StatusGlyph({ status }: { status: IncidentStatus }) {
  if (status === "resolved") {
    return (
      <svg
        viewBox="0 0 14 14"
        aria-hidden="true"
        className="size-3.5 shrink-0 text-success"
      >
        <circle cx="7" cy="7" r="7" fill="currentColor" />
        <path
          d="m4.2 7.2 2 2 3.6-4"
          fill="none"
          stroke="var(--card)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
      className={`size-3.5 shrink-0 ${STATUS_COLOUR[status]}`}
    >
      <circle
        cx="7"
        cy="7"
        r="6"
        strokeWidth="1.5"
        strokeDasharray={status === "investigating" ? "2.2 1.57" : undefined}
      />
      {FILLED[status] > 0 && (
        <circle
          cx="7"
          cy="7"
          r="2"
          strokeWidth="4"
          strokeDasharray={`${FILLED[status] * AROUND} ${AROUND}`}
          transform="rotate(-90 7 7)"
        />
      )}
    </svg>
  );
}
