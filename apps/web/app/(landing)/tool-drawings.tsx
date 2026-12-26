// What each agent tool does, in thin lines. They share the page's own shapes: the dots of a
// timeline, the logo's ring, and its square, which is the saved fix. `line` parts are drawn as
// someone scrolls to them, and the parts with a name of their own move while the tile plays
// (both in landing.css).
import type { ReactNode } from "react";

function Drawing({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 160 100"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      aria-hidden="true"
      className="h-auto w-full max-w-40 overflow-visible"
    >
      {children}
    </svg>
  );
}

const line = { className: "line", pathLength: 1 };
const faint = { className: "opacity-35" };
const solid = { fill: "currentColor", stroke: "none" };
/** Hides the line that passes behind it. */
const hollow = { className: "fill-card" };

/** One known fix among many, under a lens. */
export function SearchDrawing() {
  return (
    <Drawing>
      <g {...faint}>
        {[7, 31, 119, 143].map((x) => (
          <rect key={x} x={x} y="38" width="10" height="10" />
        ))}
      </g>
      <rect x="73" y="36" width="14" height="14" {...solid} className="pop" />
      <g className="lens">
        <path d="M99 62A27 27 0 1 0 61 24A27 27 0 0 0 99 62L122 85" {...line} />
      </g>
    </Drawing>
  );
}

/** Something happened, and it goes out to everyone. */
export function IncidentDrawing() {
  return (
    <Drawing>
      <path d="M8 50H152" {...faint} />
      <circle cx="80" cy="50" r="38" {...hollow} stroke="none" />
      <circle cx="80" cy="50" r="38" {...faint} strokeDasharray="1.5 4" />
      <circle cx="80" cy="50" r="23" {...line} />
      <circle cx="80" cy="50" r="6" className="wave opacity-0" />
      <circle cx="80" cy="50" r="6" {...solid} className="beat" />
    </Drawing>
  );
}

/** The next line of the timeline. */
export function TimelineDrawing() {
  return (
    <Drawing>
      <path d="M44 6V74" {...faint} />
      <g {...faint}>
        <path d="M62 20H122M62 48H108" />
      </g>
      <circle cx="44" cy="20" r="5" {...hollow} />
      <path d="M44 53V76" {...line} />
      <path d="M62 80H130" pathLength={1} className="line write" />
      <circle cx="44" cy="80" r="5.5" {...solid} className="drop" />
      <circle cx="44" cy="48" r="5" {...hollow} />
    </Drawing>
  );
}

const EVIDENCE = [10, 30, 70, 90].map((y) => `M16 ${y}C64 ${y} 62 50 102 50`);

/** Pieces of evidence that lead to one cause. */
export function FindingDrawing() {
  return (
    <Drawing>
      <g {...faint}>
        {EVIDENCE.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      <path d="M16 50H140" {...line} />
      {/* A dash of no length with round ends: a dot that can travel along its path. */}
      {[...EVIDENCE, "M16 50H102"].map((d) => (
        <path
          key={d}
          d={d}
          pathLength={1}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray="0 2"
          className="travel opacity-0"
        />
      ))}
      <circle cx="104" cy="50" r="6" className="gather fill-card" />
      <circle cx="143" cy="50" r="4" {...solid} className="pop" />
    </Drawing>
  );
}

/** The logo: the square is the fix, kept in the ring. */
export function SolutionDrawing() {
  return (
    <Drawing>
      <circle cx="80" cy="50" r="38" {...faint} strokeDasharray="1.5 4" />
      <g className="full-circle">
        <path d="M80 22A28 28 0 1 0 108 50" {...line} />
      </g>
      <rect x="87" y="26" width="17" height="17" {...solid} className="set" />
    </Drawing>
  );
}

/** A passage offered for a page, not yet part of it. */
export function SuggestionDrawing() {
  return (
    <Drawing>
      <path d="M50 6H110V94H50Z" {...faint} />
      <path d="M60 18H100M60 27H90M60 74H100M60 83H84" {...faint} />
      <g className="offer">
        <rect x="38" y="38" width="84" height="25" {...hollow} stroke="none" />
        <rect x="38" y="38" width="84" height="25" strokeDasharray="4 3" />
        <g className="quarter">
          <path d="M80 44.5V56.5M74 50.5H86" {...line} />
        </g>
      </g>
    </Drawing>
  );
}
