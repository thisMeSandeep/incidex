"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

// A panel that slides in from the left edge, over the page. A click outside or Escape closes
// it; Base UI keeps focus inside and gives it back on close.
const Sheet = DialogPrimitive.Root;
const SheetTrigger = DialogPrimitive.Trigger;

function SheetContent({
  title,
  children,
}: {
  /** For screen readers; the panel's content says it to everyone else. */
  title: string;
  children: ReactNode;
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop className="fixed inset-0 z-40 bg-black/25 transition-opacity duration-200 ease-quiet data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none dark:bg-black/60" />
      <DialogPrimitive.Popup className="fixed inset-y-0 left-0 z-40 flex w-72 max-w-[calc(100vw-3rem)] flex-col overflow-y-auto border-r bg-background pb-[env(safe-area-inset-bottom)] outline-hidden transition-transform duration-200 ease-quiet data-ending-style:-translate-x-full data-starting-style:-translate-x-full motion-reduce:transition-none">
        <DialogPrimitive.Title className="sr-only">
          {title}
        </DialogPrimitive.Title>
        {children}
        {/* Last, so the focus starts on the content; its place is still the top corner. */}
        <DialogPrimitive.Close
          render={
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close menu"
              className="absolute top-2 right-2"
            />
          }
        >
          <XIcon aria-hidden="true" />
        </DialogPrimitive.Close>
      </DialogPrimitive.Popup>
    </DialogPrimitive.Portal>
  );
}

export { Sheet, SheetContent, SheetTrigger };
