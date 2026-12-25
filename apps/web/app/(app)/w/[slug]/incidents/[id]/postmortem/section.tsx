"use client";

// One section of the postmortem: its heading with the AI button, its editor, and below the text
// what needs a person (AI text to check, suggestions). Below, so that what comes and goes there
// does not move the line someone is writing on.
import {
  POSTMORTEM_SECTION_MAX_SIZE,
  type PostmortemField,
} from "@incidex/shared";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { LoaderCircleIcon, SparklesIcon } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Skeleton } from "@/components/skeleton";
import { Button } from "@/components/ui/button";
import { useLive } from "../live-connection";
import {
  AI_GENERATED,
  AiGenerated,
  EVENT_REF_ATTRIBUTE,
  EventRef,
  hasAiText,
  onlyAiText,
} from "../postmortem-marks";
import { type EditorUser, SharedEditor } from "../shared-editor";
import { headingId } from "./outline";

/** The link the person opened: which event, and where in the text if it is known. */
export interface Opened {
  eventId: string;
  field: PostmortemField;
  editor: Editor | null;
  element?: Element;
  keyboard: boolean;
}

/** About how much of the window the bars above the text cover. */
const COVERED = 170;

export function Section({
  field,
  title,
  hint,
  user,
  editable,
  drafting,
  replacing,
  heading,
  suggestions,
  onOpen,
  onEditor,
  onActive,
  onToolbar,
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
  /** Puts the AI button beside the heading, and its errors below. */
  heading: (heading: ReactNode, losesText: () => boolean) => ReactNode;
  /** What agents propose for this section. */
  suggestions: (editor: Editor | null, writable: boolean) => ReactNode;
  onOpen: (opened: Opened) => void;
  onEditor: (editor: Editor | null) => void;
  /** Its text got the focus: the toolbar is for this one now. */
  onActive: () => void;
  /** The way back to the toolbar without a mouse. */
  onToolbar: () => void;
  onFull: () => void;
  onSize: () => void;
}) {
  const { doc, provider, initialReadOnly } = useLive();
  const [editor, setEditor] = useState<Editor | null>(null);
  const open = useRef(
    (_eventId: string, _keyboard: boolean, _element?: Element) => {},
  );
  open.current = (eventId, keyboard, element) =>
    onOpen({ eventId, field, editor, element, keyboard });
  // Made once: the editor reads them when it is created.
  const extensions = useMemo(
    () => [
      EventRef.configure({ onOpen: (eventId) => open.current(eventId, true) }),
      AiGenerated,
    ],
    [],
  );
  const callbacks = useRef({ onActive, onToolbar });
  callbacks.current = { onActive, onToolbar };
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = container.current;
    const show = (target: EventTarget | null, keyboard: boolean) => {
      const link = (target as Element).closest(`[${EVENT_REF_ATTRIBUTE}]`);
      const eventId = link?.getAttribute(EVENT_REF_ATTRIBUTE);
      if (!link || !eventId) return false;
      open.current(eventId, keyboard, link);
      return true;
    };
    // Links open on click, also when the text is read-only; then they can be reached with Tab too.
    const onClick = (event: MouseEvent) => show(event.target, false);
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey && event.key === "F10") {
        event.preventDefault();
        callbacks.current.onToolbar();
      } else if (
        (event.key === "Enter" || event.key === " ") &&
        (event.target as Element).matches(`[${EVENT_REF_ATTRIBUTE}] *`) &&
        show(event.target, true)
      ) {
        event.preventDefault();
      }
    };
    const onFocus = () => callbacks.current.onActive();
    element?.addEventListener("click", onClick);
    element?.addEventListener("keydown", onKey);
    element?.addEventListener("focusin", onFocus);
    return () => {
      element?.removeEventListener("click", onClick);
      element?.removeEventListener("keydown", onKey);
      element?.removeEventListener("focusin", onFocus);
    };
  }, []);
  const writable = editable && !drafting;
  return (
    <section aria-labelledby={headingId(field)} className="flex flex-col gap-2">
      {heading(
        // Takes the focus back when a link that opened an event is gone.
        <h2
          id={headingId(field)}
          tabIndex={-1}
          className="min-w-0 flex-1 text-xl leading-7 font-medium tracking-tight outline-hidden"
        >
          {title}
        </h2>,
        () =>
          editor !== null && !editor.isEmpty && !onlyAiText(editor.state.doc),
      )}
      <div ref={container} data-section={field} aria-busy={drafting}>
        {doc && provider ? (
          <SharedEditor
            doc={doc}
            provider={provider}
            field={field}
            label={title}
            placeholder={initialReadOnly ? "Nothing written here." : hint}
            user={user}
            editable={writable}
            initialEditable={!initialReadOnly}
            maxSize={POSTMORTEM_SECTION_MAX_SIZE}
            extensions={extensions}
            className="postmortem-section"
            covered={COVERED}
            onFull={onFull}
            onSize={onSize}
            onEditor={(next) => {
              setEditor(next);
              onEditor(next);
            }}
          />
        ) : (
          <div className="flex min-h-18 flex-col gap-2 py-3">
            <Skeleton className="h-3.5 w-3/4" />
            <Skeleton className="h-3.5 w-1/2" />
          </div>
        )}
      </div>
      {drafting ? (
        <p className="flex items-start gap-2 text-[13px] leading-5 text-agent-foreground">
          <LoaderCircleIcon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 animate-spin motion-reduce:animate-none"
          />
          {replacing
            ? "AI is writing a new version. The text here stays until it is complete."
            : "AI is writing this section. It can be edited when it is done."}
        </p>
      ) : (
        editor && <AiNotice editor={editor} title={title} editable={writable} />
      )}
      {suggestions(editor, writable)}
    </section>
  );
}

/** Says that a section holds unchecked AI text, and lets a writer take the label off. */
function AiNotice({
  editor,
  title,
  editable,
}: {
  editor: Editor;
  title: string;
  editable: boolean;
}) {
  const unchecked = useEditorState({
    editor,
    selector: ({ editor }) =>
      !editor.isDestroyed && hasAiText(editor.state.doc),
  });
  if (!unchecked) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-agent-tint px-3 py-2 text-[13px]">
      <p className="flex min-w-0 flex-1 basis-60 items-start gap-2">
        <SparklesIcon
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-agent-foreground"
        />
        <span>
          <span className="font-medium text-agent-foreground">
            Written by AI, not checked yet.
          </span>{" "}
          {editable
            ? "Read the shaded text. Editing a paragraph also counts as checking it."
            : "The shaded text may be wrong."}
        </span>
      </p>
      {editable && (
        <Button
          variant="outline"
          size="sm"
          aria-label={`Mark as checked: ${title}`}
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
