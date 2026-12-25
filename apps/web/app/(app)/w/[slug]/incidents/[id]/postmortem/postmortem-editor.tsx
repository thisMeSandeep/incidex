"use client";

// The postmortem (step 6.3): one shared document, one editor per section. Text can link to a
// timeline event (eventRef); opening such a link shows the event as it is now, from the same
// live rows the incident page's timeline uses. One toolbar in the bar works on the section that
// had the caret last, and an outline says what each section still needs (U.7).
import {
  byCreatedAt,
  byOccurredAt,
  POSTMORTEM_SECTION_MAX_SIZE,
  POSTMORTEM_SECTIONS,
  type PostmortemField,
} from "@incidex/shared";
import { type Editor, getMarkRange } from "@tiptap/core";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useBarHeight } from "@/lib/use-bar-height";
import { EditorToolbar } from "../editor-toolbar";
import { useLive } from "../live-connection";
import type { TimelineRow } from "../live-timeline";
import { EVENT_REF, EVENT_REF_ATTRIBUTE } from "../postmortem-marks";
import { PresenceButton } from "../presence-list";
import { DocumentStatus, type EditorUser } from "../shared-editor";
import { refetchProblem, useLiveRows } from "../use-live-rows";
import { DraftButton, SectionDraft } from "./draft-button";
import { EventTool } from "./event-tool";
import { LinkedEvent } from "./linked-event";
import {
  headingId,
  type Notes,
  Outline,
  OutlineMenu,
  useCurrentSection,
} from "./outline";
import { type Opened, Section } from "./section";
import { sectionNotes, useSectionStates } from "./section-states";
import { type SuggestionRow, Suggestions } from "./suggestions";

const readEvents = (body: unknown) =>
  (body as { events: TimelineRow[] }).events;
const readSuggestions = (body: unknown) =>
  (body as { suggestions: SuggestionRow[] }).suggestions;

