import type { ReactNode } from "react";

/** Nothing here yet: a small drawing of what belongs here, one line, and at most one action. */
export function EmptyState({
  drawing,
  title,
  children,
  action,
  className = "",
}: {
  drawing: ReactNode;
  title: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-5 rounded-xl border bg-card px-6 py-12 text-center ${className}`}
    >
      {drawing}
      <div className="flex max-w-sm flex-col gap-1.5">
        <h2 className="font-medium">{title}</h2>
        <p className="text-sm text-pretty text-muted-foreground">{children}</p>
      </div>
      {action}
    </div>
  );
}

const line = "fill-secondary-hover";

/** A postmortem that is not open yet: the headings, and the lines that will be there. */
export function PostmortemDrawing() {
  return (
    <svg viewBox="0 0 200 104" aria-hidden="true" className="h-26 w-50">
      <rect
        x="40.5"
        y=".5"
        width="119"
        height="103"
        rx="12"
        strokeDasharray="4 4"
        className="fill-card stroke-input"
      />
      {[0, 1, 2].map((part) => (
        <g key={part}>
          <rect
            x="56"
            y={16 + part * 28}
            width={[38, 30, 46][part]}
            height="6"
            rx="3"
            className="fill-faint"
          />
          <rect
            x="56"
            y={28 + part * 28}
            width={[86, 72, 80][part]}
            height="5"
            rx="2.5"
            className={line}
          />
        </g>
      ))}
    </svg>
  );
}

/** An incident as this app keeps it: how bad, what, how far along. */
export function IncidentDrawing() {
  return (
    <svg viewBox="0 0 200 104" aria-hidden="true" className="h-26 w-50">
      {/* The next one, behind. */}
      <rect
        x="16.5"
        y=".5"
        width="167"
        height="60"
        rx="10"
        strokeDasharray="4 4"
        className="fill-none stroke-input"
      />
      <rect
        x=".5"
        y="12.5"
        width="199"
        height="91"
        rx="12"
        className="fill-card stroke-input"
      />
      <rect
        x="16"
        y="27"
        width="30"
        height="12"
        rx="6"
        className="fill-destructive"
      />
      <rect x="16" y="49" width="120" height="7" rx="3.5" className={line} />
      <rect x="16" y="62" width="78" height="5" rx="2.5" className={line} />
      {[0, 1, 2, 3].map((step) => (
        <rect
          key={step}
          x={16 + step * 43}
          y="83"
          width="39"
          height="4"
          rx="2"
          className={step === 0 ? "fill-foreground" : line}
        />
      ))}
    </svg>
  );
}

/** A solution: what was wrong, and what fixed it. */
export function SolutionDrawing() {
  return (
    <svg viewBox="0 0 200 104" aria-hidden="true" className="h-26 w-50">
      <rect
        x="16.5"
        y=".5"
        width="167"
        height="60"
        rx="10"
        strokeDasharray="4 4"
        className="fill-none stroke-input"
      />
      <rect
        x=".5"
        y="12.5"
        width="199"
        height="91"
        rx="12"
        className="fill-card stroke-input"
      />
      <rect x="16" y="28" width="104" height="7" rx="3.5" className={line} />
      <rect x="16" y="42" width="140" height="5" rx="2.5" className={line} />
      <rect
        x="16"
        y="60"
        width="168"
        height="28"
        rx="8"
        className="fill-success-tint"
      />
      <path
        d="m28 74 4 4 8-9"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="fill-none stroke-success"
      />
      <rect
        x="52"
        y="71"
        width="96"
        height="6"
        rx="3"
        className="fill-success"
        opacity=".45"
      />
    </svg>
  );
}

/** An agent that can connect: its card, and its token. */
export function AgentDrawing() {
  return (
    <svg viewBox="0 0 200 104" aria-hidden="true" className="h-26 w-50">
      <rect
        x=".5"
        y="6.5"
        width="199"
        height="91"
        rx="12"
        strokeDasharray="4 4"
        className="fill-card stroke-input"
      />
      <rect
        x="16"
        y="22"
        width="28"
        height="28"
        rx="7"
        className="fill-agent-tint"
      />
      <rect
        x="23"
        y="31"
        width="14"
        height="11"
        rx="3"
        className="fill-agent"
      />
      <rect x="54" y="26" width="72" height="7" rx="3.5" className={line} />
      <rect x="54" y="40" width="48" height="5" rx="2.5" className={line} />
      <rect x="16" y="64" width="168" height="20" rx="6" className={line} />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((dot) => (
        <circle
          key={dot}
          cx={30 + dot * 12}
          cy="74"
          r="2.5"
          className="fill-faint"
        />
      ))}
    </svg>
  );
}
