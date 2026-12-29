"use client";

import type { ApprovalStatus } from "@incidex/shared";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { Card } from "@/components/card";
import { AgentDrawing, EmptyState } from "@/components/empty-state";
import { LocalTime } from "@/components/local-time";
import { LongText } from "@/components/long-text";
import { Badge } from "@/components/ui/badge";
import {
  APPROVAL_WORDS,
  ApprovalRequest,
  type ApprovalRow,
} from "../approval-request";

export interface Approvals {
  pending: ApprovalRow[];
  decided: ApprovalRow[];
  /** All that wait: `pending` holds the first hundred. */
  total: number;
}

/**
 * The realtime server's messages are per incident, and this page is about all of them: it asks
 * again every few seconds, only while someone looks at it.
 */
const EVERY_MS = 5_000;

const OUTCOME: Record<
  Exclude<ApprovalStatus, "pending">,
  { label: string; badge: "success" | "destructive" | "outline" }
> = {
  approved: { label: "Approved", badge: "success" },
  rejected: { label: "Rejected", badge: "destructive" },
  superseded: { label: "Out of date", badge: "outline" },
};

export function ApprovalList({
  slug,
  initial,
  canDecide,
}: {
  slug: string;
  initial: Approvals;
  canDecide: boolean;
}) {
  const { data, error, refetch } = useQuery({
    queryKey: ["approvals", slug],
    queryFn: async ({ signal }): Promise<Approvals> => {
      const response = await fetch(
        `/api/w/${encodeURIComponent(slug)}/approvals`,
        { signal, cache: "no-store" },
      );
      if (!response.ok) throw new Error(`refetch: ${response.status}`);
      return response.json();
    },
    initialData: initial,
    refetchInterval: EVERY_MS,
    retry: false, // The next round is the retry.
  });
  const { pending, decided, total } = data;
  const again = () => void refetch();
  return (
    <>
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-destructive-tint px-3 py-2 text-sm text-destructive-foreground"
        >
          Could not refresh this list, so it may be out of date. Trying again by
          itself; if this stays, reload the page.
        </p>
      )}
      <section aria-label="Waiting" className="flex flex-col gap-3">
        {pending.length === 0 ? (
          <EmptyState drawing={<AgentDrawing />} title="Nothing is waiting">
            When an agent thinks an incident is over, or is back, its request
            shows up here and on the incident.
          </EmptyState>
        ) : (
          pending.map((approval) => (
            <ApprovalRequest
              key={approval.id}
              slug={slug}
              approval={approval}
              canDecide={canDecide}
              showIncident
              onDecided={again}
              onStale={again}
            />
          ))
        )}
        {total > pending.length && (
          <p className="text-sm text-muted-foreground">
            The first {pending.length} of {total}.
          </p>
        )}
      </section>
      {decided.length > 0 && (
        <Card title="Decided" about="the latest">
          <ul>
            {decided.map((approval) => (
              <Decided key={approval.id} slug={slug} approval={approval} />
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

function Decided({ slug, approval }: { slug: string; approval: ApprovalRow }) {
  const { status, decidedByName, decidedAt, decisionNote } = approval;
  if (status === "pending") return null;
  return (
    <li className="flex flex-col gap-1.5 border-t px-4 py-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 wrap-anywhere">
          {approval.agentName} asked to {APPROVAL_WORDS[approval.action].verb}{" "}
          <Link
            href={`/w/${slug}/incidents/${approval.incidentId}`}
            className="font-medium underline decoration-input underline-offset-2 hover:decoration-foreground"
          >
            {approval.incidentTitle}
          </Link>
        </p>
        <Badge variant={OUTCOME[status].badge}>{OUTCOME[status].label}</Badge>
      </div>
      <p className="text-[13px] text-muted-foreground">
        {decidedByName
          ? `By ${decidedByName}, `
          : "The incident was resolved or reopened by hand, "}
        {decidedAt && <LocalTime value={decidedAt} />}
      </p>
      {decisionNote && (
        <LongText text={decisionNote} lines={3} className="text-prose" />
      )}
    </li>
  );
}
