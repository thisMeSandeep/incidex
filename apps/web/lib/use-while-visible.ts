import { useEffect, useEffectEvent } from "react";

const EVERY_MS = 60_000;
/** Coming back to the tab sooner than this shows what is there. */
const RECENT_MS = 10_000;

/**
 * Runs `refresh` once a minute while the tab is visible and online, and on coming back to it. A
 * hidden tab does nothing.
 */
export function useWhileVisible(refresh: () => void) {
  const run = useEffectEvent(refresh);
  useEffect(() => {
    let last = Date.now();
    const refreshIfOlderThan = (ms: number) => {
      if (document.hidden || !navigator.onLine || Date.now() - last < ms) {
        return;
      }
      last = Date.now();
      run();
    };
    // Timers can fire a little early, so not the full minute.
    const timer = setInterval(() => refreshIfOlderThan(EVERY_MS / 2), EVERY_MS);
    const back = () => refreshIfOlderThan(RECENT_MS);
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", back);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("online", back);
    };
  }, []);
}
