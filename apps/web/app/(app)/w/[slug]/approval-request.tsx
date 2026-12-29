"use client";

// An agent's request that waits for a person (step 7.1): on its incident, and on the approvals
// page. The buttons say what happens, not "Approve", which leaves people guessing.
import {
  APPROVAL_NOTE_MAX,
  type ApprovalAction,
  type ApprovalStatus,
  type IncidentStatus,
  type Severity,
} from "@incidex/shared";
import Link from "next/link";
import { type FormEvent, useState, useTransition } from "react";
import { toast } from "sonner";
import { decideApprovalAction } from "@/actions/approvals";
import { Avatar } from "@/components/avatar";
import { Field, helpId } from "@/components/field";
import { SeverityBadge, StatusGlyph } from "@/components/incident-look";
import { LocalTime } from "@/components/local-time";
import { LongText } from "@/components/long-text";
import { Modal } from "@/components/modal";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";
import { STATUS_CONFIG } from "@/lib/incident-config";
import { sendAction } from "@/lib/send-action";

/** An approval as JSON carries it: dates as ISO strings. */
export interface ApprovalRow {
  id: string;
  incidentId: string;
  incidentTitle: string;
  incidentStatus: IncidentStatus;
  incidentSeverity: Severity;
  action: ApprovalAction;
  reason: string;
  status: ApprovalStatus;
  agentId: string;
  agentName: string;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export const APPROVAL_WORDS: Record<
  ApprovalAction,
  { verb: string; button: string; done: string }
> = {
  resolve_incident: {
    verb: "resolve",
    button: "Resolve incident",
    done: "The incident is resolved.",
  },
  reopen_incident: {
    verb: "reopen",
    button: "Reopen incident",
    done: "The incident is open again.",
  },
};

export function ApprovalRequest({
  slug,
  approval,
  canDecide,
  showIncident = false,
  onDecided,
  onStale,
}: {
  slug: string;
  approval: ApprovalRow;
  canDecide: boolean;
  /** Which incident it is about. Not needed on the incident's own page. */
  showIncident?: boolean;
  onDecided: (id: string) => void;
  /** The list may be out of date: fetch it again. */
  onStale: () => void;
}) {
  const [pending, start] = useTransition();
  const [rejecting, setRejecting] = useState(false);
  const words = APPROVAL_WORDS[approval.action];
  const { incidentTitle, agentName } = approval;

  const decide = (decision: "approved" | "rejected", note = "") =>
    start(async () => {
      const { error } = await sendAction(decideApprovalAction, {
        slug,
        approvalId: approval.id,
        decision,
        note,
      });
      if (error) {
        // A toast, because the card may go away: someone else decided first.
        toast.error(error, { description: incidentTitle });
        onStale();
        return;
      }
      setRejecting(false);
      toast.success(
        decision === "approved"
          ? words.done
          : `Rejected. ${agentName} can read your answer on the incident.`,
        { description: incidentTitle },
      );
      onDecided(approval.id);
      // The button that had the keyboard's place is gone.
      document.getElementById("content")?.focus({ preventScroll: true });
    });

  return (
    <article
      aria-label={`${agentName} asks to ${words.verb}: ${incidentTitle}`}
      className="flex flex-col gap-3 rounded-xl border border-dashed border-agent/50 bg-card p-4 text-sm"
    >
      <div className="flex items-start gap-3">
        <Avatar id={approval.agentId} name={agentName} type="agent" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="wrap-anywhere">
            <span className="font-medium">{agentName}</span>
            <span className="text-muted-foreground"> (agent)</span> asks to{" "}
            {words.verb}{" "}
            {showIncident ? (
              <Link
                href={`/w/${slug}/incidents/${approval.incidentId}`}
                className="font-medium underline decoration-input underline-offset-2 hover:decoration-foreground"
              >
                {incidentTitle}
              </Link>
            ) : (
              "this incident"
            )}
          </p>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
            {showIncident && (
              <>
                <SeverityBadge severity={approval.incidentSeverity} />
                <span className="inline-flex items-center gap-1.5">
                  <StatusGlyph status={approval.incidentStatus} />
                  {STATUS_CONFIG[approval.incidentStatus].label}
                </span>
              </>
            )}
            <span>
              Asked <LocalTime value={approval.createdAt} />
            </span>
          </p>
          <LongText
            text={approval.reason}
            lines={3}
            className="mt-1 text-prose"
          />
        </div>
      </div>
      {canDecide ? (
        <div className="flex flex-wrap gap-2 pl-9">
          <Button
            size="sm"
            disabled={pending}
            focusableWhenDisabled
            onClick={() => decide("approved")}
          >
            {words.button}
          </Button>
          <Modal
            open={rejecting}
            onOpenChange={(open) => !pending && setRejecting(open)}
            title={`Don’t ${words.verb} it?`}
            description="The incident stays as it is."
            trigger={
              <Button variant="outline" size="sm" disabled={pending}>
                Reject
              </Button>
            }
          >
            <form
              className="flex flex-col gap-4"
              onSubmit={(event: FormEvent<HTMLFormElement>) => {
                event.preventDefault();
                const note = new FormData(event.currentTarget).get("note");
                decide("rejected", String(note ?? ""));
              }}
            >
              <Field
                label="Why not?"
                hint="optional"
                help="The agent reads this, so it knows what is still missing."
              >
                {(id) => (
                  <textarea
                    id={id}
                    name="note"
                    rows={3}
                    maxLength={APPROVAL_NOTE_MAX}
                    aria-describedby={helpId(id)}
                    className={fieldClass}
                  />
                )}
              </Field>
              <Button type="submit" disabled={pending} className="self-end">
                {pending ? "Rejecting…" : "Reject request"}
              </Button>
            </form>
          </Modal>
        </div>
      ) : (
        <p className="pl-9 text-[13px] text-muted-foreground">
          An admin or a responder decides.
        </p>
      )}
    </article>
  );
}
