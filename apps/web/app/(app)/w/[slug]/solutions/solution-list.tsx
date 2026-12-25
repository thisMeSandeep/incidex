"use client";

// The table of solutions (step U.8). Its search finds words in Postgres while someone types; what
// is close in meaning comes from OpenRouter a moment later, under the table, so it can never
// delay or move the rows above it.
import type { listSolutionsPage } from "@incidex/core";
import type { SolutionSort, SortOrder } from "@incidex/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { SparklesIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Age } from "@/components/age";
import { Avatar } from "@/components/avatar";
import { Chip, ChipGroup } from "@/components/chip";
import { Highlight } from "@/components/highlight";
import { Pager } from "@/components/pager";
import { SortHead, SortMenu } from "@/components/sorting";
import { TypedSearch } from "@/components/typed-search";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ago } from "@/lib/duration";
import { toggled } from "@/lib/matches";
import {
  FIRST_ORDER,
  NO_FILTERS,
  readSolutionFilters,
  type SolutionFilters,
  solutionsHref,
} from "@/lib/solution-filters";
import { WRITERS } from "@/lib/timeline-view";
import { useUrlView } from "@/lib/use-url-view";
import { TagFilter } from "./tag-filter";

type Page = Awaited<ReturnType<typeof listSolutionsPage>>;
type Row = Omit<Page["items"][number], "createdAt"> & { createdAt: string };
/** As JSON carries it, with the moment it was read: "2h ago" counts from there. */
export type SolutionsWire = Omit<Page, "items"> & { items: Row[]; at: number };

const COLUMNS = (
  [
    { by: "title", title: "Solution", asc: "A to Z", desc: "Z to A" },
    { by: "incident", title: "Incident", asc: "A to Z", desc: "Z to A" },
    {
      by: "used",
      title: "Used",
      asc: "least used first",
      desc: "most used first",
    },
    { by: "author", title: "Recorded by", asc: "A to Z", desc: "Z to A" },
    {
      by: "created",
      title: "Recorded",
      asc: "oldest first",
      desc: "newest first",
    },
  ] as const
).map((column) => ({ ...column, first: FIRST_ORDER[column.by] }));

const WRITER_LABELS = { human: "By people", agent: "By agents" };
/** After the last letter. Each search by meaning is a paid request. */
const MEANING_MS = 600;
/** One or two letters have no meaning to compare. */
const MEANING_MIN = 3;

class Refused extends Error {}

async function get<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal, cache: "no-store" });
  if (response.status === 401 || response.status === 404) throw new Refused();
  if (!response.ok) throw new Error(`${response.status}`);
  return response.json();
}

