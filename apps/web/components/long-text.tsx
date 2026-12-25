"use client";

import { searchWords } from "@incidex/shared";
import { ChevronDownIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Highlight } from "@/components/highlight";
import { hiddenMatch } from "@/lib/hidden-match";

const CLAMP = { 1: "line-clamp-1", 3: "line-clamp-3" };

/**
 * What a person or agent wrote, as plain text: shown, never run as HTML. Only its first line (or
 * three) until someone opens it, but a search always shows what it found. The button is at the
 * end of the first line, so it stays under the pointer when the text opens and closes.
 */
export function LongText({
  text,
  search = "",
  lines = 1,
  className = "",
}: {
  text: string;
  search?: string;
  lines?: keyof typeof CLAMP;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  const paragraph = useRef<HTMLParagraphElement>(null);
  const id = useId();
  const found = hiddenMatch(text, searchWords(search).words);
  const whole = open || found;
  useEffect(() => {
    const element = paragraph.current;
    if (!element || whole) return;
    // Also called once at the start, and when a new text or width changes what fits.
    const observer = new ResizeObserver(() =>
      setCut(element.scrollHeight > element.clientHeight + 1),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [whole]);
  // A changed text can have the same size: measured again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: when the text changes
  useEffect(() => {
    const element = paragraph.current;
    if (element && !whole) {
      setCut(element.scrollHeight > element.clientHeight + 1);
    }
  }, [text]);
  return (
    <div className={`flex items-start gap-3 ${className}`}>
      <p
        ref={paragraph}
        id={id}
        className={`min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere ${whole ? "" : CLAMP[lines]}`}
      >
        <Highlight text={text} search={search} />
      </p>
      {(cut || open) && !found && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="flex h-5 shrink-0 cursor-pointer items-center gap-0.5 rounded-sm font-sans text-[13px] font-medium text-muted-foreground transition-colors duration-150 ease-quiet hover:text-foreground pointer-coarse:-my-3 pointer-coarse:h-11"
        >
          {open ? "Show less" : "Show more"}
          <ChevronDownIcon
            aria-hidden="true"
            className={`size-3.5 transition-transform duration-150 ease-quiet motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
          />
        </button>
      )}
    </div>
  );
}
