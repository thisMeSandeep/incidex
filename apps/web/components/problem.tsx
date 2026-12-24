import type { ReactNode } from "react";

/** What went wrong, in words, and at least one way on. For the not-found and error pages. */
export function Problem({
  icon,
  title,
  children,
  actions,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
  actions: ReactNode;
}) {
  return (
    <div className="flex max-w-md flex-col items-start gap-5 wrap-anywhere">
      <span className="flex size-10 items-center justify-center rounded-lg bg-secondary [&_svg]:size-5">
        {icon}
      </span>
      <div className="flex flex-col gap-1.5">
        <h1 className="text-2xl font-medium tracking-tight">{title}</h1>
        <div className="flex flex-col gap-1.5 text-sm text-pretty text-muted-foreground">
          {children}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">{actions}</div>
    </div>
  );
}

/** A page with only the logo and a problem on it, for where the app's frame cannot be. */
export function ProblemPage({
  logo,
  children,
}: {
  logo: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-start justify-center gap-10 px-4 py-16">
      {logo}
      {children}
    </main>
  );
}
