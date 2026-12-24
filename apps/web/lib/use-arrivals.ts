import { type RefObject, useEffect, useRef } from "react";

/** Tints an element once, fading back to its own colour. */
export function flash(element: Element | null | undefined) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  element?.animate([{ backgroundColor: "var(--secondary-hover)" }], {
    duration: 1_600,
    easing: "ease-out",
  });
}

/**
 * Tints rows that arrive while the list is open, each of them once. Not a CSS animation: that
 * would play again whenever the page comes back into view or the row moves. Put the ref on the
 * list and `data-row={id}` on its rows.
 */
export function useArrivals(
  list: RefObject<HTMLElement | null>,
  rows: { id: string }[],
) {
  const seen = useRef<Set<string>>(undefined);
  useEffect(() => {
    if (!seen.current) {
      seen.current = new Set(rows.map((row) => row.id));
      return;
    }
    for (const { id } of rows) {
      if (seen.current.has(id)) continue;
      seen.current.add(id);
      flash(list.current?.querySelector(`[data-row="${id}"]`));
    }
  }, [list, rows]);
}
