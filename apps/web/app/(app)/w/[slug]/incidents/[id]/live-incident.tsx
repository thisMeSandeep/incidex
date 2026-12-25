"use client";

// The incident's own fields, kept live (step U.5): a list of one row, so it catches up after a
// reconnect, ignores late messages and refetches like the lists do.
import type { IncidentStatus, Severity } from "@incidex/shared";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { refetchProblem, useLiveRows } from "./use-live-rows";

/** An incident as JSON carries it: dates as ISO strings. */
export interface IncidentRow {
  id: string;
  title: string;
  description: string;
  severity: Severity;
  status: IncidentStatus;
  commanderId: string | null;
  commanderName: string | null;
  createdByName: string;
  createdByType: "human" | "agent";
  startedAt: string;
  resolvedAt: string | null;
  updatedAt: string;
}

interface LiveIncidentState {
  slug: string;
  incident: IncidentRow;
  problem?: string;
  /** Someone deleted it while this page was open. */
  gone: boolean;
}
const IncidentContext = createContext<LiveIncidentState | null>(null);

export function useIncident(): LiveIncidentState {
  const state = useContext(IncidentContext);
  if (!state) throw new Error("useIncident outside <LiveIncident>");
  return state;
}

const readIncident = (body: unknown) => [
  (body as { incident: IncidentRow }).incident,
];

export function LiveIncident({
  slug,
  initial,
  children,
}: {
  slug: string;
  /** The incident as the server rendered the page. */
  initial: IncidentRow;
  children: ReactNode;
}) {
  const rows = useMemo(() => [initial], [initial]);
  const live = useLiveRows({
    entity: "incident",
    incidentId: initial.id,
    url: `/api/w/${encodeURIComponent(slug)}/incidents/${encodeURIComponent(initial.id)}`,
    read: readIncident,
    initial: rows,
    order: () => 0,
  });
  const incident = live.rows[0] ?? initial;
  const gone = live.rows.length === 0;
  const problem = refetchProblem(live.error, "this incident");
  const state = useMemo(
    () => ({ slug, incident, problem, gone }),
    [slug, incident, problem, gone],
  );
  return <IncidentContext value={state}>{children}</IncidentContext>;
}

/** One message for the page: when this fails, the lists fail for the same reason. */
export function IncidentProblem() {
  const { problem, gone } = useIncident();
  const queryClient = useQueryClient();
  // Deleted: the bar says so (incident-bar.tsx), and trying again would not help.
  if (!problem || gone) return null;
  return (
    <Problem
      text={problem}
      onRetry={() => void queryClient.refetchQueries({ type: "active" })}
    />
  );
}

/** A list's own message, only while the incident itself could be fetched. */
export function ListProblem({
  live,
  what,
}: {
  live: { error: Error | null; refetch: () => void };
  what: string;
}) {
  const { problem: whole, gone } = useIncident();
  const problem = whole || gone ? undefined : refetchProblem(live.error, what);
  if (!problem) return null;
  return (
    <div>
      <Problem text={problem} onRetry={live.refetch} />
    </div>
  );
}

function Problem({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-lg bg-destructive-tint px-3 py-2 text-sm text-destructive-foreground"
    >
      <p className="min-w-48 flex-1">{text}</p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="text-foreground"
        onClick={onRetry}
      >
        Try again
      </Button>
    </div>
  );
}
