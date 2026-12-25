"use client";

// Paste logs or chat, review the events the AI model found, accept or reject each (step 6.2).
// Accepted ones go through the page's outbox like events typed by hand: shown at once, sent
// again if the connection drops, saved under the person's name. Proposals live in this page
// only, so leaving with undecided ones asks first.
import {
  type TimelineEventType,
  type TimelineProposal,
  uuidv7,
} from "@incidex/shared";
import {
  CheckIcon,
  ClipboardPasteIcon,
  PencilIcon,
  SparklesIcon,
  XIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useConfirm } from "@/components/confirm";
import { LocalTime } from "@/components/local-time";
import { Modal } from "@/components/modal";
import { SelectField } from "@/components/select-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";
import type { ActionState } from "@/lib/action-state";
import { EVENT_TYPE_CONFIG } from "@/lib/incident-config";
import { requestExtraction } from "./extraction";
import type { NewEvent } from "./outbox";
import { checkEvent, eventValues, Fields } from "./timeline-forms";

type Values = ReturnType<typeof eventValues>;

interface Item {
  /** Also the id the event is saved under, so accepting twice cannot add it twice. */
  id: string;
  proposal: TimelineProposal;
  /** As the model wrote it, or as the person corrected it. */
  values: Values;
  decision?: "accepted" | "rejected";
}

/**
 * The paste box and its proposals. Its state is held by the timeline, which shows the button in
 * its heading: closing the box only hides it, and the button then says what waits inside.
 */
export function useExtraction({
  url,
  incidentId,
  onAccept,
}: {
  url: string;
  incidentId: string;
  onAccept: (event: NewEvent) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [zone, setZone] = useState<"local" | "UTC">("local");
  const [error, setError] = useState<string>();
  const [items, setItems] = useState<Item[]>([]);
  const [nothingFound, setNothingFound] = useState(false);
  const [running, setRunning] = useState<AbortController>();
  const undecided = items.filter((item) => !item.decision).length;

  // The server renders this too, and does not know the browser's zone.
  const [localZone, setLocalZone] = useState("");
  useEffect(() => {
    setLocalZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  }, []);

  // Leaving the page stops the call: nobody would see its answer.
  const current = useRef<AbortController>(undefined);
  current.current = running;
  useEffect(() => () => current.current?.abort(), []);

  useEffect(() => {
    if (undecided === 0) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [undecided]);

  async function extract() {
    const cancel = new AbortController();
    setRunning(cancel);
    setError(undefined);
    setNothingFound(false);
    const result = await requestExtraction(
      url,
      { incidentId, text, timeZone: zone === "UTC" ? "UTC" : localZone },
      cancel.signal,
    );
    setRunning(undefined);
    if (result.kind === "failed") setError(result.message);
    if (result.kind === "proposals") {
      setNothingFound(result.proposals.length === 0);
      setItems(
        result.proposals.map((proposal) => ({
          id: uuidv7(),
          proposal,
          values: {
            occurredAt: proposal.occurredAt ?? "",
            eventType: proposal.eventType,
            body: proposal.body,
          },
        })),
      );
    }
  }

  const change = (id: string, next: Partial<Item>) =>
    setItems((list) =>
      list.map((item) => (item.id === id ? { ...item, ...next } : item)),
    );

  return {
    open,
    setOpen,
    text,
    setText,
    zone,
    setZone,
    localZone,
    error,
    items,
    nothingFound,
    running,
    undecided,
    incidentId,
    extract,
    change,
    accept: (id: string, event: Omit<NewEvent, "id">) => {
      onAccept({ id, ...event });
      change(id, { decision: "accepted" });
    },
    finish: () => {
      setItems([]);
      setText("");
      setOpen(false);
    },
  };
}
type Extraction = ReturnType<typeof useExtraction>;

export function ExtractEvents({ extraction }: { extraction: Extraction }) {
  const { open, setOpen, items, undecided, running } = extraction;
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      wide
      title={
        <span className="flex items-center gap-2">
          Find events in logs or chat
          <AiBadge />
        </span>
      }
      description={
        items.length > 0
          ? "An AI model read these from your text and can be wrong. Compare each one with its source. Nothing is added until you accept it."
          : "An AI model reads the text and proposes events. You decide on each one before it is added."
      }
      trigger={
        <Button
          variant="ghost"
          size="sm"
          className={undecided > 0 ? "text-agent-foreground" : undefined}
        >
          {undecided > 0 ? (
            <SparklesIcon aria-hidden="true" />
          ) : (
            <ClipboardPasteIcon aria-hidden="true" />
          )}
          {undecided > 0 ? (
            `${undecided} to review`
          ) : running ? (
            "Reading…"
          ) : (
            <span>
              From logs<span className="@max-md:sr-only"> or chat</span>
            </span>
          )}
        </Button>
      }
    >
      {items.length > 0 ? (
        <Review extraction={extraction} />
      ) : (
        <PasteForm extraction={extraction} />
      )}
    </Modal>
  );
}

/** Marks what an AI model does or wrote. */
function AiBadge() {
  return (
    <Badge variant="agent">
      <SparklesIcon aria-hidden="true" className="size-3" />
      AI
    </Badge>
  );
}

function PasteForm({ extraction }: { extraction: Extraction }) {
  const { text, running, error, zone, localZone } = extraction;
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!running) void extraction.extract();
      }}
    >
      <textarea
        rows={8}
        value={text}
        // Not disabled while running: the text stays readable and can be copied.
        readOnly={Boolean(running)}
        onChange={(event) => extraction.setText(event.target.value)}
        placeholder="Paste logs, a chat export or alert messages"
        aria-label="Text to read events from"
        aria-describedby="extract-warning"
        aria-invalid={Boolean(error)}
        className={`${fieldClass} font-mono pointer-fine:text-[13px]`}
      />
      <p
        id="extract-warning"
        className="rounded-lg bg-warning-tint px-3 py-2 text-[13px] text-pretty text-warning-foreground"
      >
        This text is sent to an outside AI model. Remove passwords, keys and
        customer data first: common secrets and email addresses are masked
        automatically, but not every kind is caught. Incidex does not save the
        text.
      </p>
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <label htmlFor="extract-zone">Times without a time zone are in</label>
        <SelectField
          id="extract-zone"
          value={zone}
          onValueChange={extraction.setZone}
          options={[
            {
              value: "local",
              label: `my time zone${localZone && ` (${localZone})`}`,
            },
            { value: "UTC", label: "UTC" },
          ]}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={Boolean(running)} focusableWhenDisabled>
          {running ? "Reading…" : "Find events"}
        </Button>
        {running && (
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => running.abort()}
            >
              Cancel
            </Button>
            <span role="status" className="text-[13px] text-muted-foreground">
              This can take a minute. The rest of the page keeps working.
            </span>
          </>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive-foreground">
            {error}
          </p>
        )}
        {extraction.nothingFound && (
          <p role="status" className="text-sm text-muted-foreground">
            No events found in this text. Paste a part where something happens,
            or add an event by hand.
          </p>
        )}
      </div>
    </form>
  );
}

