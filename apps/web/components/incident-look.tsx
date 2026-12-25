// Draws a status and a severity, the same on every page. Names and colours: lib/incident-config.ts.
import type { IncidentStatus, Severity } from "@incidex/shared";
import { Badge } from "@/components/ui/badge";
import { SEVERITY_CONFIG, STATUS_CONFIG } from "@/lib/incident-config";

/** The severity's colour. Needs its name beside it. */
export function SeverityDot({ severity }: { severity: Severity }) {
  return (
    <span
      aria-hidden="true"
      className={`size-1.5 shrink-0 rounded-full ${SEVERITY_CONFIG[severity].dot}`}
    />
  );
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <Badge variant={SEVERITY_CONFIG[severity].badge}>
      <SeverityDot severity={severity} />
      {severity}
    </Badge>
  );
}

const AROUND = 2 * Math.PI * 2; // The filled part is a thick stroke on a circle of radius 2.

/** A ring that fills up as the incident moves on, then a green tick. Needs its label beside it. */
export function StatusGlyph({ status }: { status: IncidentStatus }) {
  const { colour, filled } = STATUS_CONFIG[status];
  if (status === "resolved") {
    return (
      <svg
        viewBox="0 0 14 14"
        aria-hidden="true"
        className={`size-3.5 shrink-0 ${colour}`}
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
      className={`size-3.5 shrink-0 ${colour}`}
    >
      <circle
        cx="7"
        cy="7"
        r="6"
        strokeWidth="1.5"
        strokeDasharray={status === "investigating" ? "2.2 1.57" : undefined}
      />
      {filled > 0 && (
        <circle
          cx="7"
          cy="7"
          r="2"
          strokeWidth="4"
          strokeDasharray={`${filled * AROUND} ${AROUND}`}
          transform="rotate(-90 7 7)"
        />
      )}
    </svg>
  );
}
