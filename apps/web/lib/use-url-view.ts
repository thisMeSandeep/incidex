"use client";

import { useSearchParams } from "next/navigation";
import { readPage } from "./incident-filters";

/**
 * What a list that fetches its own rows shows, kept in the URL. It changes through the browser's
 * history and not the router: the page is not rendered again, so nothing loses its focus or
 * flickers. `read` drops what makes no sense; `href` writes a view and a page.
 */
export function useUrlView<F extends object>(
  read: (params: URLSearchParams) => F,
  href: (base: string, filters: F, page?: number) => string,
) {
  const params = useSearchParams();
  /** What the address bar says now. The hook can be a moment behind it. */
  const current = () => read(new URLSearchParams(window.location.search));
  return {
    filters: read(params),
    page: readPage(params),
    /** Replaces: Back leaves the list, instead of undoing the filters one by one. */
    change(next: Partial<F>, page = 1) {
      const url = href(
        window.location.pathname,
        { ...current(), ...next },
        page,
      );
      window.history.replaceState(null, "", url);
    },
    /** A step in the history: Back returns to the page before. */
    goTo(page: number) {
      const url = href(window.location.pathname, current(), page);
      window.history.pushState(null, "", url);
    },
    current,
  };
}
