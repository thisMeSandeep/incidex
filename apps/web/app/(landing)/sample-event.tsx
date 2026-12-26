import type { TimelineEventType } from "@incidex/shared";
import type { ReactNode, Ref } from "react";
import { Badge } from "@/components/ui/badge";
import { EVENT_TYPE_CONFIG } from "@/lib/incident-config";
import type { Writer } from "./sample";

/** The line above an event's text, as on the incident page. */
export function EventHead({
  writer,
  type,
  time,
}: {
  writer: Writer;
  type: TimelineEventType;
  time: string;
}) {
  return (
    <div className="flex min-h-6 flex-wrap items-center gap-x-2.5 gap-y-0.5">
      <span className="font-medium">{writer.name}</span>
      {writer.type === "agent" && <Badge variant="agent">Agent</Badge>}
      <EventKind type={type} />
      <span className="text-[13px] text-muted-foreground tabular-nums">
        {time}
      </span>
    </div>
  );
}

export function EventKind({ type }: { type: TimelineEventType }) {
  const { label, icon: Icon, colour } = EVENT_TYPE_CONFIG[type];
  return (
    <span className="flex items-center gap-1 text-[13px] text-muted-foreground">
      <Icon aria-hidden="true" className={`size-3.5 shrink-0 ${colour}`} />
      {label}
    </span>
  );
}

/** The grey tray that holds a picture of the product. */
export function Stage({
  ref,
  label,
  footer,
  children,
}: {
  ref?: Ref<HTMLElement>;
  label: string;
  /** Under the picture: where it stands, and what replays it. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <figure
      ref={ref}
      aria-label={label}
      className="min-w-0 rounded-[20px] border bg-background p-3 text-sm sm:p-6"
    >
      {children}
      {footer && (
        <figcaption className="mt-3 flex min-h-10 items-center justify-between gap-3 text-[13px] text-muted-foreground sm:mt-4">
          {footer}
        </figcaption>
      )}
    </figure>
  );
}
