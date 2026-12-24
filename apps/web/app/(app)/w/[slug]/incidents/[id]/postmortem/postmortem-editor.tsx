"use client";

// The postmortem (step 6.3): one shared document, one editor per section. Text can link to a
// timeline event (eventRef); clicking such a link shows the event as it is now, from the same
// live rows the incident page's timeline uses.
import {
  byCreatedAt,
  byOccurredAt,
  POSTMORTEM_SECTION_MAX_SIZE,
  POSTMORTEM_SECTIONS,
  type PostmortemField,
} from "@incidex/shared";
import { type Editor, getMarkRange } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { LocalTime } from "@/components/local-time";
import { Skeleton } from "@/components/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";
import { Writers } from "@/components/writers";
import { useLive } from "../live-connection";
import type { TimelineRow } from "../live-timeline";
import {
  AI_GENERATED,
  AiGenerated,
  EVENT_REF,
  EVENT_REF_ATTRIBUTE,
  EventRef,
  hasAiText,
  onlyAiText,
} from "../postmortem-marks";
import {
  DocumentStatus,
  type EditorUser,
  SharedEditor,
} from "../shared-editor";
import { refetchProblem, useLiveRows } from "../use-live-rows";
import { DraftButton, SectionDraft } from "./draft-button";
import { useSectionStates } from "./section-states";
import { type SuggestionRow, Suggestions } from "./suggestions";

const readEvents = (body: unknown) =>
  (body as { events: TimelineRow[] }).events;
const readSuggestions = (body: unknown) =>
  (body as { suggestions: SuggestionRow[] }).suggestions;

/** The link the person opened: which event, and where it is in the text if they clicked it. */
interface Opened {
  eventId: string;
  editor: Editor | null;
  element?: Element;
}

