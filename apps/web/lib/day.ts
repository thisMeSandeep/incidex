const DAY = 24 * 60 * 60_000;

/**
 * A time as the timeline shows it: the day for a heading, the clock beside the event, and both
 * in full. The server does not know the reader's zone and language: without `local`, UTC.
 */
export function eventTime(iso: string, now: number, local: boolean) {
  const at = new Date(iso);
  const locale = local ? undefined : "en";
  const zone = local ? {} : { timeZone: "UTC" };
  const sameYear = at.getFullYear() === new Date(now).getFullYear();
  const dayOf = (date: Date) =>
    date.toLocaleDateString(locale, {
      weekday: "long",
      day: "numeric",
      month: "long",
      ...(sameYear ? {} : { year: "numeric" }),
      ...zone,
    });
  const day = dayOf(at);
  const near = !local
    ? ""
    : day === dayOf(new Date(now))
      ? "Today, "
      : day === dayOf(new Date(now - DAY))
        ? "Yesterday, "
        : "";
  const clock = at.toLocaleTimeString(locale, {
    hour: "2-digit",
    minute: "2-digit",
    ...zone,
  });
  return {
    day: near + day,
    clock: local ? clock : `${clock} UTC`,
    full: at.toLocaleString(locale, {
      dateStyle: "full",
      timeStyle: "medium",
      ...zone,
    }),
  };
}
