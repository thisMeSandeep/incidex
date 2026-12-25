"use client";

// The solutions linked to this incident, kept live (step 5.1): one an agent records through
// record_solution appears here without a refresh. Recording and editing happen on the
// solution pages; this list only shows them.
import { byCreatedAt } from "@incidex/shared";
import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useRef } from "react";
import { Avatar } from "@/components/avatar";
import { Card, Nothing } from "@/components/card";
import { buttonVariants } from "@/components/ui/button";
import { Writers } from "@/components/writers";
import { useArrivals } from "@/lib/use-arrivals";
import { ListProblem } from "./live-incident";
import { useTabRows } from "./panels";
import { Part } from "./similar-incidents";
import { useLiveRows } from "./use-live-rows";
import { useMore } from "./use-more";

/** A solution as JSON carries it: dates as ISO strings. */
export interface SolutionRow {
  id: string;
  incidentId: string | null;
  title: string;
  rootCause: string;
  fix: string;
  link: string;
  tags: string[];
  createdById: string;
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
  hint,
  onCount,
}: {
  slug: string;
  incidentId: string;
  initial: SolutionRow[];
  canRecord: boolean;
  /** While there is none: what else could help. */
  hint: ReactNode;
  onCount: (count: number) => void;
}) {
  const live = useLiveRows({
    entity: "solution",
    incidentId,
    url: `/api/w/${encodeURIComponent(slug)}/incidents/${encodeURIComponent(incidentId)}/solutions`,
    read: readSolutions,
    initial,
    order: byCreatedAt,
  });
  const list = useRef<HTMLUListElement>(null);
  useArrivals(list, live.rows);
  useTabRows("fixes", live.rows);
  const count = live.rows.length;
  useEffect(() => onCount(count), [onCount, count]);
  // Newest first, so one that arrives is not behind "Show more".
  const { items, more } = useMore([...live.rows].reverse(), 5, "solutions");

  return (
    <Card
      title="Solution"
      about={count > 1 ? count : undefined}
      action={
        canRecord && (
          <Link
            href={`/w/${slug}/solutions/new?incident=${incidentId}`}
            className={buttonVariants({ size: "sm" })}
          >
            <PlusIcon aria-hidden="true" />
            Add solution
          </Link>
        )
      }
    >
      <ListProblem live={live} what="the solutions" />
      {count === 0 ? (
        <Nothing>
          No solution recorded yet. Write down what fixed this, and it is
          suggested when something similar happens.{hint}
        </Nothing>
      ) : (
        <ul ref={list}>
          {items.map((solution) => (
            <li
              key={solution.id}
              data-row={solution.id}
              className="flex items-start gap-3 border-t px-4 py-3.5 text-sm"
            >
              <Avatar
                id={solution.createdById}
                name={solution.createdByName}
                type={solution.createdByType}
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5 pt-0.5">
                <Link
                  href={`/w/${slug}/solutions/${solution.id}`}
                  className="font-medium wrap-anywhere decoration-input underline-offset-4 hover:underline"
                >
                  {solution.title}
                </Link>
                <p className="text-[13px] wrap-anywhere">
                  <Writers row={solution} />
                </p>
                {solution.rootCause && (
                  <Part name="Root cause" text={solution.rootCause} />
                )}
                <Part name="Fix" text={solution.fix} />
                {solution.link && (
                  <a
                    href={solution.link}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="text-[13px] break-all text-link underline underline-offset-2"
                  >
                    {solution.link}
                  </a>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {more}
    </Card>
  );
}
