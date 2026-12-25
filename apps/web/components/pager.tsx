"use client";

import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PAGE_SIZES, pageNumbers } from "@/lib/incident-filters";

/** Under the list: which rows these are, how many to show, and the way to the others. */
export function Pager({
  page,
  pages,
  limit,
  total,
  what,
  onPage,
  onLimit,
}: {
  page: number;
  pages: number;
  limit: number;
  total: number;
  /** What the rows are, for a screen reader: "incidents". */
  what: string;
  onPage: (page: number) => void;
  onLimit: (rows: number) => void;
}) {
  // At the end they are only marked as disabled: they stay in place and keep the focus.
  const step = (to: number) => {
    const off = to < 1 || to > pages;
    return {
      variant: "outline",
      size: "sm",
      "aria-disabled": off,
      onClick: () => !off && onPage(to),
      className:
        "aria-disabled:cursor-default aria-disabled:opacity-45 max-@xl:px-2",
    } as const;
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t px-4 py-2.5 text-[13px] text-muted-foreground">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {/* Heard after a search or a filter changes what is listed. */}
        <p role="status" className="tabular-nums">
          {(page - 1) * limit + 1}–{Math.min(page * limit, total)} of {total}
          <span className="sr-only"> {what}</span>
        </p>
        {total > (PAGE_SIZES[0] ?? 0) && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Rows per page: ${limit}`}
                  className="-ml-2"
                />
              }
            >
              {limit} per page
              <ChevronDownIcon aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuRadioGroup value={limit} onValueChange={onLimit}>
                {PAGE_SIZES.map((rows) => (
                  <DropdownMenuRadioItem key={rows} value={rows} closeOnClick>
                    {rows} per page
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center gap-1">
          <Button aria-label="Previous page" {...step(page - 1)}>
            <ChevronLeftIcon aria-hidden="true" />
            <span className="hidden @xl:inline">Previous</span>
          </Button>
          <span className="px-2 tabular-nums @3xl:hidden">
            Page {page} of {pages}
          </span>
          <ol className="hidden items-center gap-1 px-1 @3xl:flex">
            {pageNumbers(page, pages).map((number, i) => (
              <li key={number ?? `gap-${i}`}>
                {number === null ? (
                  <span
                    aria-hidden="true"
                    className="flex w-7.5 justify-center"
                  >
                    …
                  </span>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Page ${number}`}
                    aria-current={number === page ? "page" : undefined}
                    onClick={() => onPage(number)}
                    className="min-w-7.5 px-2 tabular-nums aria-[current]:bg-link-tint aria-[current]:text-link"
                  >
                    {number}
                  </Button>
                )}
              </li>
            ))}
          </ol>
          <Button aria-label="Next page" {...step(page + 1)}>
            <span className="hidden @xl:inline">Next</span>
            <ChevronRightIcon aria-hidden="true" />
          </Button>
        </nav>
      )}
    </div>
  );
}