export function SolutionList({
  slug,
  tags,
  initial,
  initialKey,
}: {
  slug: string;
  tags: { tag: string; count: number }[];
  initial: SolutionsWire;
  /** The view the server rendered `initial` for. */
  initialKey: string;
}) {
  const view = useUrlView(readSolutionFilters, solutionsHref);
  const { filters, change, goTo, current } = view;
  const top = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const key = solutionsHref("", filters, view.page);
  const { data, error, isPlaceholderData } = useQuery({
    // The view is the key, so a late answer to an earlier search is never shown for this one.
    queryKey: ["solutions", slug, key],
    queryFn: ({ signal }) =>
      get<SolutionsWire>(`/api/w/${slug}/solutions${key}`, signal),
    ...(key === initialKey && {
      initialData: initial,
      initialDataUpdatedAt: initial.at,
    }),
    // The rows on screen stay until the new ones are there.
    placeholderData: keepPreviousData,
    staleTime: 5_000,
    // No live connection here: again every minute, and on coming back to the tab.
    refetchInterval: 60_000,
    retry: (count, failure) => !(failure instanceof Refused) && count < 2,
  });
  const { items, total, page, pages, limit, at } = data ?? initial;
  const sort = filters.sort ?? { by: "created", order: "desc" };
  const sortBy = (by: SolutionSort, order: SortOrder) =>
    change({
      sort: by === "created" && order === "desc" ? undefined : { by, order },
    });
  const narrowed =
    filters.q !== "" || filters.tags.length > 0 || filters.writers.length > 0;
  const clear = () => {
    change(NO_FILTERS);
    search.current?.focus();
  };

  return (
    <div ref={top} className="flex scroll-mt-20 flex-col gap-3">
      <TypedSearch
        ref={search}
        label="Search solutions"
        placeholder="Search by error, problem, fix, tag or person"
        value={filters.q}
        current={() => current().q}
        onSearch={(q) => change({ q })}
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <ChipGroup label="Recorded by">
          {WRITERS.map((writer) => (
            <Chip
              key={writer}
              pressed={filters.writers.includes(writer)}
              onClick={() =>
                change({ writers: toggled(current().writers, writer) })
              }
            >
              {WRITER_LABELS[writer]}
            </Chip>
          ))}
        </ChipGroup>
        <TagFilter
          tags={tags}
          chosen={filters.tags}
          onToggle={(tag) => change({ tags: toggled(current().tags, tag) })}
        />
        {narrowed && (
          <Button variant="ghost" size="sm" onClick={clear}>
            <XIcon aria-hidden="true" />
            Clear
          </Button>
        )}
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-md bg-warning-tint px-3 py-2 text-sm text-warning-foreground"
        >
          {error instanceof Refused
            ? "The list can't be updated: you are signed out, or no longer a member. Reload the page."
            : "The list could not be updated, so this may be out of date. It tries again by itself."}
        </p>
      )}
      {total === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border bg-card px-4 py-10 text-sm">
          <p role="status" className="text-muted-foreground">
            {narrowed
              ? "No solution has these words and filters."
              : "No solutions yet."}
          </p>
          {narrowed && (
            <Button variant="outline" size="sm" onClick={clear}>
              Clear filters
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="@3xl:hidden">
            <SortMenu columns={COLUMNS} sort={sort} onSort={sortBy} />
          </div>
          <div
            aria-busy={isPlaceholderData}
            className="overflow-hidden rounded-xl border bg-card"
          >
            <Table aria-label="Solutions">
              <TableHeader className="hidden @3xl:table-header-group">
                <TableRow>
                  {COLUMNS.map((column) => (
                    <SortHead
                      key={column.by}
                      column={column}
                      sort={sort}
                      onSort={sortBy}
                    />
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((solution) => (
                  <SolutionLine
                    key={solution.id}
                    href={`/w/${slug}/solutions/${solution.id}`}
                    solution={solution}
                    search={filters.q}
                    now={at}
                  />
                ))}
              </TableBody>
            </Table>
            <Pager
              page={page}
              pages={pages}
              limit={limit}
              total={total}
              what="solutions"
              onPage={(to) => {
                goTo(to);
                top.current?.scrollIntoView({ block: "start" });
              }}
              onLimit={(rows) =>
                // The first row on screen stays on the page.
                change(
                  { limit: rows },
                  Math.floor(((page - 1) * limit) / rows) + 1,
                )
              }
            />
          </div>
        </>
      )}
      <SimilarInMeaning slug={slug} filters={filters} />
    </div>
  );
}

/** One line of five cells. On a narrow page the facts are a line under the title. */
function SolutionLine({
  href,
  solution,
  search,
  now,
}: {
  href: string;
  solution: Row;
  search: string;
  now: number;
}) {
  const { title, excerpt, incidentTitle, tags, usageCount } = solution;
  const { createdById, createdByName, createdByType } = solution;
  const recorded = new Date(solution.createdAt);
  const wide = "hidden @3xl:table-cell";
  return (
    // The link covers the row, so a click anywhere opens it.
    <TableRow className="relative transition-colors duration-150 ease-quiet hover:bg-secondary">
      <TableCell className="w-full whitespace-normal @max-3xl:pr-0">
        <Link
          href={href}
          className="line-clamp-2 font-medium wrap-anywhere after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
        >
          <Highlight text={title} search={search} />
        </Link>
        {excerpt && (
          <p className="mt-0.5 line-clamp-1 text-[13px] wrap-anywhere text-muted-foreground">
            …<Highlight text={excerpt} search={search} />…
          </p>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-muted-foreground empty:hidden">
          {tags.map((tag) => (
            <Badge key={tag}>
              {/* One child: a badge puts a gap between several. */}
              <span>
                <Highlight text={tag} search={search} />
              </span>
            </Badge>
          ))}
          <span className="min-w-0 wrap-anywhere @3xl:hidden">
            <Highlight text={createdByName} search={search} />
            {createdByType === "agent" && " (agent)"}
            {usageCount > 0 && ` · used ${times(usageCount)}`}
            {incidentTitle && (
              <>
                {" · "}
                <Highlight text={incidentTitle} search={search} />
              </>
            )}
          </span>
        </div>
      </TableCell>
      <TableCell className={wide}>
        {incidentTitle ? (
          <span title={incidentTitle} className="block max-w-56 truncate">
            <Highlight text={incidentTitle} search={search} />
          </span>
        ) : (
          <span className="text-muted-foreground">None</span>
        )}
      </TableCell>
      <TableCell className={`tabular-nums ${wide}`}>
        {usageCount > 0 ? (
          times(usageCount)
        ) : (
          <span className="text-muted-foreground">Not yet</span>
        )}
      </TableCell>
      <TableCell className={wide}>
        <span className="flex items-center gap-2">
          <Avatar id={createdById} name={createdByName} type={createdByType} />
          <span className="max-w-40 truncate">
            <Highlight text={createdByName} search={search} />
          </span>
          {createdByType === "agent" && (
            <span className="sr-only">(agent)</span>
          )}
        </span>
      </TableCell>
      <TableCell className="text-[13px] text-muted-foreground @max-3xl:align-top">
        <Age value={recorded} text={ago(recorded, now)} />
      </TableCell>
    </TableRow>
  );
}

const times = (count: number) => (count === 1 ? "once" : `${count} times`);

interface Similar {
  items: { id: string; title: string; fix: string }[];
  byMeaning: "used" | "off" | "unavailable";
}

/** Solutions close in meaning that the words above do not find. */
function SimilarInMeaning({
  slug,
  filters,
}: {
  slug: string;
  filters: SolutionFilters;
}) {
  const { q, tags, writers } = filters;
  const asked = solutionsHref("", { q, tags, writers });
  const [settled, setSettled] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSettled(asked), MEANING_MS);
    return () => clearTimeout(timer);
  }, [asked]);
  const wanted = q.length >= MEANING_MIN;
  const { data, isError } = useQuery({
    queryKey: ["similar-solutions", slug, settled],
    queryFn: ({ signal }) =>
      get<Similar>(`/api/w/${slug}/solutions/similar${settled}`, signal),
    enabled: wanted && settled === asked,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    // Words are enough to go on with; the next search asks again.
    retry: false,
  });
  if (!wanted) return null;
  const answer = settled === asked ? data : undefined;
  const failed = settled === asked && isError;
  const status = failed ? "unavailable" : answer?.byMeaning;
  return (
    <section
      aria-label="Similar in meaning"
      className="flex flex-col gap-3 text-sm"
    >
      <p role="status" className="text-[13px] text-muted-foreground">
        {status === undefined
          ? "Looking for solutions with a similar meaning…"
          : status === "off"
            ? "Only words are searched: search by meaning is not set up on this server."
            : status === "unavailable"
              ? "Only words were searched: search by meaning is unavailable right now."
              : answer?.items.length === 0
                ? "Nothing else is similar in meaning."
                : undefined}
      </p>
      {answer && answer.items.length > 0 && (
        <div className="rounded-xl border bg-card">
          <h2 className="flex min-h-11 items-center gap-2 px-4 font-semibold">
            <SparklesIcon aria-hidden="true" className="size-4 text-agent" />
            Similar in meaning
          </h2>
          <ul>
            {answer.items.map(({ id, title, fix }) => (
              <li
                key={id}
                className="relative border-t px-4 py-3 transition-colors duration-150 ease-quiet last:rounded-b-xl hover:bg-secondary"
              >
                <Link
                  href={`/w/${slug}/solutions/${id}`}
                  className="font-medium wrap-anywhere after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
                >
                  {title}
                </Link>
                <p className="mt-0.5 line-clamp-2 text-[13px] wrap-anywhere text-muted-foreground">
                  Fix: {fix}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
