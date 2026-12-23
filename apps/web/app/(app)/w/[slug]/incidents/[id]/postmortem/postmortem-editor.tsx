"use client";

// The postmortem (step 6.3): one shared document, one editor per section. Text can link to a
// timeline event (eventRef); clicking such a link shows the event as it is now, from the same
// live rows the incident page's timeline uses.
import {
  byOccurredAt,
  POSTMORTEM_SECTION_MAX_SIZE,
  POSTMORTEM_SECTIONS,
} from "@incidex/shared";
import { type Editor, getMarkRange } from "@tiptap/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { buttonClasses, inputClass } from "@/components/action-form";
import { LocalTime } from "@/components/local-time";
import { Writers } from "@/components/writers";
import { useLive } from "../live-connection";
import type { TimelineRow } from "../live-timeline";
import {
  AiGenerated,
  EVENT_REF,
  EVENT_REF_ATTRIBUTE,
  EventRef,
} from "../postmortem-marks";
import {
  DocumentStatus,
  type EditorUser,
  SharedEditor,
} from "../shared-editor";
import { refetchProblem, useLiveRows } from "../use-live-rows";

const readEvents = (body: unknown) =>
  (body as { events: TimelineRow[] }).events;

/** The link the person opened: which event, and where it is in the text if they clicked it. */
interface Opened {
  eventId: string;
  field: string;
  element?: Element;
}

