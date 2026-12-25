"use client";

import type { ReactNode } from "react";

/** The look of a filter: also for one that opens a menu, with `chosenChip` when it is set. */
export const chip =
  "flex h-7.5 cursor-pointer items-center gap-1.5 rounded-full border border-input bg-card px-3 text-[13px] text-muted-foreground transition-colors duration-150 ease-quiet select-none hover:bg-secondary aria-pressed:border-link aria-pressed:bg-link-tint aria-pressed:font-medium aria-pressed:text-link pointer-coarse:h-11";
export const chosenChip =
  "border-link bg-link-tint font-medium text-link hover:bg-link-tint";

/** The choices of one filter. */
export function ChipGroup({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for form fields; these are buttons
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {children}
    </div>
  );
}

/** One choice, on or off. */
export function Chip({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={chip}
    >
      {children}
    </button>
  );
}
