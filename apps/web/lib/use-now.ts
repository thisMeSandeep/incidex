import { useEffect, useState } from "react";

/** The time, once a minute, for "Open for 2h 10m" on a page that stays open. */
export function useNow(fromServer: number): number {
  const [now, setNow] = useState(fromServer);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
