"use client";

// Paste logs or chat, review the events the AI model found, accept or reject each (step 6.2).
// Accepted ones go through the page's outbox like events typed by hand: shown at once, sent
// again if the connection drops, saved under the person's name. Proposals live in this page
// only, so leaving with undecided ones asks first.
import { type TimelineProposal, uuidv7 } from "@incidex/shared";
import { useEffect, useRef, useState } from "react";
import { useConfirm } from "@/components/confirm";
import { SelectField } from "@/components/select-field";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";
import type { ActionState } from "@/lib/action-state";
import { requestExtraction } from "./extraction";
import type { NewEvent } from "./outbox";
import { Fields, readEventForm } from "./timeline-forms";

interface Item {
  /** Also the id the event is saved under, so accepting twice cannot add it twice. */
  id: string;
  proposal: TimelineProposal;
  decision?: "accepted" | "rejected";
}

export function ExtractEvents({
  url,
  incidentId,
  onAccept,
}: {
  url: string;
  incidentId: string;
  onAccept: (event: NewEvent) => void;
}) {
  const [text, setText] = useState("");
  const [zone, setZone] = useState<"local" | "UTC">("local");
  const [error, setError] = useState<string>();
  const [items, setItems] = useState<Item[]>([]);
  const [nothingFound, setNothingFound] = useState(false);
  const [running, setRunning] = useState<AbortController>();
  const { dialog, ask } = useConfirm();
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
        result.proposals.map((proposal) => ({ id: uuidv7(), proposal })),
      );
    }
  }

  const decide = (id: string, decision: Item["decision"]) =>
    setItems((list) =>
      list.map((item) => (item.id === id ? { ...item, decision } : item)),
    );

  async function finish() {
    if (
      undecided > 0 &&
      !(await ask({
        title: `Discard ${undecided} proposed ${undecided === 1 ? "event" : "events"}?`,
        description: "You have not accepted or rejected them yet.",
        action: "Discard",
      }))
    ) {
      return;
    }
    setItems([]);
    setText("");
  }

  if (items.length > 0) {
    return (
      <section
        aria-label="Proposed events"
        className="flex flex-col gap-3 rounded-md border border-input bg-card p-3"
      >
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-sm font-medium" role="status">
            {items.length} proposed {items.length === 1 ? "event" : "events"},{" "}
            {undecided} to decide
          </h3>
          <Button type="button" variant="outline" size="sm" onClick={finish}>
            {undecided > 0 ? "Discard the rest" : "Done"}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          An AI model read these from your text and can be wrong. Compare each
          one with its source. Nothing is added until you accept it.
        </p>
        <ol className="flex flex-col divide-y divide-border">
          {items.map((item) => (
            <li key={item.id} className="py-3">
              {item.decision ? (
                <p className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                  <span>
                    {item.decision === "accepted" ? "Accepted" : "Rejected"}:{" "}
                    {item.proposal.body}
                  </span>
                  {item.decision === "rejected" && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => decide(item.id, undefined)}
                    >
                      Undo
                    </Button>
                  )}
                </p>
              ) : (
                <ProposalForm
                  proposal={item.proposal}
                  incidentId={incidentId}
                  onAccept={(event) => {
                    onAccept({ id: item.id, ...event });
                    decide(item.id, "accepted");
                  }}
                  onReject={() => decide(item.id, "rejected")}
                />
              )}
            </li>
          ))}
        </ol>
        {dialog}
      </section>
    );
  }

  return (
    <details>
      <summary className="cursor-pointer text-sm text-muted-foreground">
        Read events from pasted logs or chat
      </summary>
      <form
        className="flex flex-col gap-2 pt-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!running) void extract();
        }}
      >
        <p
          id="extract-warning"
          className="rounded-md border border-warning/40 bg-warning-tint p-2 text-sm text-warning-foreground"
        >
          This text is sent to an outside AI model. Remove passwords, keys and
          customer data first: common secrets and email addresses are masked
          automatically, but not every kind is caught. Incidex does not save the
          text.
        </p>
        <textarea
          rows={8}
          value={text}
          // Not disabled while running: the text stays readable and can be copied.
          readOnly={Boolean(running)}
          onChange={(event) => setText(event.target.value)}
          placeholder="Paste logs, a chat export or alert messages"
          aria-label="Text to read events from"
          aria-describedby="extract-warning"
          aria-invalid={Boolean(error)}
          className={`${fieldClass} font-mono`}
        />
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label htmlFor="extract-zone">Times without a time zone are in</label>
          <SelectField
            id="extract-zone"
            value={zone}
            onValueChange={setZone}
            options={[
              {
                value: "local",
                label: `my time zone${localZone && ` (${localZone})`}`,
              },
              { value: "UTC", label: "UTC" },
            ]}
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={Boolean(running)}>
            {running ? "Reading…" : "Find events"}
          </Button>
          {running && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => running.abort()}
              >
                Cancel
              </Button>
              <span role="status" className="text-sm text-muted-foreground">
                This can take a minute. The rest of the page keeps working.
              </span>
            </>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive-foreground">
              {error}
            </p>
          )}
          {nothingFound && (
            <p role="status" className="text-sm text-muted-foreground">
              No events found in this text. Paste a part where something
              happens, or add an event by hand.
            </p>
          )}
        </div>
      </form>
    </details>
  );
}

/** One proposal, editable: a wrong time or wording is corrected before it is accepted. */
function ProposalForm({
  proposal,
  incidentId,
  onAccept,
  onReject,
}: {
  proposal: TimelineProposal;
  incidentId: string;
  onAccept: (event: Omit<NewEvent, "id">) => void;
  onReject: () => void;
}) {
  const [state, setState] = useState<ActionState>({});
  const { firstLine, lastLine } = proposal;
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(submitted) => {
        submitted.preventDefault();
        const read = readEventForm(submitted.currentTarget, incidentId);
        if (!read.event) {
          setState(read.state);
          return;
        }
        const { occurredAt, eventType, body } = read.event;
        // Blank means "now" when adding by hand; here it means nobody knows yet.
        if (!occurredAt) {
          setState({
            fieldErrors: { occurredAt: "Enter when it happened" },
            values: { occurredAt: "", eventType, body },
          });
          return;
        }
        onAccept({ occurredAt: occurredAt.toISOString(), eventType, body });
      }}
    >
      {!proposal.occurredAt && (
        <p className="text-sm text-warning-foreground">
          The text gives no time for this one. Enter it before accepting.
        </p>
      )}
      {/* Remounted after a refusal, so the fields show what was typed. */}
      <Fields
        key={JSON.stringify(state.values ?? {})}
        state={state}
        defaults={{
          occurredAt: proposal.occurredAt ?? "",
          eventType: proposal.eventType,
          body: proposal.body,
        }}
      />
      <figure className="flex flex-col gap-1">
        <figcaption className="text-xs text-muted-foreground">
          From your text,{" "}
          {firstLine === lastLine
            ? `line ${firstLine}`
            : `lines ${firstLine} to ${lastLine}`}
        </figcaption>
        <pre className="max-h-48 overflow-auto rounded bg-secondary p-2 text-xs whitespace-pre-wrap break-words">
          {proposal.source}
        </pre>
      </figure>
      <div className="flex items-center gap-3">
        <Button type="submit">Accept</Button>
        <Button
          type="button"
          variant="destructive"
          size="sm"
          onClick={onReject}
        >
          Reject
        </Button>
      </div>
    </form>
  );
}
