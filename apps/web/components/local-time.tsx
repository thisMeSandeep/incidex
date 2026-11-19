"use client";

import { useEffect, useState } from "react";

/**
 * A time in the viewer's own time zone. The server does not know it (it renders in UTC), so
 * the server sends UTC and the browser replaces it after loading.
 */
export function LocalTime({ value }: { value: Date | string }) {
  const iso = new Date(value).toISOString();
  const [text, setText] = useState(`${iso.slice(0, 16).replace("T", " ")} UTC`);
  useEffect(() => {
    setText(
      new Date(iso).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    );
  }, [iso]);
  return <time dateTime={iso}>{text}</time>;
}
