const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "4m", "2h 10m", "3d": how long something took or has lasted. Never negative. */
export function duration(ms: number): string {
  if (ms < MINUTE) return "under 1m";
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)}m`;
  if (ms < DAY) {
    const minutes = Math.floor((ms % HOUR) / MINUTE);
    return `${Math.floor(ms / HOUR)}h${minutes ? ` ${minutes}m` : ""}`;
  }
  return `${Math.floor(ms / DAY)}d`;
}

/** "3 days", "5 hours": for a heading. Undefined under an hour, when it says nothing yet. */
export function longDuration(ms: number): string | undefined {
  const [n, unit] =
    ms >= DAY ? [Math.floor(ms / DAY), "day"] : [Math.floor(ms / HOUR), "hour"];
  if (n < 1) return undefined;
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

/** How long ago, in the same words. A start a few seconds ahead (clock skew) is "just now". */
export function ago(from: Date, now: number): string {
  const ms = now - from.getTime();
  return ms < MINUTE ? "just now" : `${duration(ms)} ago`;
}
