"use client";

import type { listIncidentsPage } from "@incidex/core";
import type { IncidentSort, SortOrder } from "@incidex/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowDownIcon, ArrowUpIcon, ChevronsUpDownIcon } from "lucide-react";
import Link from "next/link";
import { useRef } from "react";
import { Age } from "@/components/age";
import { Avatar } from "@/components/avatar";
import { Highlight } from "@/components/highlight";
import { SeverityBadge, StatusGlyph } from "@/components/incident-look";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ago, duration } from "@/lib/duration";
import { STATUS_CONFIG } from "@/lib/incident-config";
import { FIRST_ORDER, filtersHref } from "@/lib/incident-filters";
import { Pager } from "./pager";
import { useView } from "./use-view";

type Page = Awaited<ReturnType<typeof listIncidentsPage>>;
type Row = Page["items"][number];
/** As JSON carries it (dates as text), with the moment it was read: "2h ago" counts from there. */
export type IncidentsWire = Omit<Page, "items"> & {
  items: (Omit<Row, "startedAt" | "resolvedAt"> & {
    startedAt: string;
    resolvedAt: string | null;
  })[];
  at: number;
};

/** The columns, and what each order means in words. */
const COLUMNS: {
  by: IncidentSort;
  title: string;
  asc: string;
  desc: string;
}[] = [
  { by: "title", title: "Incident", asc: "A to Z", desc: "Z to A" },
  {
    by: "severity",
    title: "Severity",
    asc: "worst first",
    desc: "mildest first",
  },
  {
    by: "status",
    title: "Status",
    asc: "investigating first",
    desc: "resolved first",
  },
  { by: "commander", title: "Commander", asc: "A to Z", desc: "Z to A" },
  {
    by: "started",
    title: "Started",
    asc: "oldest first",
    desc: "newest first",
  },
  {
    by: "duration",
    title: "Duration",
    asc: "shortest first",
    desc: "longest first",
  },
];

class Refused extends Error {}

