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

/** The incident table, whose title and filters are already there. */
export function RowsSkeleton() {
  return (
    <Loading>
      <div className="divide-y divide-border rounded-xl border bg-card">
        <div className="hidden h-11 @3xl:block" />
        {rows(6).map((row) => (
          <div
            key={row}
            className="flex h-17 items-center gap-8 px-4 @3xl:h-12"
          >
            <Skeleton className="h-4 flex-1" />
            <Skeleton className="hidden h-4 w-1/3 @3xl:block" />
            <Skeleton className="h-3 w-14" />
          </div>
        ))}
      </div>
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

/** One incident: its title, the bar with its status, its tabs and one card. */
export function IncidentSkeleton() {
  return (
    <div data-wide className="@container">
      <Loading>
        <Skeleton className="h-4 w-20" />
        <div className="flex flex-col gap-2.5">
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-7.5 w-32 rounded-full" />
          <Skeleton className="h-7.5 w-16 rounded-full" />
          <Skeleton className="h-7.5 w-24 rounded-full" />
        </div>
        <div className="flex gap-5">
          {rows(5).map((row) => (
            <Skeleton key={row} className="h-5 w-16" />
          ))}
        </div>
        <Skeleton className="h-96 rounded-xl" />
      </Loading>
    </div>
  );
}

/** The postmortem: its title, the bar, and the text beside its outline. */
export function PostmortemSkeleton() {
  return (
    <div data-wide className="@container">
      <Loading>
        <Skeleton className="h-4 w-40" />
        <h1 className="text-[22px] leading-tight font-medium tracking-tight @xl:text-[28px]">
          Postmortem
        </h1>
        <Skeleton className="h-7.5 w-full" />
        <div className="grid gap-x-12 @4xl:grid-cols-[minmax(0,1fr)_13rem]">
          <Skeleton className="mx-auto h-150 w-full max-w-3xl rounded-xl" />
          <div className="hidden flex-col gap-4 @4xl:flex">
            {rows(7).map((row) => (
              <Skeleton key={row} className="h-4 w-32" />
            ))}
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
