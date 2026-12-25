"use client";

import { CheckIcon, CopyIcon } from "lucide-react";
import { type RefObject, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * Copies `text` and says so in its own place. A browser may refuse (no permission, no https): then
 * the text on the page is selected, so that the person's own copy keys work.
 */
export function CopyButton({
  text,
  shown,
  label = "Copy",
  about,
  variant = "outline",
  onCopied,
}: {
  text: string;
  /** The element that shows the text. */
  shown: RefObject<HTMLElement | null>;
  label?: string;
  /** What is copied, for a screen reader that hears only the button. */
  about: string;
  variant?: "default" | "outline" | "ghost";
  onCopied?: () => void;
}) {
  const [state, setState] = useState<"copied" | "refused">();
  useEffect(() => {
    if (state !== "copied") return;
    const timer = setTimeout(() => setState(undefined), 2_000);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
      onCopied?.();
    } catch {
      setState("refused");
      if (shown.current) getSelection()?.selectAllChildren(shown.current);
    }
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button type="button" variant={variant} size="sm" onClick={copy}>
        {state === "copied" ? (
          <CheckIcon aria-hidden="true" className="text-success" />
        ) : (
          <CopyIcon aria-hidden="true" />
        )}
        {/* As wide as before, so nothing beside it moves. */}
        <span className="grid">
          <span
            className={`col-start-1 row-start-1 ${state === "copied" ? "invisible" : ""}`}
          >
            {label}
          </span>
          {state === "copied" && (
            <span aria-hidden="true" className="col-start-1 row-start-1">
              Copied
            </span>
          )}
        </span>
        <span className="sr-only"> {about}</span>
      </Button>
      <span
        role="status"
        className={
          state === "refused"
            ? "text-[13px] text-warning-foreground"
            : "sr-only"
        }
      >
        {state === "copied" && "Copied."}
        {state === "refused" &&
          "The browser did not allow copying. The text is selected: copy it with your keyboard."}
      </span>
    </span>
  );
}
