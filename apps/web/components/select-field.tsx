"use client";

import { useEffect, useRef, useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
}

/**
 * A dropdown for a form: use it in place of <select>. With `name` it is sent with the form, and
 * like a native field it goes back to `defaultValue` when the form is reset, which React does
 * after every action. Give it `value` instead to control it.
 */
export function SelectField<T extends string>({
  options,
  name,
  id,
  value,
  defaultValue,
  onValueChange,
  onlyPicked = false,
  disabled,
  invalid,
  label,
  describedBy,
  className,
}: {
  options: readonly SelectOption<T>[];
  name?: string;
  /** For a <label htmlFor>. Without one, give `label`. */
  id?: string;
  value?: T;
  defaultValue?: string;
  onValueChange?: (value: T) => void;
  /**
   * Change only when an option is picked from the open list. Otherwise typing a letter on the
   * closed dropdown changes it too, which is wrong where a change is saved at once.
   */
  onlyPicked?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  /** Its name, for screen readers, where no visible label names it. */
  label?: string;
  /** The id of the text that explains it. */
  describedBy?: string;
  className?: string;
}) {
  // Only what the person chose, so a new default shows as soon as there is no choice.
  const [chosen, setChosen] = useState<string>();
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const form = trigger.current?.form;
    const forget = () => setChosen(undefined);
    form?.addEventListener("reset", forget);
    return () => form?.removeEventListener("reset", forget);
  }, []);
  return (
    <Select
      items={options}
      name={name}
      disabled={disabled}
      value={value ?? chosen ?? defaultValue ?? ""}
      onValueChange={(next, details) => {
        if (next === null) return;
        if (onlyPicked && details.reason !== "item-press") {
          details.cancel();
          return;
        }
        setChosen(next);
        onValueChange?.(next as T);
      }}
    >
      <SelectTrigger
        ref={trigger}
        id={id}
        aria-label={label}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        className={className}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
