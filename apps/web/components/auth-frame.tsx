import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/logo";
import { Ring } from "@/components/ring";
import { Loading, Skeleton } from "@/components/skeleton";

/**
 * The frame of every page seen before the app: sign-in, sign-up, verify email and invite. The
 * logo is a ring with a square set into its gap; here the ring fills the page and the card is
 * the square. All text is on the card or the plain page, never on the ring.
 */
export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <main className="relative isolate flex flex-1 flex-col overflow-clip">
      {/* From 768px its gap is where the logo has it, three units from the card. It is placed by
          the page, not by the card, so it stays still when an error makes the card taller. On
          phones only its lower left part shows, above the card, and it scales with the screen to
          stay clear of the logo. */}
      <Ring className="[--u:4.3vw] max-md:top-[calc(-17*var(--u))] max-md:right-[calc(-17*var(--u))] md:top-[calc(50%-8.5*var(--u))] md:left-[calc(var(--card-x)-12.5rem-19*var(--u))] md:[--card-x:66%] md:[--u:34px] lg:[--card-x:62%] lg:[--u:44px]" />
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
    <Loading>
      {title ? (
        <AuthHeading title={title} />
      ) : (
        <Skeleton className="h-8 w-2/3" />
      )}
      <div className="flex flex-col gap-4">
        {Array.from({ length: rows }, (_, row) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: identical rows that never move
          <Skeleton key={row} className="h-9" />
        ))}
      </div>
    </Loading>
  );
}
