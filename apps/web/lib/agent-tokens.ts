// What the agents page says about a token (step 7.3). core decides whether it works.
import { duration } from "./duration";

const DAY = 24 * 60 * 60_000;
/** Long enough to replace it without a hurry. */
const SOON = 14 * DAY;
const UNUSED = 90 * DAY;

export const EXPIRY_CHOICES = [
  { value: "", label: "Never" },
  { value: "30", label: "In 30 days" },
  { value: "90", label: "In 90 days" },
  { value: "365", label: "In a year" },
] as const;

interface TokenTimes {
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  expiresAt: Date | null;
}

export function tokenState(token: TokenTimes, now: number) {
  const left = token.expiresAt && token.expiresAt.getTime() - now;
  const expired = left !== null && left <= 0;
  const works = !token.revokedAt && !expired;
  return {
    works,
    expired,
    expiresSoon: works && left !== null && left <= SOON,
    /** Perhaps forgotten: a token nobody needs is one that can leak. */
    unused:
      works && now - (token.lastUsedAt ?? token.createdAt).getTime() >= UNUSED,
  };
}

/** "in 90 days", "in 5h". Rounded up: a token made for 90 days says 90. */
export function until(at: Date, now: number): string {
  const ms = at.getTime() - now;
  if (ms < DAY) return `in ${duration(ms)}`;
  const days = Math.ceil(ms / DAY);
  return `in ${days} days`;
}
