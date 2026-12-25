"use client";

// The event behind a link, over the page so the text stays where it is (step 6.3). Opened with
// the keyboard it takes the focus, and gives it back (U.7); after a click the caret stays put, so
// that someone can read the event and type on.
import { XIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { LocalTime } from "@/components/local-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Writers } from "@/components/writers";
import { EVENT_TYPE_CONFIG } from "@/lib/incident-config";
import type { TimelineRow } from "../live-timeline";

export function LinkedEvent({
  event,
  takeFocus,
  onClose,
  onUnlink,
}: {
  /** As it is now; undefined if it is not on the timeline. */
  event: TimelineRow | undefined;
  takeFocus: boolean;
  /** `focused`: the focus was in here, and needs a place to go. */
  onClose: (focused: boolean) => void;
  onUnlink?: () => void;
}) {
  const card = useRef<HTMLDivElement>(null);
  const close = useRef(() => {});
  close.current = () =>
    onClose(Boolean(card.current?.contains(document.activeElement)));
  useEffect(() => {
    if (takeFocus) card.current?.focus();
  }, [takeFocus]);
  useEffect(() => {
    const onKey = (key: KeyboardEvent) => {
      // Not `defaultPrevented`: the editor always says that it handled Escape.
      if (key.key === "Escape") close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const type = event && EVENT_TYPE_CONFIG[event.eventType];
  return (
    <div
      ref={card}
      role="dialog"
      aria-label="Linked timeline event"
      aria-live="polite"
      tabIndex={-1}
      className="fixed inset-x-4 bottom-4 z-20 mx-auto flex max-h-[50vh] max-w-xl flex-col gap-2 overflow-auto rounded-lg border bg-popover p-4 text-sm shadow-float"
    >
      <div className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          {event && type ? (
            <>
              <span className="font-medium">
                <LocalTime value={event.occurredAt} />
              </span>
              <Badge>
                <type.icon
                  aria-hidden="true"
                  className={`size-3.5 ${type.colour}`}
                />
                {type.label}
              </Badge>
              <Writers row={event} />
            </>
          ) : (
            <span className="font-medium">Event not found</span>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Close"
          className="-mt-1 -mr-1"
          onClick={() => close.current()}
        >
          <XIcon aria-hidden="true" />
        </Button>
      </div>
      <p className="whitespace-pre-wrap wrap-anywhere">
        {event
          ? event.body
          : "This event is not on the incident's timeline. It was deleted, or the text was copied from another incident."}
      </p>
      {onUnlink && (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={onUnlink}
        >
          Remove link
        </Button>
      )}
    </div>
  );
}
