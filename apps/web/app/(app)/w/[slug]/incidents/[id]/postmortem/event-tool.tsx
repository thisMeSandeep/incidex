"use client";

// Links text to a timeline event (step 6.3), from the toolbar (U.7): one searchable list instead
// of a dropdown under every section. The editor keeps its selection while the list has the focus.
import { Toolbar } from "@base-ui/react/toolbar";
import { type Editor, useEditorState } from "@tiptap/react";
import { cn } from "cn";
import { ActivityIcon } from "lucide-react";
import { useState } from "react";
import { Highlight } from "@/components/highlight";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { EVENT_TYPE_CONFIG } from "@/lib/incident-config";
import { matches } from "@/lib/matches";
import { toolClass } from "../editor-toolbar";
import type { TimelineRow } from "../live-timeline";
import { EVENT_REF } from "../postmortem-marks";

/** "14:03 UTC": the same for everyone who reads it, wherever they are. */
export const utcTime = (iso: string) => `${iso.slice(11, 16)} UTC`;
const utcDay = (iso: string) => iso.slice(0, 10);

/** Links the selected text to the event, or adds its time as a link where the caret is. */
function linkEvent(editor: Editor, event: TimelineRow): void {
  const attrs = { eventId: event.id };
  const chain = editor.chain().focus();
  if (editor.isActive(EVENT_REF)) {
    chain.extendMarkRange(EVENT_REF).setMark(EVENT_REF, attrs).run();
  } else if (editor.state.selection.empty) {
    chain
      .insertContent([
        {
          type: "text",
          text: utcTime(event.occurredAt),
          marks: [{ type: EVENT_REF, attrs }],
        },
        { type: "text", text: " " },
      ])
      .run();
  } else {
    chain.setMark(EVENT_REF, attrs).run();
  }
}

export function EventTool({
  editor,
  events,
  onShow,
}: {
  editor: Editor;
  events: TimelineRow[];
  /** Shows the event of the link the caret is in. */
  onShow: (eventId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const at = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e.isDestroyed
        ? { code: false, linked: undefined }
        : {
            code: e.isActive("codeBlock") || e.isActive("code"),
            linked: e.isActive(EVENT_REF)
              ? String(e.getAttributes(EVENT_REF).eventId ?? "")
              : undefined,
          },
  });
  const onLink = at.linked !== undefined;
  const found = events.filter((event) =>
    matches(search, [
      event.body,
      event.eventType,
      utcTime(event.occurredAt),
      event.createdByName,
    ]),
  );
  // The day only where it tells events apart.
  const days = new Set(events.map((event) => utcDay(event.occurredAt))).size;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setSearch("");
        setOpen(next);
      }}
    >
      <PopoverTrigger
        render={
          <Toolbar.Button
            className={cn(
              toolClass,
              "w-auto gap-1.5 px-2 text-[13px] font-medium pointer-coarse:w-auto",
              onLink && "bg-link-tint text-link",
            )}
          />
        }
      >
        <ActivityIcon aria-hidden="true" />
        Link event
      </PopoverTrigger>
      <PopoverContent className="w-96">
        <PopoverTitle className="font-medium">
          {onLink ? "Change this link" : "Link a timeline event"}
        </PopoverTitle>
        {at.code ? (
          <p className="mt-1 text-muted-foreground">
            Links can't go inside code. Put the caret somewhere else.
          </p>
        ) : events.length === 0 ? (
          <p className="mt-1 text-muted-foreground">
            The incident's timeline has no events yet. Add one there, and it
            appears here.
          </p>
        ) : (
          <>
            {onLink && (
              <div className="mt-2 flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setOpen(false);
                    onShow(at.linked ?? "");
                  }}
                >
                  Show event
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    editor
                      .chain()
                      .focus()
                      .extendMarkRange(EVENT_REF)
                      .unsetMark(EVENT_REF)
                      .run();
                    setOpen(false);
                  }}
                >
                  Remove link
                </Button>
              </div>
            )}
            <p className="mt-1 mb-2 text-[13px] text-muted-foreground">
              {onLink
                ? "Or choose another event for this link."
                : "The selected text becomes the link. With nothing selected, the event's time is added."}
            </p>
            {/* Filtered here, by words as everywhere else, not by cmdk's likeness score. */}
            <Command shouldFilter={false} label="Timeline events">
              <CommandInput
                value={search}
                onValueChange={setSearch}
                placeholder="Search the timeline"
              />
              <CommandList className="mt-2">
                {found.map((event) => {
                  const type = EVENT_TYPE_CONFIG[event.eventType];
                  return (
                    <CommandItem
                      key={event.id}
                      value={event.id}
                      data-checked={event.id === at.linked}
                      className="items-start"
                      onSelect={() => {
                        linkEvent(editor, event);
                        setOpen(false);
                      }}
                    >
                      <type.icon
                        aria-label={type.label}
                        className={`mt-0.5 ${type.colour}`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs text-muted-foreground tabular-nums">
                          {days > 1 && `${utcDay(event.occurredAt)} `}
                          <Highlight
                            text={utcTime(event.occurredAt)}
                            search={search}
                          />{" "}
                          · <Highlight text={type.label} search={search} /> ·{" "}
                          <Highlight
                            text={event.createdByName}
                            search={search}
                          />
                        </span>
                        <span className="line-clamp-2 wrap-anywhere">
                          <Highlight
                            text={event.body.slice(0, 300)}
                            search={search}
                          />
                        </span>
                      </span>
                    </CommandItem>
                  );
                })}
              </CommandList>
              {found.length === 0 && (
                <div className="flex flex-col items-center gap-2 py-4 text-muted-foreground">
                  <p role="status">No event matches.</p>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setSearch("")}
                  >
                    Clear search
                  </Button>
                </div>
              )}
            </Command>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
