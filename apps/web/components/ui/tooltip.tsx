"use client";

import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip";
import type { ReactElement, ReactNode } from "react";

/** After one tooltip was shown, the ones beside it open without the wait. */
const TooltipProvider = TooltipPrimitive.Provider;

/**
 * Names a control that shows only an icon, on hover and keyboard focus. Not on touch, and not
 * read out by itself: the control needs its own accessible name too.
 */
function Tooltip({
  label,
  disabled,
  side = "right",
  children,
}: {
  label: ReactNode;
  disabled?: boolean;
  side?: "right" | "top";
  /** The control itself, which must pass its props on to an element. */
  children: ReactElement;
}) {
  return (
    <TooltipPrimitive.Root disabled={disabled}>
      <TooltipPrimitive.Trigger render={children} />
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Positioner
          side={side}
          sideOffset={8}
          className="z-50"
        >
          <TooltipPrimitive.Popup className="rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-float transition-opacity duration-100 ease-quiet data-ending-style:opacity-0 data-instant:transition-none data-starting-style:opacity-0 motion-reduce:transition-none">
            {label}
          </TooltipPrimitive.Popup>
        </TooltipPrimitive.Positioner>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

export { Tooltip, TooltipProvider };
