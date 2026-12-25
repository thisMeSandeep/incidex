"use client";

import { type ReactElement, type ReactNode, useEffect, useRef } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

/**
 * A form over the page, opened by its button. Closing it (Escape, a click beside it, Back) only
 * hides it, so an accident costs nothing: what was typed is there when it opens again.
 */
export function Modal({
  trigger,
  title,
  description,
  open,
  onOpenChange,
  wide = false,
  children,
}: {
  /** The button. The keyboard goes back to it. */
  trigger: ReactElement;
  title: ReactNode;
  description?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  wide?: boolean;
  children: ReactNode;
}) {
  const body = useRef<HTMLDivElement>(null);
  const change = useRef(onOpenChange);
  change.current = onOpenChange;
  useEffect(() => {
    if (!open) return;
    const close = () => change.current(false);
    window.addEventListener("popstate", close);
    return () => window.removeEventListener("popstate", close);
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={trigger} />
      <DialogContent
        keepMounted
        className={wide ? "max-w-2xl" : undefined}
        // The first text field (or what is marked data-first), not a dropdown or the Close button. On a touch screen the
        // default, which does not bring up the keyboard before anything could be read.
        initialFocus={(by) =>
          by === "touch" ||
          (body.current?.querySelector<HTMLElement>(
            "[data-first], textarea, input:not([type=hidden], [aria-hidden])",
          ) ??
            true)
        }
      >
        <div className="flex flex-col gap-1 pt-4.5 pr-14 pb-4 pl-5">
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </div>
        <div ref={body} className="px-5 pb-5">
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}
