import { type ReactNode, useId } from "react";
import { Button } from "@/components/ui/button";

/** One part of the incident. The heading can take the focus when a row that had it is gone. */
export function Card({
  id,
  icon,
  title,
  about,
  action,
  children,
}: {
  id?: string;
  icon?: ReactNode;
  title: string;
  /** Beside the title: how many, how far. */
  about?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  const generated = useId();
  const heading = id ?? generated;
  return (
    <section
      aria-labelledby={heading}
      className="min-w-0 rounded-xl border bg-card"
    >
      <div className="flex min-h-12 items-center justify-between gap-3 py-2 pr-2.5 pl-4">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 text-sm [&_svg]:size-4">
          {icon}
          <h2
            id={heading}
            tabIndex={-1}
            className="text-base font-semibold outline-hidden"
          >
            {title}
          </h2>
          {about && (
            <span className="text-muted-foreground tabular-nums">{about}</span>
          )}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** The one line of a list with nothing in it. */
export function Nothing({ children }: { children: ReactNode }) {
  return (
    <p className="border-t px-4 py-4 text-sm text-pretty text-muted-foreground">
      {children}
    </p>
  );
}

/** A list whose search or filters leave nothing: says so, with the way out. */
export function NoMatch({
  what,
  onClear,
}: {
  what: string;
  onClear: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-t p-4 text-sm text-muted-foreground">
      <p role="status">No {what} match.</p>
      <Button
        variant="outline"
        size="sm"
        className="text-foreground"
        onClick={onClear}
      >
        Clear filters
      </Button>
    </div>
  );
}
