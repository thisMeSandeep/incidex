import Link from "next/link";
import { type ReactNode, useId } from "react";
import { Logo } from "@/components/logo";

/**
 * The frame of every page seen before the app: sign-in, sign-up, verify email and invite. The
 * logo is a ring with a square set into its gap; here the ring fills the page and the card is
 * the square. All text is on the card or the plain page, never on the ring.
 */
export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <main className="relative isolate flex flex-1 flex-col overflow-clip">
      <Ring />
      <Link href="/" className="m-5 self-start md:mx-10 md:my-8">
        <Logo className="h-6" />
      </Link>
      {/* The bottom padding is the logo row's height, so the card is centred on the page. */}
      <div className="flex flex-1 flex-col items-center justify-center px-4 pt-4 pb-10 md:items-start md:pt-0 md:pb-22 md:pl-[calc(var(--card-x)-12.5rem)] md:[--card-x:66%] lg:[--card-x:62%]">
        <div className="flex w-full max-w-100 min-w-0 flex-col gap-6 rounded-[20px] border bg-card p-6 wrap-anywhere sm:p-8">
          {children}
        </div>
      </div>
    </main>
  );
}

/**
 * The ring, in the logo's own units (32 wide; --u is the size of one). From 768px its gap is
 * where the logo has it, three units from the card. It is placed by the page, not by the card,
 * so it stays still when an error makes the card taller. On phones only its lower left part
 * shows, above the card, and it scales with the screen to stay clear of the logo.
 */
function Ring() {
  // Next.js keeps the page you came from in the document, so fixed ids could appear twice.
  const id = useId();
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      className="pointer-events-none absolute -z-10 size-[calc(32*var(--u))] max-w-none [--u:4.3vw] max-md:top-[calc(-17*var(--u))] max-md:right-[calc(-17*var(--u))] md:top-[calc(50%-8.5*var(--u))] md:left-[calc(var(--card-x)-12.5rem-19*var(--u))] md:[--card-x:66%] md:[--u:34px] lg:[--card-x:62%] lg:[--u:44px]"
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

/** Title and one line under it, the same on every card. */
export function AuthHeading({
  icon,
  title,
  children,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      {icon && (
        <span className="mb-3 flex size-10 items-center justify-center rounded-lg bg-secondary [&_svg]:size-5">
          {icon}
        </span>
      )}
      <h1 className="text-2xl font-medium tracking-tight">{title}</h1>
      {children && (
        <p className="text-sm text-pretty text-muted-foreground">{children}</p>
      )}
    </div>
  );
}

/** The card's shape while a form loads, so it does not open empty and then jump. */
export function AuthSkeleton({
  title,
  rows,
}: {
  title?: string;
  rows: number;
}) {
  return (
    <>
      {title && <AuthHeading title={title} />}
      <div
        aria-hidden="true"
        className="flex animate-pulse flex-col gap-4 motion-reduce:animate-none"
      >
        {Array.from({ length: rows }, (_, row) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed, identical rows
          <div key={row} className="h-9 rounded-md bg-secondary" />
        ))}
      </div>
      <p role="status" className="sr-only">
        Loading…
      </p>
    </>
  );
}
