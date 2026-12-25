"use client";

import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { cn } from "cn";
import type { ReactNode } from "react";

const Popover = PopoverPrimitive.Root;
const PopoverTrigger = PopoverPrimitive.Trigger;
const PopoverTitle = PopoverPrimitive.Title;

function PopoverContent({
  children,
  className,
  align = "end",
}: {
  children: ReactNode;
  className?: string;
  align?: "start" | "center" | "end";
}) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Positioner
        className="z-50 outline-hidden"
        align={align}
        sideOffset={6}
      >
        <PopoverPrimitive.Popup
          className={cn(
            "max-h-(--available-height) w-64 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-lg border bg-popover p-3 text-sm text-popover-foreground shadow-float outline-hidden transition-opacity duration-100 ease-quiet data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none",
            className,
          )}
        >
          {children}
        </PopoverPrimitive.Popup>
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  );
}

export { Popover, PopoverContent, PopoverTitle, PopoverTrigger };