export function IncidentList({
  slug,
  initial,
  initialKey,
}: {
  slug: string;
  initial: IncidentsWire;
  /** The view the server rendered `initial` for. */
  initialKey: string;
}) {
  const { filters, page: asked, change, goTo } = useView();
  const top = useRef<HTMLDivElement>(null);
  const key = filtersHref("", filters, asked);
  const { data, error, isPlaceholderData } = useQuery({
    queryKey: ["incidents", slug, key],
    queryFn: async ({ signal }): Promise<IncidentsWire> => {
      const response = await fetch(`/api/w/${slug}/incidents${key}`, {
        signal,
        cache: "no-store",
      });
      if (response.status === 401 || response.status === 404) {
        throw new Refused();
      }
      if (!response.ok) throw new Error(`incidents: ${response.status}`);
      return response.json();
    },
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
  // Nothing before the first answer for a view the server did not render.
  const { items, total, page, pages, limit, at } = data ?? initial;
  const sort = filters.sort ?? { by: "started", order: "desc" };
  const sortBy = (by: IncidentSort, order: SortOrder) =>
    change({
      sort: by === "started" && order === "desc" ? undefined : { by, order },
    });

  return (
    <div ref={top} className="flex scroll-mt-20 flex-col gap-3">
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
      <SortMenu sort={sort} onSort={sortBy} />
      {total === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border bg-card px-4 py-10 text-sm">
          <p role="status" className="text-muted-foreground">
            No incidents match these filters.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              change({
                statuses: [],
                severities: [],
                commander: undefined,
                q: "",
              })
            }
          >
            Clear filters
          </Button>
        </div>
      ) : (
        <div
          aria-busy={isPlaceholderData}
          className="overflow-hidden rounded-xl border bg-card"
        >
          <Table aria-label="Incidents">
            <TableHeader className="hidden @3xl:table-header-group">
              <TableRow>
                {COLUMNS.map((column) => {
                  const { by, title } = column;
                  const order = sort.by === by ? sort.order : undefined;
                  const next = !order
                    ? FIRST_ORDER[by]
                    : order === "asc"
                      ? "desc"
                      : "asc";
                  const Arrow = !order
                    ? ChevronsUpDownIcon
                    : order === "asc"
                      ? ArrowUpIcon
                      : ArrowDownIcon;
                  return (
                    <TableHead
                      key={by}
                      aria-sort={
                        order && (order === "asc" ? "ascending" : "descending")
                      }
                    >
                      <button
                        type="button"
                        title={`Sort: ${column[next]}`}
                        onClick={() => sortBy(by, next)}
                        className={`-mx-2 flex h-8 cursor-pointer items-center gap-1 rounded-md px-2 transition-colors duration-150 ease-quiet hover:bg-secondary ${order ? "text-link" : ""}`}
                      >
                        {title}
                        <Arrow
                          aria-hidden="true"
                          className={`size-3.5 ${order ? "" : "text-faint"}`}
                        />
                      </button>
                    </TableHead>
                  );
                })}
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((incident) => (
                <IncidentRow
                  key={incident.id}
                  href={`/w/${slug}/incidents/${incident.id}`}
                  incident={incident}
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
      )}
    </div>
  );
}

/** On a narrow page there are no headers to press. */
function SortMenu({
  sort,
  onSort,
}: {
  sort: { by: IncidentSort; order: SortOrder };
  onSort: (by: IncidentSort, order: SortOrder) => void;
}) {
  const choices = COLUMNS.flatMap(({ by, title, ...words }) => {
    const first = FIRST_ORDER[by];
    const orders: SortOrder[] = [first, first === "asc" ? "desc" : "asc"];
    return orders.map((order) => ({
      value: `${by} ${order}`,
      text: `${title}: ${words[order]}`,
      choose: () => onSort(by, order),
    }));
  });
  const value = `${sort.by} ${sort.order}`;
  return (
    <div className="@3xl:hidden">
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
          <ChevronsUpDownIcon aria-hidden="true" />
          {choices.find((choice) => choice.value === value)?.text}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuRadioGroup
            value={value}
            onValueChange={(chosen: string) =>
              choices.find((choice) => choice.value === chosen)?.choose()
            }
          >
            {choices.map((choice) => (
              <DropdownMenuRadioItem
                key={choice.value}
                value={choice.value}
                closeOnClick
              >
                {choice.text}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/**
 * One line of six cells. On a narrow page only the title and the start keep their cells, and the
 * other facts are a line under the title.
 */
function IncidentRow({
  href,
  incident,
  search,
  now,
}: {
  href: string;
  incident: IncidentsWire["items"][number];
  search: string;
  now: number;
}) {
  const { commanderName, severity, status, excerpt } = incident;
  const startedAt = new Date(incident.startedAt);
  const lasted =
    incident.resolvedAt &&
    duration(new Date(incident.resolvedAt).getTime() - startedAt.getTime());
  const wide = "hidden @3xl:table-cell";
  // Nobody leads an open incident: that needs someone's attention.
  const missing =
    status === "resolved" ? "text-muted-foreground" : "text-warning-foreground";
  return (
    // The link covers the row, so a click anywhere opens it.
    <TableRow className="relative transition-colors duration-150 ease-quiet hover:bg-secondary">
      <TableCell className="w-full whitespace-normal @max-3xl:pr-0">
        <Link
          href={href}
          className="line-clamp-2 font-medium wrap-anywhere after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
        >
          <Highlight text={incident.title} search={search} />
        </Link>
        {excerpt && (
          <p className="mt-0.5 line-clamp-1 text-[13px] wrap-anywhere text-muted-foreground">
            …<Highlight text={excerpt} search={search} />…
          </p>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-muted-foreground @3xl:hidden">
          <SeverityBadge severity={severity} />
          <span className="flex items-center gap-1.5">
            <StatusGlyph status={status} />
            {STATUS_CONFIG[status].label}
            {lasted && ` in ${lasted}`}
          </span>
          <span
            className={`min-w-0 wrap-anywhere ${commanderName ? "" : missing}`}
          >
            <Highlight
              text={commanderName ?? "No commander"}
              search={commanderName ? search : ""}
            />
          </span>
        </div>
      </TableCell>
      <TableCell className={wide}>
        <SeverityBadge severity={severity} />
      </TableCell>
      <TableCell className={wide}>
        <span className="flex items-center gap-2">
          <StatusGlyph status={status} />
          {STATUS_CONFIG[status].label}
        </span>
      </TableCell>
      <TableCell className={wide}>
        <span className="flex items-center gap-2">
          <Avatar id={incident.commanderId} name={commanderName} />
          <span className={`max-w-40 truncate ${commanderName ? "" : missing}`}>
            <Highlight
              text={commanderName ?? "Nobody"}
              search={commanderName ? search : ""}
            />
          </span>
        </span>
      </TableCell>
      <TableCell className="text-[13px] text-muted-foreground @max-3xl:align-top">
        <Age value={startedAt} text={ago(startedAt, now)} />
      </TableCell>
      <TableCell
        className={`text-[13px] text-muted-foreground tabular-nums ${wide}`}
      >
        {lasted ?? "Still open"}
      </TableCell>
    </TableRow>
  );
}
