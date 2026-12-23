// When an extracted event happened (step 6.2). The model copies the time as the text writes it;
// this turns it into an instant, so no date or time-zone arithmetic is left to the model.
import type { ExtractedEvent } from "@incidex/ai";

type WrittenTime = Pick<
  ExtractedEvent,
  "date" | "time" | "utcOffset" | "unixTime"
>;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The instant, or null when the text gives no usable time.
 *
 * - A time without an offset was recorded in `timeZone` (the person says which).
 * - A time without a date is on the day that puts it closest to `startedAt`, and not in the
 *   future if there is a choice: a log around midnight lands on the right side of it.
 */
export function resolveTime(
  written: WrittenTime,
  {
    timeZone,
    startedAt,
    now = new Date(),
  }: { timeZone: string; startedAt: Date; now?: Date },
): Date | null {
  if (written.unixTime !== null) return fromUnix(written.unixTime);

  const time = written.time?.match(
    /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:[.,]\d+)?)?$/,
  );
  if (!time) return null;
  const msOfDay =
    (Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3] ?? 0)) *
    1000;
  const offset = written.utcOffset ? parseOffset(written.utcOffset) : undefined;
  const at = (midnight: number) =>
    offset === undefined
      ? fromWallTime(midnight + msOfDay, timeZone)
      : midnight + msOfDay - offset;

  if (written.date !== null) {
    const midnight = parseDate(written.date);
    return midnight === undefined ? null : new Date(at(midnight));
  }

  // The start's own day where the clock was, the day before and the day after.
  const localStart =
    startedAt.getTime() + (offset ?? offsetAt(startedAt.getTime(), timeZone));
  const midnight = Math.floor(localStart / DAY_MS) * DAY_MS;
  const days = [midnight - DAY_MS, midnight, midnight + DAY_MS].map(at);
  const past = days.filter((ms) => ms <= now.getTime());
  const [closest] = (past.length > 0 ? past : days).sort(
    (a, b) =>
      Math.abs(a - startedAt.getTime()) - Math.abs(b - startedAt.getTime()),
  );
  return closest === undefined ? null : new Date(closest);
}

/** The day of an instant in a time zone, as YYYY-MM-DD. */
export function dayIn(instant: Date, timeZone: string): string {
  const local = instant.getTime() + offsetAt(instant.getTime(), timeZone);
  return new Date(local).toISOString().slice(0, 10);
}

/** Seconds, milliseconds, microseconds or nanoseconds: told apart by size. */
function fromUnix(value: number): Date | null {
  let seconds = value;
  while (seconds >= 1e11) seconds /= 1000;
  // Before 2000 it was some other number (an id, a duration), not a time.
  if (!Number.isFinite(value) || seconds < 946_684_800) return null;
  return new Date(Math.round(seconds * 1000));
}

/** Midnight UTC of a real calendar day, or undefined ("2026-02-30"). */
function parseDate(date: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(ms)) return undefined;
  return new Date(ms).toISOString().startsWith(date) ? ms : undefined;
}

/** "Z", "+05:30" or "-0800" in milliseconds; undefined when it is none of them. */
function parseOffset(offset: string): number | undefined {
  if (/^(z|utc|gmt)$/i.test(offset)) return 0;
  const match = offset.match(/^([+-])(0\d|1[0-4]):?([0-5]\d)?$/);
  if (!match) return undefined;
  const minutes = Number(match[2]) * 60 + Number(match[3] ?? 0);
  return (match[1] === "-" ? -minutes : minutes) * 60_000;
}

/** How far the zone's clocks are ahead of UTC at an instant, in milliseconds. */
function offsetAt(ms: number, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
      .formatToParts(ms)
      .map(({ type, value }) => [type, Number(value)]),
  ) as Record<string, number>;
  const { year = 0, month = 1, day, hour, minute, second } = parts;
  const local = Date.UTC(year, month - 1, day, hour, minute, second);
  return local - Math.floor(ms / 1000) * 1000;
}

/**
 * The instant at which the zone's clocks showed this time (given as if it were UTC). Worked out
 * twice, because the offset has to be the one in force at the answer: it differs from the first
 * guess's near a daylight-saving change.
 */
function fromWallTime(local: number, timeZone: string): number {
  const guess = local - offsetAt(local, timeZone);
  return local - offsetAt(guess, timeZone);
}
