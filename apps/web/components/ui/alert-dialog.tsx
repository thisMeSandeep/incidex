"use client";

import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog";
import type { ComponentProps } from "react";

// A dialog that asks a question: a click outside does not answer it, Escape means no. Only
// fades, over 150 ms. Base UI keeps focus inside and gives it back on close.
const AlertDialog = AlertDialogPrimitive.Root;
const AlertDialogClose = AlertDialogPrimitive.Close;

const fade =
  "transition-opacity duration-150 ease-quiet data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none";

function AlertDialogContent({ children }: { children: React.ReactNode }) {
  return (
    <AlertDialogPrimitive.Portal>
      <AlertDialogPrimitive.Backdrop
        className={`fixed inset-0 z-50 bg-black/25 dark:bg-black/60 ${fade}`}
      />
      <AlertDialogPrimitive.Popup
        className={`fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-2 overflow-y-auto rounded-xl border bg-popover p-5 text-popover-foreground shadow-float outline-hidden ${fade}`}
      >
        {children}
      </AlertDialogPrimitive.Popup>
    </AlertDialogPrimitive.Portal>
  );
}

function AlertDialogTitle(
  props: ComponentProps<typeof AlertDialogPrimitive.Title>,
) {
  return (
    <AlertDialogPrimitive.Title
      className="text-base font-medium break-words"
      {...props}
    />
  );
}

function AlertDialogDescription(
  props: ComponentProps<typeof AlertDialogPrimitive.Description>,
) {
  return (
    <AlertDialogPrimitive.Description
      className="text-sm leading-relaxed text-muted-foreground"
      {...props}
    />
  );
}

export {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
};
