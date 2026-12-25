import { type RefObject, useEffect } from "react";

/**
 * Keeps the height of a bar that sticks in `--bar-height`: it depends on the screen, the pointer
 * and what the bar says. What sticks below it and what scrolls to a place (globals.css) must know.
 * The bar also needs `data-bar`.
 */
export function useBarHeight(bar: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = bar.current;
    if (!element) return;
    const root = document.documentElement.style;
    const observer = new ResizeObserver(() =>
      root.setProperty("--bar-height", `${element.offsetHeight}px`),
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.removeProperty("--bar-height");
    };
  }, [bar]);
}
