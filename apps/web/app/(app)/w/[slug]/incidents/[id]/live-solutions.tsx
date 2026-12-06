"use client";

// The solutions linked to this incident, kept live (step 5.1): one an agent records through
// record_solution appears here without a refresh. Recording and editing happen on the
// solution pages; this list only shows them.
import { byCreatedAt } from "@incidex/shared";
import Link from "next/link";
import { buttonClasses } from "@/components/action-form";
import { Writers } from "@/components/writers";
import { refetchProblem, useLiveRows } from "./use-live-rows";

/** A solution as JSON carries it: dates as ISO strings. */
export interface SolutionRow {
  id: string;
  incidentId: string | null;
  title: string;
  rootCause: string;
  fix: string;
  link: string;
  tags: string[];
  createdByName: string;
  createdByType: "human" | "agent";
  updatedByName: string | null;
  updatedByType: "human" | "agent" | null;
  createdAt: string;
  updatedAt: string;
}

const readSolutions = (body: unknown) =>
  (body as { solutions: SolutionRow[] }).solutions;

export function LiveSolutions({
  slug,
  incidentId,
  initial,
  canRecord,
}: {
  slug: string;
  incidentId: string;
  initial: SolutionRow[];
  canRecord: boolean;
}) {
  const live = useLiveRows({
    entity: "solution",
    incidentId,
    url: `/api/w/${encodeURIComponent(slug)}/incidents/${encodeURIComponent(incidentId)}/solutions`,
    read: readSolutions,
    initial,
    order: byCreatedAt,
  });
  const problem = refetchProblem(live.error, "the solutions");

  return (
    <div className="flex flex-col gap-3">
      {problem && (
        <p
          role="alert"
          className="flex items-center gap-3 text-sm text-red-600"
        >
          {problem}
          <button
            type="button"
            className={buttonClasses.secondary}
            onClick={live.refetch}
          >
            Try again
          </button>
        </p>
      )}
      {live.rows.length === 0 ? (
        <p className="text-sm text-zinc-500">No solutions recorded yet.</p>
      ) : (
        <ul className="divide-y divide-zinc-200 rounded-md border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {live.rows.map((solution) => (
            <li key={solution.id} className="flex flex-col gap-1 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Link
                  href={`/w/${slug}/solutions/${solution.id}`}
                  className="font-medium break-words underline"
                >
                  {solution.title}
                </Link>
                <Writers row={solution} />
              </div>
              {solution.rootCause && (
                <p className="whitespace-pre-wrap break-words">
                  <span className="text-zinc-500">Root cause: </span>
                  {solution.rootCause}
                </p>
              )}
              <p className="whitespace-pre-wrap break-words">
                <span className="text-zinc-500">Fix: </span>
                {solution.fix}
              </p>
              {solution.link && (
                <a
                  href={solution.link}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="break-all text-zinc-500 underline"
                >
                  {solution.link}
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      {canRecord && (
        <Link
          href={`/w/${slug}/solutions/new?incident=${incidentId}`}
          className={`${buttonClasses.secondary} self-start`}
        >
          Record a solution
        </Link>
      )}
    </div>
  );
}