function Review({ extraction }: { extraction: Extraction }) {
  const { items, undecided } = extraction;
  const { dialog, ask } = useConfirm();
  const section = useRef<HTMLElement>(null);
  // A decision takes the pressed button away. The next one to decide gets the focus, so a long
  // list can be worked through with one key.
  const [goTo, setGoTo] = useState<{ item?: string }>();
  useEffect(() => {
    if (!goTo) return;
    section.current
      ?.querySelector<HTMLElement>(
        goTo.item
          ? `[data-item="${goTo.item}"] :is([data-accept], textarea)`
          : "[data-done]",
      )
      ?.focus();
  }, [goTo]);
  const decided = (id: string) => {
    const at = items.findIndex((item) => item.id === id);
    const next = [...items.slice(at + 1), ...items.slice(0, at)].find(
      (item) => !item.decision,
    );
    setGoTo({ item: next?.id });
  };

  return (
    <section
      ref={section}
      aria-label="Proposed events"
      className="flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h3
          role="status"
          className="flex items-center gap-2 text-sm font-medium"
        >
          {items.length} proposed {items.length === 1 ? "event" : "events"},{" "}
          {undecided} to decide
        </h3>
        <Button
          data-done
          variant="outline"
          size="sm"
          onClick={async () => {
            const yes =
              undecided === 0 ||
              (await ask({
                title: `Discard ${undecided} proposed ${undecided === 1 ? "event" : "events"}?`,
                description: "You have not accepted or rejected them yet.",
                action: "Discard",
              }));
            if (yes) extraction.finish();
          }}
        >
          {undecided > 0 ? "Discard the rest" : "Done"}
        </Button>
      </div>
      <ol className="flex flex-col gap-2">
        {items.map((item) =>
          item.decision ? (
            <Decided
              key={item.id}
              item={item}
              onUndo={() => {
                extraction.change(item.id, { decision: undefined });
                setGoTo({ item: item.id });
              }}
            />
          ) : (
            <Proposal
              key={item.id}
              item={item}
              incidentId={extraction.incidentId}
              onAccept={(event, values) => {
                extraction.change(item.id, { values });
                extraction.accept(item.id, event);
                decided(item.id);
              }}
              onReject={(values) => {
                extraction.change(item.id, { values, decision: "rejected" });
                decided(item.id);
              }}
            />
          ),
        )}
      </ol>
      {dialog}
    </section>
  );
}

