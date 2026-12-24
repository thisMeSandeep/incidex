import { cn } from "cn";
import type { ComponentProps } from "react";

/**
 * How every field looks (inputs, selects, textareas). Focus darkens the 1px border and adds no
 * ring; an error turns it red. outline-hidden, not outline-none: it keeps an outline that only
 * Windows high-contrast mode draws, where border colours are ignored. 16px on touch screens,
 * or iOS zooms the page in when the field gets focus.
 */
const fieldClass =
  "min-w-0 rounded-md border border-input bg-card px-3 py-2 text-sm font-normal text-foreground outline-hidden transition-colors duration-150 ease-quiet placeholder:text-muted-foreground focus:border-muted-foreground disabled:cursor-not-allowed disabled:opacity-45 aria-invalid:border-destructive pointer-coarse:text-base";

function Input({ className, ...props }: ComponentProps<"input">) {
  return (
    <input
      data-slot="input"
      className={cn(fieldClass, "h-9 pointer-coarse:h-11", className)}
      {...props}
    />
  );
}

export { fieldClass, Input };