export function PostmortemEditor({
  slug,
  incidentId,
  user,
  canWrite,
  initialEvents,
}: {
  slug: string;
  incidentId: string;
  user: EditorUser;
  /** By role; the incident must also be resolved, which the realtime server checks. */
  canWrite: boolean;
  initialEvents: TimelineRow[];
}) {
  const { doc, provider, state, initialReadOnly } = useLive();
  const live = useLiveRows({
    entity: "timelineEvent",
    incidentId,
    url: `/api/w/${encodeURIComponent(slug)}/incidents/${encodeURIComponent(incidentId)}/timeline`,
    read: readEvents,
    initial: initialEvents,
    order: byOccurredAt,
  });
  const events = live.rows;
  const problem = refetchProblem(live.error, "the timeline");
  /** The section whose last change was refused for its size. */
  const [full, setFull] = useState<string>();
  const [opened, setOpened] = useState<Opened>();
  const editors = useRef(new Map<string, Editor>());
  const editable = !state.readOnly && state.refused === undefined;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <DocumentStatus
          state={state}
          full={
            full &&
            `The section "${full}" is full (${POSTMORTEM_SECTION_MAX_SIZE.toLocaleString("en")} characters). That change was not made: shorten something first.`
          }
          readOnly={
            canWrite
              ? "the incident is not resolved. Resolve it to change its postmortem."
              : "viewers cannot change the postmortem."
          }
          lost="The incident was reopened, or your role changed."
        />
        {problem && (
          <p role="alert" className="text-sm text-red-600">
            {problem}
          </p>
        )}
      </div>
      {POSTMORTEM_SECTIONS.map(({ field, title, hint }) => (
        <section key={field} className="flex flex-col gap-2">
          <div>
            <h2 className="font-medium">{title}</h2>
            <p className="text-xs text-zinc-500">{hint}</p>
          </div>
          {doc && provider ? (
            <Section
              field={field}
              onOpen={(eventId, element) =>
                setOpened({ eventId, field, element })
              }
              render={(extensions) => (
                <SharedEditor
                  doc={doc}
                  provider={provider}
                  field={field}
                  label={title}
                  user={user}
                  editable={editable}
                  initialEditable={!initialReadOnly}
                  maxSize={POSTMORTEM_SECTION_MAX_SIZE}
                  extensions={extensions}
                  className="postmortem-section"
                  onFull={() => setFull(title)}
                  onSize={() => setFull(undefined)}
                  onEditor={(editor) => {
                    if (editor) editors.current.set(field, editor);
                    else editors.current.delete(field);
                  }}
                />
              )}
            />
          ) : (
            <div className="min-h-18 rounded border border-zinc-300 p-3 text-sm text-zinc-500">
              Loading…
            </div>
          )}
          {editable && doc && (
            <LinkEvent
              section={title}
              events={events}
              onLink={(event) => linkEvent(editors.current.get(field), event)}
            />
          )}
        </section>
      ))}
      {opened && (
        <LinkedEvent
          key={opened.eventId}
          event={events.find((row) => row.id === opened.eventId)}
          onClose={() => setOpened(undefined)}
          onUnlink={
            editable && opened.element
              ? () => {
                  unlink(editors.current.get(opened.field), opened);
                  setOpened(undefined);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

/** Opens a link on click, also when the text is read-only, and with Ctrl or Cmd + Enter. */
function Section({
  field,
  onOpen,
  render,
}: {
  field: string;
  onOpen: (eventId: string, element?: Element) => void;
  render: (
    extensions: Parameters<typeof SharedEditor>[0]["extensions"],
  ) => React.ReactNode;
}) {
  const open = useRef(onOpen);
  open.current = onOpen;
  // Made once: the editor reads them when it is created.
  const extensions = useMemo(
    () => [
      EventRef.configure({ onOpen: (eventId) => open.current(eventId) }),
      AiGenerated,
    ],
    [],
  );
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = container.current;
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element).closest(
        `[${EVENT_REF_ATTRIBUTE}]`,
      );
      const eventId = link?.getAttribute(EVENT_REF_ATTRIBUTE);
      if (link && eventId) open.current(eventId, link);
    };
    element?.addEventListener("click", onClick);
    return () => element?.removeEventListener("click", onClick);
  }, []);
  return (
    <div ref={container} data-section={field}>
      {render(extensions)}
    </div>
  );
}

/** "14:03 UTC": the same for everyone who reads it, wherever they are. */
const utcTime = (iso: string) => `${iso.slice(11, 16)} UTC`;

/**
 * Links the selected text to the event, or adds its time as a link where the caret is (or was).
 * Returns what to tell the person if it could not.
 */
function linkEvent(
  editor: Editor | undefined,
  event: TimelineRow,
): string | undefined {
  if (!editor) return "The editor is still loading. Try again.";
  if (editor.isActive("codeBlock") || editor.isActive("code")) {
    return "Links can't go inside code. Put the caret somewhere else.";
  }
  const attrs = { eventId: event.id };
  const chain = editor.chain().focus();
  if (editor.state.selection.empty) {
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
  return undefined;
}

/** Removes the clicked link and keeps its text. */
function unlink(
  editor: Editor | undefined,
  { element, eventId }: Opened,
): void {
  // Someone else's edit may have redrawn or removed it meanwhile: then there is nothing to do.
  if (!editor || !element?.isConnected) return;
  const type = editor.schema.marks[EVENT_REF];
  const position = editor.view.posAtDOM(element, 0);
  const range =
    type && getMarkRange(editor.state.doc.resolve(position), type, { eventId });
  if (!range) return;
  editor.chain().setTextSelection(range).unsetMark(EVENT_REF).focus().run();
}

function LinkEvent({
  section,
  events,
  onLink,
}: {
  section: string;
  events: TimelineRow[];
  onLink: (event: TimelineRow) => string | undefined;
}) {
  const [chosen, setChosen] = useState("");
  const [problem, setProblem] = useState<string>();
  // Deleted meanwhile: back to nothing chosen.
  const event = events.find((row) => row.id === chosen);
  if (events.length === 0) {
    return (
      <p className="text-xs text-zinc-500">
        The timeline has no events to link to yet.
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <select
        value={event ? chosen : ""}
        onChange={(change) => setChosen(change.target.value)}
        aria-label={`Timeline event to link in ${section}`}
        className={`${inputClass} max-w-md min-w-0 flex-1`}
      >
        <option value="">Choose a timeline event…</option>
        {events.map((row) => (
          <option key={row.id} value={row.id}>
            {utcTime(row.occurredAt)} {row.eventType}: {row.body.slice(0, 80)}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={!event}
        className={buttonClasses.secondary}
        onClick={() => {
          if (event) setProblem(onLink(event));
        }}
      >
        Link event
      </button>
      {problem && (
        <span role="alert" className="text-red-600">
          {problem}
        </span>
      )}
    </div>
  );
}

/** The event behind a link, over the page so the text stays where it is. */
function LinkedEvent({
  event,
  onClose,
  onUnlink,
}: {
  event: TimelineRow | undefined;
  onClose: () => void;
  onUnlink?: () => void;
}) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (key: KeyboardEvent) => {
      if (key.key === "Escape") close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <aside
      aria-label="Linked timeline event"
      aria-live="polite"
      className="fixed inset-x-4 bottom-4 z-10 mx-auto flex max-h-[50vh] max-w-xl flex-col gap-2 overflow-auto rounded-md border border-zinc-300 bg-background p-4 text-sm shadow-lg dark:border-zinc-700"
    >
      {event ? (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium">
              <LocalTime value={event.occurredAt} />
            </span>
            <span className="rounded bg-zinc-100 px-1.5 text-xs dark:bg-zinc-800">
              {event.eventType}
            </span>
            <Writers row={event} />
          </div>
          <p className="whitespace-pre-wrap break-words">{event.body}</p>
        </>
      ) : (
        <p>
          This event is not on the incident's timeline. It was deleted, or the
          text was copied from another incident.
        </p>
      )}
      <div className="flex gap-3">
        <button
          type="button"
          className={buttonClasses.secondary}
          onClick={onClose}
        >
          Close
        </button>
        {onUnlink && (
          <button
            type="button"
            className={buttonClasses.danger}
            onClick={onUnlink}
          >
            Remove link
          </button>
        )}
      </div>
    </aside>
  );
}