function Decided({ item, onUndo }: { item: Item; onUndo: () => void }) {
  const accepted = item.decision === "accepted";
  return (
    <li className="flex min-h-10 items-center gap-2 px-3 text-[13px] text-muted-foreground">
      {accepted ? (
        <CheckIcon
          aria-hidden="true"
          className="size-4 shrink-0 text-success"
        />
      ) : (
        <XIcon aria-hidden="true" className="size-4 shrink-0" />
      )}
      <span className="shrink-0 font-medium">
        {accepted ? "Accepted" : "Rejected"}
      </span>
      <span className="min-w-0 flex-1 truncate">{item.values.body}</span>
      {!accepted && (
        <Button variant="ghost" size="sm" onClick={onUndo}>
          Undo<span className="sr-only"> {item.values.body}</span>
        </Button>
      )}
    </li>
  );
}

/** One proposal beside the lines it came from. It opens as a form to correct it, or by itself
    when something is missing. */
function Proposal({
  item,
  incidentId,
  onAccept,
  onReject,
}: {
  item: Item;
  incidentId: string;
  onAccept: (event: Omit<NewEvent, "id">, values: Values) => void;
  onReject: (values: Values) => void;
}) {
  const { proposal, values } = item;
  const [editing, setEditing] = useState(!values.occurredAt);
  const [state, setState] = useState<ActionState>({});
  const form = useRef<HTMLFormElement>(null);
  const opened = useRef(editing);
  useEffect(() => {
    if (editing && !opened.current) {
      form.current?.querySelector("textarea")?.focus();
    }
    opened.current = editing;
  }, [editing]);

  function accept(entered: Values) {
    const read = checkEvent(entered, incidentId);
    // Blank means "now" when adding by hand; here it means nobody knows yet.
    const problem: ActionState | undefined = !read.event
      ? read.state
      : !read.event.occurredAt
        ? {
            fieldErrors: { occurredAt: "Enter when it happened" },
            values: entered,
          }
        : undefined;
    if (problem || !read.event?.occurredAt) {
      setState(problem ?? {});
      setEditing(true);
      return;
    }
    const { occurredAt, eventType, body } = read.event;
    onAccept(
      { occurredAt: occurredAt.toISOString(), eventType, body },
      entered,
    );
  }

  const { firstLine, lastLine } = proposal;
  const {
    label,
    icon: Icon,
    colour,
  } = EVENT_TYPE_CONFIG[values.eventType as TimelineEventType];
  const source = (
    <figure className="flex min-w-0 flex-col gap-1">
      <figcaption className="text-xs text-muted-foreground">
        From your text,{" "}
        {firstLine === lastLine
          ? `line ${firstLine}`
          : `lines ${firstLine} to ${lastLine}`}
      </figcaption>
      <pre className="max-h-48 overflow-auto rounded-lg bg-background p-2.5 font-mono text-xs whitespace-pre-wrap wrap-anywhere text-prose">
        {proposal.source}
      </pre>
    </figure>
  );
  const reject = (entered: () => Values): ReactNode => (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={() => onReject(entered())}
    >
      <XIcon aria-hidden="true" />
      Reject<span className="sr-only"> {values.body}</span>
    </Button>
  );

  if (editing) {
    return (
      <li data-item={item.id} className="rounded-lg border p-3">
        <form
          ref={form}
          className="flex flex-col gap-3"
          onSubmit={(submitted) => {
            submitted.preventDefault();
            accept(eventValues(submitted.currentTarget));
          }}
        >
          {!proposal.occurredAt && (
            <p className="text-[13px] text-warning-foreground">
              The text gives no time for this one. Enter it before accepting.
            </p>
          )}
          {/* Remounted after a refusal, so the fields show what was typed. */}
          <Fields
            key={JSON.stringify(state.values ?? {})}
            state={state}
            defaults={values}
          />
          {source}
          <div className="flex items-center gap-1.5">
            <Button type="submit" variant="outline" size="sm">
              <CheckIcon aria-hidden="true" className="text-success" />
              Accept<span className="sr-only"> {values.body}</span>
            </Button>
            {reject(() => (form.current ? eventValues(form.current) : values))}
          </div>
        </form>
      </li>
    );
  }
  return (
    <li
      data-item={item.id}
      className="flex flex-col gap-2.5 rounded-lg border p-3"
    >
      <div className="flex flex-col gap-1 text-sm">
        <p className="flex flex-wrap items-center gap-x-2.5 text-[13px] text-muted-foreground">
          <span className="flex items-center gap-1">
            <Icon aria-hidden="true" className={`size-3.5 ${colour}`} />
            {label}
          </span>
          <LocalTime value={values.occurredAt} />
        </p>
        <p className="whitespace-pre-wrap wrap-anywhere">{values.body}</p>
      </div>
      {source}
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          data-accept
          data-first
          variant="outline"
          size="sm"
          onClick={() => accept(values)}
        >
          <CheckIcon aria-hidden="true" className="text-success" />
          Accept<span className="sr-only"> {values.body}</span>
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
          <PencilIcon aria-hidden="true" />
          Edit<span className="sr-only"> {values.body}</span>
        </Button>
        {reject(() => values)}
      </div>
    </li>
  );
}
