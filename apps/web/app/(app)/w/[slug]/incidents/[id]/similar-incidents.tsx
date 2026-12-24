"use client";

// Similar incidents and fixes to try (step 5.5). The server renders them once; they change when
// the incident has been embedded (a second or two after it is saved or its description changes)
// and when someone marks a fix used. The realtime server then sends a hint with no data, and
// this fetches them again with the person's own session. Like the live rows, they are also
// fetched after a reconnect, on focus, on "resync", and every 10 s while still pending (in case
// the hint was lost: Redis down, the page opened before the worker finished).
import type { IncidentSuggestions } from "@incidex/core";
import { parseLiveMessage, RESYNC } from "@incidex/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useActionState, useEffect, useMemo } from "react";
import {
  markSolutionUsedAction,
  unmarkSolutionUsedAction,
} from "@/actions/solutions";
import { FormMessage } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { reachable } from "@/lib/reachable";
import { useLive } from "./live-connection";
import { RefetchFailed, refetchProblem } from "./use-live-rows";

/** As JSON carries it: dates are strings, which this component only shows as text. */
export type SuggestionsWire = IncidentSuggestions;

const PENDING_REFETCH_MS = 10_000;

export function SimilarIncidents({
  slug,
  incidentId,
  initial,
  canMark,
}: {
  slug: string;
  incidentId: string;
  initial: SuggestionsWire;
  canMark: boolean;
}) {
  const queryClient = useQueryClient();
  const { provider, state } = useLive();
  const queryKey = useMemo(() => ["suggestions", incidentId], [incidentId]);
  const url = `/api/w/${encodeURIComponent(slug)}/incidents/${encodeURIComponent(incidentId)}/suggestions`;

  const query = useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const response = await fetch(url, { signal, cache: "no-store" });
      if (!response.ok) throw new RefetchFailed(response.status);
      return ((await response.json()) as { suggestions: SuggestionsWire })
        .suggestions;
    },
    initialData: initial,
    refetchOnMount: false,
    refetchInterval: (q) =>
      q.state.data?.status === "pending" ? PENDING_REFETCH_MS : false,
    retry: (count, error) =>
      !(error instanceof RefetchFailed && error.status < 500) && count < 3,
  });

  // The hint from the realtime server, or a resync after its Redis came back.
  useEffect(() => {
    if (!provider) return;
    const onStateless = ({ payload }: { payload: string }) => {
      const message = parseLiveMessage(payload);
      if (
        message === RESYNC ||
        (message &&
          "type" in message &&
          message.type === "suggestions" &&
          message.incidentId === incidentId)
      ) {
        void queryClient.invalidateQueries({ queryKey });
      }
    };
    provider.on("stateless", onStateless);
    return () => {
      provider.off("stateless", onStateless);
    };
  }, [provider, queryClient, queryKey, incidentId]);

  // Connected (first time or again): a hint sent before that was not received.
  const listening = state.synced && state.connection === "connected";
  useEffect(() => {
    if (listening) void queryClient.invalidateQueries({ queryKey });
  }, [listening, queryClient, queryKey]);

  const { status, used, fixes, incidents } = query.data;
  const problem = refetchProblem(query.error, "the similar incidents");
  const marked = () => void queryClient.invalidateQueries({ queryKey });
  const ids = { slug, incidentId };

  return (
    <div className="flex flex-col gap-4">
      {problem && (
        <p role="alert" className="text-sm text-destructive-foreground">
          {problem}
        </p>
      )}

      {used.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium text-muted-foreground">
            Used here
          </h3>
          <ul className="divide-y divide-border rounded-lg border bg-card">
            {used.map((fix) => (
              <li key={fix.id} className="flex flex-col gap-1 p-3">
                <Link
                  href={`/w/${slug}/solutions/${fix.id}`}
                  className="font-medium underline"
                >
                  {fix.title}
                </Link>
                <span className="text-xs text-muted-foreground">
                  Marked used by {fix.usedByName}
                  {fix.usedByType === "agent" ? " (agent)" : ""} · used on{" "}
                  {fix.usageCount}{" "}
                  {fix.usageCount === 1 ? "incident" : "incidents"}
                </span>
                {canMark && (
                  <UseButton
                    action={unmarkSolutionUsedAction}
                    hidden={{ ...ids, solutionId: fix.id }}
                    label="Undo"
                    onDone={marked}
                  />
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {status === "off" ? (
        <p className="text-sm text-muted-foreground">
          Similar incidents are off: search by meaning is not set up on this
          server (no OpenRouter key).
        </p>
      ) : status === "pending" ? (
        <p className="text-sm text-muted-foreground" role="status">
          Looking for similar incidents… They appear a few seconds after the
          incident is saved or its description changes.
        </p>
      ) : fixes.length === 0 && incidents.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No similar incidents or fixes found. If you fix this one, record the
          solution so the next one is found.
        </p>
      ) : (
        <>
          {fixes.length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-medium text-muted-foreground">
                Fixes to try
              </h3>
              <ul className="divide-y divide-border rounded-lg border bg-card">
                {fixes.map((fix) => (
                  <li key={fix.id} className="flex flex-col gap-1 p-3">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <Link
                        href={`/w/${slug}/solutions/${fix.id}`}
                        className="font-medium underline"
                      >
                        {fix.title}
                      </Link>
                      <span className="text-xs text-muted-foreground">
                        {percent(fix.similarity)} similar
                        {fix.via === "incident" && fix.incidentTitle
                          ? `, fixed "${fix.incidentTitle}"`
                          : ""}
                        {" · "}
                        {fix.usageCount === 0
                          ? "not used yet"
                          : `used on ${fix.usageCount} ${fix.usageCount === 1 ? "incident" : "incidents"}`}
                      </span>
                    </div>
                    {fix.rootCause && (
                      <p className="whitespace-pre-wrap break-words text-sm">
                        <span className="text-muted-foreground">
                          Root cause:{" "}
                        </span>
                        {cut(fix.rootCause)}
                      </p>
                    )}
                    <p className="whitespace-pre-wrap break-words text-sm">
                      <span className="text-muted-foreground">Fix: </span>
                      {cut(fix.fix)}
                    </p>
                    {canMark && (
                      <UseButton
                        action={markSolutionUsedAction}
                        hidden={{ ...ids, solutionId: fix.id }}
                        label="Used this fix"
                        onDone={marked}
                      />
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {incidents.length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-medium text-muted-foreground">
                Similar incidents
              </h3>
              <ul className="flex flex-col gap-1 text-sm">
                {incidents.map((incident) => (
                  <li key={incident.id}>
                    <Link
                      href={`/w/${slug}/incidents/${incident.id}`}
                      className="underline"
                    >
                      {incident.title}
                    </Link>{" "}
                    <span className="text-xs text-muted-foreground">
                      {percent(incident.similarity)} similar ·{" "}
                      {incident.severity} · {incident.status} ·{" "}
                      {incident.solutionCount === 0
                        ? "no solution recorded"
                        : `${incident.solutionCount} ${incident.solutionCount === 1 ? "solution" : "solutions"}`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** A one-button form; after it ran (whatever the answer) the suggestions are fetched again. */
function UseButton({
  action,
  hidden,
  label,
  onDone,
}: {
  action: typeof markSolutionUsedAction;
  hidden: Record<string, string>;
  label: string;
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState(
    async (previous: Parameters<typeof action>[0], formData: FormData) => {
      const result = await reachable(action)(previous, formData);
      // A deleted solution or a double click: what is shown now is out of date either way.
      onDone();
      return result;
    },
    {},
  );
  return (
    <form action={formAction} className="flex flex-col gap-1">
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Button type="submit" disabled={pending} variant="outline" size="sm">
        {pending ? `${label}…` : label}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}

const percent = (similarity: number) => `${Math.round(similarity * 100)}%`;

// Long fixes are cut here; the solution's page has all of it.
const SHOWN = 600;
const cut = (text: string) =>
  text.length > SHOWN ? `${text.slice(0, SHOWN)}…` : text;
