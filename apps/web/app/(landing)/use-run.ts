"use client";

import { type RefObject, useEffect, useState } from "react";

/**
 * The one clock of a card that shows how a feature works, step by step. At rest it is complete:
 * `at` is `length`, also in the server's HTML. It plays once when someone scrolls to it, and again
 * when asked. Only a card still below the screen is taken back to its start, so nobody sees it go
 * empty; with reduced motion it plays only when asked. What is not there yet should keep its place
 * and stay in the page for screen readers and find-in-page: hide it with opacity.
 */
export function useRun(
  box: RefObject<HTMLElement | null>,
  length: number,
  every: number,
) {
  // Null: at rest. Not ticking: at the start, waiting to be scrolled to.
  const [run, setRun] = useState<{ at: number; ticking: boolean } | null>(null);

  useEffect(() => {
    const card = box.current;
    if (
      !card ||
      matchMedia("(prefers-reduced-motion: reduce)").matches ||
      card.getBoundingClientRect().top < window.innerHeight
    )
      return;
    setRun({ at: 0, ticking: false });
    const reached = () => {
      stopWaiting();
      // Unless it was ended in the meantime.
      setRun((now) => now && { ...now, ticking: true });
    };
    const observer = new IntersectionObserver(
      // After a fast scroll there are several entries at once: outside, then inside.
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) reached();
      },
      // When its top is well on the screen, however tall the card is.
      { rootMargin: "0px 0px -35% 0px" },
    );
    const stopWaiting = () => {
      observer.disconnect();
      card.removeEventListener("focusin", reached);
    };
    observer.observe(card);
    // The keyboard can get to a card that is only partly on the screen.
    card.addEventListener("focusin", reached);
    return stopWaiting;
  }, [box]);

  useEffect(() => {
    if (!run?.ticking) return;
    const timer = setTimeout(
      () =>
        setRun(run.at + 1 < length ? { at: run.at + 1, ticking: true } : null),
      every,
    );
    return () => clearTimeout(timer);
  }, [run, length, every]);

  return {
    at: run ? run.at : length,
    running: run !== null,
    start: () => setRun({ at: 0, ticking: true }),
    /** To the complete picture, at once. */
    finish: () => setRun(null),
  };
}