export function PostmortemEditor({
  slug,
  incidentId,
  user,
  canWrite,
  draftAvailable,
  initialEvents,
  initialSuggestions,
}: {
  slug: string;
  incidentId: string;
  user: EditorUser;
  /** By role; the incident must also be resolved, which the realtime server checks. */
  canWrite: boolean;
  /** Whether this server can write drafts with AI. */
  draftAvailable: boolean;
  initialEvents: TimelineRow[];
  initialSuggestions: SuggestionRow[];
}) {
  const { doc, state } = useLive();
  const live = useLiveRows({
    entity: "timelineEvent",
    incidentId,
    url: `/api/w/${encodeURIComponent(slug)}/incidents/${encodeURIComponent(incidentId)}/timeline`,
    read: readEvents,
    initial: initialEvents,
    order: byOccurredAt,
  });
  const events = live.rows;
  const suggested = useLiveRows({
    entity: "postmortemSuggestion",
    incidentId,
    url: `/api/w/${encodeURIComponent(slug)}/incidents/${encodeURIComponent(incidentId)}/postmortem-suggestions`,
    read: readSuggestions,
    initial: initialSuggestions,
    order: byCreatedAt,
  });
  const problem =
    refetchProblem(live.error, "the timeline") ??
    refetchProblem(suggested.error, "the suggestions");
  /** The section whose last change was refused for its size. */
  const [full, setFull] = useState<string>();
  const [opened, setOpened] = useState<Opened>();
  const editable = !state.readOnly && state.refused === undefined;
  const { empty, drafting, replacing, failed } = useSectionStates(doc);
  const canDraft = draftAvailable && editable && state.synced;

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
          <p role="alert" className="text-sm text-destructive-foreground">
            {problem}
          </p>
        )}
      </div>
      {canDraft && (
        <DraftButton
          slug={slug}
          incidentId={incidentId}
          empty={empty.length}
          drafting={drafting.length > 0}
        />
      )}
      {POSTMORTEM_SECTIONS.map(({ field, title, hint }) => (
        <Section
          key={field}
          field={field}
          title={title}
          hint={hint}
          user={user}
          editable={editable}
          drafting={drafting.includes(field)}
          replacing={replacing.includes(field)}
          events={events}
          draft={(losesText) => (
            <SectionDraft
              slug={slug}
              incidentId={incidentId}
              field={field}
              title={title}
              empty={empty.includes(field)}
              failed={failed[field]}
              drafting={drafting.length > 0}
              canAsk={canDraft}
              losesText={losesText}
            />
          )}
          suggestions={(editor, writable) => (
            <Suggestions
              slug={slug}
              title={title}
              rows={suggested.rows.filter((row) => row.section === field)}
              events={events}
              editor={editor}
              editable={writable}
              onDecided={(row) => suggested.remove(row.id)}
              onStale={suggested.refetch}
            />
          )}
          onOpen={setOpened}
          onFull={() => setFull(title)}
          onSize={() => setFull(undefined)}
        />
      ))}
      {opened && (
        <LinkedEvent
          key={opened.eventId}
          event={events.find((row) => row.id === opened.eventId)}
          onClose={() => setOpened(undefined)}
          onUnlink={
            editable && opened.element
              ? () => {
                  unlink(opened);
                  setOpened(undefined);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

function Section({
  field,
  title,
  hint,
  user,
  editable,
  drafting,
  replacing,
  events,
  draft,
  suggestions,
  onOpen,
  onFull,
  onSize,
}: {
  field: PostmortemField;
  title: string;
  hint: string;
  user: EditorUser;
  editable: boolean;
  /** An AI draft is being written into it: nobody types here until it is done. */
  drafting: boolean;
  /** The draft takes the place of the text that is there now. */
  replacing: boolean;
  events: TimelineRow[];
  /** The buttons and errors of AI drafts. */
  draft: (losesText: () => boolean) => ReactNode;
  /** What agents propose for this section. */
  suggestions: (editor: Editor | null, writable: boolean) => ReactNode;
  onOpen: (opened: Opened) => void;
  onFull: () => void;
  onSize: () => void;
}) {
  const { doc, provider, initialReadOnly } = useLive();
  const [editor, setEditor] = useState<Editor | null>(null);
  const open = useRef((_eventId: string, _element?: Element) => {});
  open.current = (eventId, element) => onOpen({ eventId, editor, element });
  // Made once: the editor reads them when it is created.
  const extensions = useMemo(
    () => [
      EventRef.configure({ onOpen: (eventId) => open.current(eventId) }),
      AiGenerated,
    ],
    [],
  );
  // Links open on click, also when the text is read-only.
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
  const writable = editable && !drafting;
  return (
    <section className="flex flex-col gap-2">
      <div>
        <h2 className="font-medium">{title}</h2>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <div ref={container} data-section={field} aria-busy={drafting}>
        {doc && provider ? (
          <SharedEditor
            doc={doc}
            provider={provider}
            field={field}
            label={title}
            user={user}
            editable={writable}
            initialEditable={!initialReadOnly}
            maxSize={POSTMORTEM_SECTION_MAX_SIZE}
            extensions={extensions}
            className="postmortem-section"
            onFull={onFull}
            onSize={onSize}
            onEditor={setEditor}
          />
        ) : (
          <div className="flex min-h-18 flex-col gap-2 rounded-md border border-input p-3">
            <Skeleton className="h-3.5 w-3/4" />
            <Skeleton className="h-3.5 w-1/2" />
          </div>
        )}
      </div>
      {drafting ? (
        <p className="text-xs text-muted-foreground">
          {replacing
            ? "AI is writing a new version. The text here stays until it is complete."
            : "AI is writing this section. It can be edited when it is done."}
        </p>
      ) : (
        <>
          {editor && <AiNotice editor={editor} editable={writable} />}
          {draft(
            () =>
              editor !== null &&
              !editor.isEmpty &&
              !onlyAiText(editor.state.doc),
          )}
        </>
      )}
      {suggestions(editor, writable)}
      {writable && doc && (
        <LinkEvent
          section={title}
          events={events}
          onLink={(event) => linkEvent(editor, event)}
        />
      )}
    </section>
  );
}

/** Says that a section holds unchecked AI text, and lets a writer take the label off. */
function AiNotice({ editor, editable }: { editor: Editor; editable: boolean }) {
  const unchecked = useEditorState({
    editor,
    selector: ({ editor }) => hasAiText(editor.state.doc),
  });
  if (!unchecked) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span>
        The <span className="ai-generated">shaded text</span> was written by AI
        and nobody has checked it yet. Editing a paragraph removes its shading.
      </span>
      {editable && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            editor
              .chain()
              .command(({ tr }) => {
                const type = editor.schema.marks[AI_GENERATED];
                if (type) tr.removeMark(0, tr.doc.content.size, type);
                return true;
              })
              .run()
          }
        >
          Mark as checked
        </Button>
      )}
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
  editor: Editor | null,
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
function unlink({ editor, element, eventId }: Opened): void {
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
      <p className="text-xs text-muted-foreground">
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
        className={`${fieldClass} max-w-md min-w-0 flex-1`}
      >
        <option value="">Choose a timeline event…</option>
        {events.map((row) => (
          <option key={row.id} value={row.id}>
            {utcTime(row.occurredAt)} {row.eventType}: {row.body.slice(0, 80)}
          </option>
        ))}
      </select>
      <Button
        type="button"
        disabled={!event}
        variant="outline"
        size="sm"
        onClick={() => {
          if (event) setProblem(onLink(event));
        }}
      >
        Link event
      </Button>
      {problem && (
        <span role="alert" className="text-destructive-foreground">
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
      className="fixed inset-x-4 bottom-4 z-10 mx-auto flex max-h-[50vh] max-w-xl flex-col gap-2 overflow-auto rounded-lg border bg-popover p-4 text-sm shadow-float"
    >
      {event ? (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium">
              <LocalTime value={event.occurredAt} />
            </span>
            <Badge>{event.eventType}</Badge>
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
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Close
        </Button>
        {onUnlink && (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={onUnlink}
          >
            Remove link
          </Button>
        )}
      </div>
    </aside>
  );
}