const titleOf = (wanted: PostmortemField) =>
  POSTMORTEM_SECTIONS.find(({ field }) => field === wanted)?.title ?? "";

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
  const [editors, setEditors] = useState<
    Partial<Record<PostmortemField, Editor | null>>
  >({});
  /** The section that had the caret last. */
  const [active, setActive] = useState<PostmortemField>();
  const editable = !state.readOnly && state.refused === undefined;
  const states = useSectionStates(doc);
  const { empty, drafting, replacing, failed } = states;
  const canDraft = draftAvailable && editable && state.synced;
  const { current, choose } = useCurrentSection();
  // Before the text is there every section would count as empty. Kept while offline later on.
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (state.synced) setLoaded(true);
  }, [state.synced]);

  const suggestionsFor = (field: PostmortemField) =>
    suggested.rows.filter((row) => row.section === field);
  const notes: Notes = loaded
    ? (Object.fromEntries(
        POSTMORTEM_SECTIONS.map(({ field }) => [
          field,
          sectionNotes(field, states, suggestionsFor(field).length),
        ]),
      ) as Notes)
    : undefined;

  const bar = useRef<HTMLDivElement>(null);
  useBarHeight(bar);
  const writing = active !== undefined && drafting.includes(active);
  const editor = (active && !writing && editors[active]) || null;

  function show(next: Opened) {
    setOpened(next);
  }

  function close(focused: boolean) {
    if (opened && focused) returnFocus(opened, editable);
    setOpened(undefined);
  }

  return (
    <>
      <div
        ref={bar}
        data-bar
        className="sticky top-14 z-10 -mx-4 flex flex-col border-b bg-background px-4 pt-2.5 md:top-0 md:-mx-8 md:px-8"
      >
        <div className="flex min-h-7.5 items-center gap-3 pb-2.5">
          <div className="flex min-w-0 max-w-1/2 @4xl:hidden">
            <OutlineMenu notes={notes} current={current} onChoose={choose} />
          </div>
          <div className="min-w-0 flex-1">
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
          </div>
          <PresenceButton myUserId={user.id} />
        </div>
        {problem && (
          <p
            role="alert"
            className="pb-2.5 text-sm text-destructive-foreground"
          >
            {problem}
          </p>
        )}
        {editable && (
          <div className="-mx-1 border-t">
            {editor && active ? (
              // By section: useEditorState does not read another editor until it changes.
              <EditorToolbar
                key={active}
                editor={editor}
                className="border-b-0 px-0"
                start={
                  <>
                    <span className="hidden max-w-44 shrink-0 truncate px-2 text-[13px] font-medium @2xl:block">
                      {titleOf(active)}
                    </span>
                    {/* First: on a phone the row's end is out of sight. */}
                    <EventTool
                      editor={editor}
                      events={events}
                      onShow={(eventId) =>
                        show({ eventId, field: active, editor, keyboard: true })
                      }
                    />
                  </>
                }
              />
            ) : (
              // As high as the toolbar, so nothing moves when it takes this place.
              <ToolbarHint>
                {writing
                  ? `AI is writing “${titleOf(active)}”. You can edit it when it is done.`
                  : "Click into a section to format its text or link a timeline event."}
              </ToolbarHint>
            )}
          </div>
        )}
      </div>
      <div className="grid gap-x-12 @4xl:grid-cols-[minmax(0,1fr)_13rem]">
        <div className="mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-3 pt-4">
          {canDraft && (
            <DraftButton
              slug={slug}
              incidentId={incidentId}
              empty={empty.length}
              drafting={drafting.length}
            />
          )}
          <div
            data-loaded={loaded || state.connection === "disconnected"}
            className="postmortem flex flex-col gap-9 rounded-xl border bg-card px-4 py-6 @xl:px-10 @xl:py-9"
          >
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
                heading={(heading, losesText) => (
                  <SectionDraft
                    slug={slug}
                    incidentId={incidentId}
                    field={field}
                    title={title}
                    heading={heading}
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
                    rows={suggestionsFor(field)}
                    events={events}
                    editor={editor}
                    editable={writable}
                    onDecided={(row) => suggested.remove(row.id)}
                    onStale={suggested.refetch}
                  />
                )}
                onOpen={show}
                onEditor={(editor) =>
                  setEditors((all) => ({ ...all, [field]: editor }))
                }
                onActive={() => setActive(field)}
                onToolbar={() =>
                  bar.current
                    ?.querySelector<HTMLElement>("[role=toolbar] button")
                    ?.focus()
                }
                onFull={() => setFull(title)}
                onSize={() => setFull(undefined)}
              />
            ))}
          </div>
        </div>
        <div className="hidden @4xl:block">
          <div className="sticky top-(--bar-height,7rem) max-h-[calc(100dvh-var(--bar-height,7rem))] overflow-y-auto pt-4 pb-4">
            <Outline notes={notes} current={current} onChoose={choose} />
          </div>
        </div>
      </div>
      {opened && (
        <LinkedEvent
          key={opened.eventId}
          event={events.find((row) => row.id === opened.eventId)}
          takeFocus={opened.keyboard}
          onClose={close}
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
    </>
  );
}

function ToolbarHint({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      className="flex min-h-10 items-center px-1 py-1 text-[13px] text-muted-foreground pointer-coarse:min-h-13"
    >
      {children}
    </p>
  );
}

/** Back to where the link was opened from; to its section if the link is gone by now. */
function returnFocus(
  { editor, element, field, eventId }: Opened,
  editable: boolean,
) {
  if (editable && editor && !editor.isDestroyed) {
    editor.commands.focus();
    return;
  }
  const inLink = (link: Element | null | undefined) =>
    link?.querySelector<HTMLElement>("[tabindex]");
  // Someone else's edit redraws a paragraph: the same link is then another element.
  const link =
    (element?.isConnected && inLink(element)) ||
    inLink(
      document.querySelector(
        `[data-section="${field}"] [${EVENT_REF_ATTRIBUTE}="${CSS.escape(eventId)}"]`,
      ),
    );
  (link || document.getElementById(headingId(field)))?.focus();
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
