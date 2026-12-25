"use client";

import { useSearchParams } from "next/navigation";
import {
  filtersHref,
  type IncidentFilters,
  readFilters,
  readPage,
} from "@/lib/incident-filters";

/** What the address bar says now. The hook can be a moment behind it. */
const current = () => readFilters(new URLSearchParams(window.location.search));

/**
 * What the list shows, kept in the URL. It changes through the browser's history and not the
 * router: the page is not rendered again, so nothing loses its focus or flickers, and the list
 * fetches its own rows.
 */
export function useView() {
  const params = useSearchParams();
  return {
    filters: readFilters(params),
    page: readPage(params),
    /** Replaces: Back leaves the list, instead of undoing the filters one by one. */
    change(next: Partial<IncidentFilters>, page = 1) {
      const url = filtersHref(
        window.location.pathname,
        { ...current(), ...next },
        page,
      );
      window.history.replaceState(null, "", url);
    },
    /** A step in the history: Back returns to the page before. */
    goTo(page: number) {
      const url = filtersHref(window.location.pathname, current(), page);
      window.history.pushState(null, "", url);
    },
    current,
  };
}
