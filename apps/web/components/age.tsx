"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};

/**
 * `text` ("2h 10m ago") comes from the server, as it does not depend on the time zone. The exact
 * time in the tooltip does, so the browser adds it.
 */
export function Age({
  value,
  text,
  className = "",
}: {
  value: Date;
  text: string;
  className?: string;
}) {
  const exact = useSyncExternalStore(
    never,
    () =>
      value.toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    () => undefined,
  );
  return (
    <time
      dateTime={value.toISOString()}
      title={exact}
      className={`whitespace-nowrap tabular-nums ${className}`}
    >
      {text}
    </time>
  );
}
