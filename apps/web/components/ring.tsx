import { useId } from "react";

/**
 * The logo's ring as scenery, on the pages seen before the app: sign-in and the landing page.
 * What the page is about (a form, the product) is the square in its gap. In the logo's own units,
 * 32 wide: set the size of one with --u, and the place with the other classes. The square's lower
 * left corner is 3 units right of the ring's centre and 3 above it, so a box in the gap puts it at
 * left and bottom -19 units. Never put text on it.
 */
export function Ring({ className }: { className: string }) {
  // Next.js keeps the page you came from in the document, so fixed ids could appear twice.
  const id = useId();
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      className={`pointer-events-none absolute -z-10 size-[calc(32*var(--u))] max-w-none ${className}`}
    >
      <defs>
        {/* Three folds: light under each edge, deepest just inside the next. The last stop
            softens that edge over about a pixel. */}
        <radialGradient
          id={`${id}folds`}
          gradientUnits="userSpaceOnUse"
          cx="16"
          cy="16"
          r="2.1667"
          spreadMethod="repeat"
        >
          <stop offset="0.1" stopColor="var(--fold-light)" />
          <stop offset="0.985" stopColor="var(--fold-deep)" />
          <stop offset="1" stopColor="var(--fold-light)" />
        </radialGradient>
        {/* Strong at the gap, fading into the page at the far end. */}
        <linearGradient
          id={`${id}fade`}
          gradientUnits="userSpaceOnUse"
          x1="16"
          y1="6"
          x2="5"
          y2="25"
        >
          <stop offset="0.25" stopColor="white" />
          <stop offset="1" stopColor="white" stopOpacity="0.15" />
        </linearGradient>
        <mask id={`${id}mask`}>
          <rect width="32" height="32" fill={`url(#${id}fade)`} />
        </mask>
      </defs>
      <path
        mask={`url(#${id}mask)`}
        fill={`url(#${id}folds)`}
        d="M16 3.03A12.97 12.97 0 1 0 28.97 16H22.5A6.5 6.5 0 1 1 16 9.5Z"
      />
    </svg>
  );
}
