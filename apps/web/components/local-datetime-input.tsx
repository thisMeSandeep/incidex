"use client";

import { useEffect, useRef, useState } from "react";
import { inputClass } from "@/components/action-form";

/** "2026-11-19T10:30" in the browser's time zone, as a datetime-local input expects. */
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * A date and time picked in the viewer's own time zone, submitted as an ISO instant under
 * `name`. The server knows only UTC, so the browser does the conversion.
 *
 * - The visible field is filled in after loading: the server renders before it knows the
 *   viewer's time zone (the same reason as LocalTime).
 * - Until the person changes it, the exact `defaultIso` is submitted (not one rounded to the
 *   minute), so an edit form's `original_<name>` matches and the field counts as unchanged.
 * - React resets a form after its action. The reset restores the visible field's default, and
 *   the submitted value goes back to `defaultIso` with it, so an add form never reuses the
 *   previous entry's time.
 */
export function LocalDateTimeInput({
  id,
  name,
  defaultIso = "",
  label,
  invalid,
}: {
  /** For a <label htmlFor>. */
  id?: string;
  name: string;
  defaultIso?: string;
  label: string;
  invalid?: boolean;
}) {
  const visible = useRef<HTMLInputElement>(null);
  const [iso, setIso] = useState(defaultIso);

  useEffect(() => {
    const input = visible.current;
    if (!input) return;
    input.defaultValue = defaultIso ? toLocalInput(defaultIso) : "";
    input.value = input.defaultValue;
    setIso(defaultIso);
    const onReset = () => setIso(defaultIso);
    input.form?.addEventListener("reset", onReset);
    return () => input.form?.removeEventListener("reset", onReset);
  }, [defaultIso]);

  return (
    <>
      <input
        ref={visible}
        id={id}
        type="datetime-local"
        aria-label={label}
        aria-invalid={invalid}
        onChange={(e) => {
          const d = new Date(e.target.value);
          setIso(Number.isNaN(d.getTime()) ? "" : d.toISOString());
        }}
        className={inputClass}
      />
      <input type="hidden" name={name} value={iso} />
    </>
  );
}
