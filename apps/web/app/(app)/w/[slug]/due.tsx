"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};

/** Today as "2026-12-24" where this person is. The server cannot know it. */
function localToday() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "Due Dec 22, overdue". A due day is over when it is over for the reader. */
export function Due({ date }: { date: string }) {
  const today = useSyncExternalStore(never, localToday, () => undefined);
  // The day itself, read as UTC and written as UTC, so no time zone moves it.
  const day = new Date(`${date}T00:00:00Z`).toLocaleDateString("en", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: today && !date.startsWith(today.slice(0, 4)) ? "numeric" : undefined,
  });
  // Days in this form sort as text.
  if (today && date < today) {
    return (
      <span className="text-destructive-foreground">Due {day}, overdue</span>
    );
  }
  return <span>{date === today ? "Due today" : `Due ${day}`}</span>;
}
