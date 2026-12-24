import type { ReactNode } from "react";
import { Logo } from "@/components/logo";

// What a page looks like while its data is on the way: its title at once, and grey shapes where
// the rest will be, so nothing jumps when it arrives.

/** One grey shape. Give it a size. */
export function Skeleton({ className }: { className: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-md bg-secondary-hover motion-reduce:animate-none ${className}`}
    />
  );
}

/** Says "Loading…" to screen readers, once for all the shapes. */
export function Loading({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-6">
      {children}
      <p role="status" className="sr-only">
        Loading…
      </p>
    </div>
  );
}

/** Keys for rows that are all the same and never change order. */
const rows = (count: number) =>
  Array.from({ length: count }, (_, i) => `row-${i}`);

const Title = ({ children }: { children?: string }) =>
  children ? (
    <h1 className="text-2xl font-semibold">{children}</h1>
  ) : (
    <Skeleton className="h-8 w-2/3" />
  );

/** A title and a card of rows. */
export function ListSkeleton({
  title,
  search = false,
}: {
  title: string;
  /** The page has a search row above the list. */
  search?: boolean;
}) {
  return (
    <Loading>
      <Title>{title}</Title>
      {search && <Skeleton className="h-9 w-full" />}
      <CardOfRows />
    </Loading>
  );
}

/** A card of rows, for a list whose title is already there. */
export function RowsSkeleton() {
  return (
    <Loading>
      <CardOfRows />
    </Loading>
  );
}

function CardOfRows() {
  return (
    <div className="divide-y divide-border rounded-xl border bg-card">
      {rows(5).map((row) => (
        <div key={row} className="flex flex-col gap-2.5 p-3.5">
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-3 w-3/4" />
        </div>
      ))}
    </div>
  );
}

/** The overview: the lead incident, and two lists beside it. */
export function OverviewSkeleton() {
  return (
    <div data-wide className="@container">
      <Loading>
        <Title>Overview</Title>
        <div className="grid items-start gap-3 @3xl:grid-cols-[1.65fr_1fr]">
          <Skeleton className="h-96 rounded-xl" />
          <div className="flex flex-col gap-3">
            <Skeleton className="h-56 rounded-xl" />
            <Skeleton className="h-36 rounded-xl" />
          </div>
        </div>
      </Loading>
    </div>
  );
}

/** A title, fields and a button. */
export function FormSkeleton({ title }: { title: string }) {
  return (
    <Loading>
      <Title>{title}</Title>
      <div className="flex max-w-xl flex-col gap-5">
        {rows(3).map((row) => (
          <div key={row} className="flex flex-col gap-2">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-9 w-full" />
          </div>
        ))}
        <Skeleton className="h-9 w-32 rounded-full" />
      </div>
    </Loading>
  );
}

/** A page about one thing: its name is not known yet, so the title is a shape too. */
export function DetailSkeleton({ title }: { title?: string }) {
  return (
    <Loading>
      <Skeleton className="h-4 w-24" />
      <Title>{title}</Title>
      <div className="flex flex-col gap-2.5">
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-4 w-1/2" />
      </div>
      {rows(3).map((row) => (
        <div key={row} className="flex flex-col gap-3">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-24 w-full rounded-lg" />
        </div>
      ))}
    </Loading>
  );
}

/** The sidebar, or the phone's bar, in its final size. */
export function SidebarSkeleton() {
  return (
    <>
      <div className="flex h-14 items-center border-b px-4 md:hidden">
        <Logo />
      </div>
      <div
        data-rail
        className="sticky top-0 hidden h-dvh w-58 shrink-0 flex-col gap-5 border-r p-3 rail:w-15.25 md:flex"
      >
        <div className="flex h-9 items-center px-2 rail:overflow-hidden">
          <Logo />
        </div>
        {rows(5).map((row) => (
          <Skeleton key={row} className="mx-2 h-5" />
        ))}
      </div>
    </>
  );
}
