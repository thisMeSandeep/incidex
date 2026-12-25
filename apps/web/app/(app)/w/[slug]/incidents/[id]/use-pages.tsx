"use client";

// What the long lists of the incident page share: pages, and the rows that stay in view.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pager } from "@/components/pager";
import { PAGE_SIZES } from "@/lib/incident-filters";
import { pageOf, readPaging, writePaging } from "@/lib/paging";
import { useAddressState } from "@/lib/use-address-state";

/**
 * Rows that a filter must not hide: one someone edits, or just added or changed. Until they change
 * the view, it would seem lost.
 */
export function useStaying() {
  const [editing, setEditing] = useState<ReadonlySet<string>>(new Set());
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const keep = useCallback(
    (id: string) => setKept((ids) => new Set(ids).add(id)),
    [],
  );
  const onEditing = useCallback(
    (id: string, open: boolean) => {
      if (open) keep(id);
      setEditing((ids) => {
        const next = new Set(ids);
        if (open) next.add(id);
        else next.delete(id);
        return next;
      });
    },
    [keep],
  );
  return {
    editing,
    has: (id: string) => kept.has(id) || editing.has(id),
    keep,
    onEditing,
    /** The person changed the view: only open forms stay. */
    forget: () => setKept(new Set()),
  };
}

/** One page of rows already filtered and sorted, with the way to the others. */
export function usePages<T extends { id: string }>(
  all: T[],
  {
    list,
    what,
    usual,
    editing,
    headingId,
  }: {
    /** Its name in the URL. */
    list: string;
    /** Its rows, in words. */
    what: string;
    /** Rows per page until someone chooses. */
    usual: number;
    editing: ReadonlySet<string>;
    headingId: string;
  },
) {
  const [paging, change] = useAddressState(
    (params) => readPaging(params, list, usual),
    (search, state) => writePaging(search, list, state, usual),
  );
  const { page, pages, items } = useMemo(
    () => pageOf(all, paging, editing),
    [all, paging, editing],
  );

  // A row this person added goes where the order puts it, which can be another page.
  const [wanted, setWanted] = useState<string>();
  useEffect(() => {
    if (!wanted) return;
    const at = all.findIndex((row) => row.id === wanted);
    if (at === -1) return;
    setWanted(undefined);
    change({ page: Math.floor(at / paging.rows) + 1 });
  }, [wanted, all, paging.rows, change]);

  return {
    items,
    toFirst: () => change({ page: 1 }),
    /** Goes to the page with this row, as soon as the list has it. */
    reveal: setWanted,
    pager: all.length > (PAGE_SIZES[0] ?? 0) && (
      <Pager
        page={page}
        pages={pages}
        limit={paging.rows}
        total={all.length}
        what={what}
        onPage={(to) => {
          change({ page: to });
          // Read from the top, not from where the last page ended.
          document
            .getElementById(headingId)
            ?.scrollIntoView({ block: "start" });
        }}
        onLimit={(rows) =>
          // The first row on screen stays on the page.
          change({
            rows,
            page: Math.floor(((page - 1) * paging.rows) / rows) + 1,
          })
        }
      />
    ),
  };
}
