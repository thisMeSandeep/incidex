"use client";

import { type Ref, useEffect, useRef, useState } from "react";
import { SearchField } from "@/components/search-field";

/** Long enough to finish a word, short enough to feel immediate. */
const TYPING_MS = 250;

/** A search that applies while someone types, for a list whose words live in the URL. */
export function TypedSearch({
  ref,
  label,
  placeholder,
  value,
  current,
  onSearch,
}: {
  ref?: Ref<HTMLInputElement>;
  label: string;
  placeholder: string;
  /** The words in the URL, as the page last read them. */
  value: string;
  /** The words in the URL now. */
  current: () => string;
  onSearch: (words: string) => void;
}) {
  const [text, setText] = useState(value);
  const sent = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // The words changed elsewhere (Back, "Clear filters"). Compared with the address bar: an earlier
  // value of our own can still arrive here while someone types on.
  // biome-ignore lint/correctness/useExhaustiveDependencies: when the words in the URL change
  useEffect(() => {
    const now = current();
    if (now === sent.current) return;
    clearTimeout(timer.current);
    sent.current = now;
    setText(now);
  }, [value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <SearchField
      ref={ref}
      label={label}
      placeholder={placeholder}
      value={text}
      onChange={(typed) => {
        setText(typed);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          sent.current = typed.trim();
          onSearch(sent.current);
        }, TYPING_MS);
      }}
    />
  );
}
