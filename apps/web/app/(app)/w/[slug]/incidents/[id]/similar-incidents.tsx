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
import { CheckIcon, HistoryIcon, WrenchIcon } from "lucide-react";
import Link from "next/link";
import {
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useTransition,
} from "react";
import { toast } from "sonner";
import {
  markSolutionUsedAction,
  unmarkSolutionUsedAction,
} from "@/actions/solutions";
import { Age } from "@/components/age";
import { Card, Nothing } from "@/components/card";
import { SeverityBadge, StatusGlyph } from "@/components/incident-look";
import { LongText } from "@/components/long-text";
import { Button } from "@/components/ui/button";
import { ago } from "@/lib/duration";
import { STATUS_CONFIG } from "@/lib/incident-config";
import { sendAction } from "@/lib/send-action";
import { useNow } from "@/lib/use-now";
import { useLive } from "./live-connection";
import { ListProblem } from "./live-incident";
import { RefetchFailed } from "./use-live-rows";
import { useMore } from "./use-more";

/** As JSON carries it: dates are strings. */
export type SuggestionsWire = IncidentSuggestions;

const PENDING_REFETCH_MS = 10_000;
const HEADING = "fixes-heading";

export function SimilarIncidents({
  slug,
  incidentId,
  initial,
  canMark,
  now: fromServer,
  onCount,
}: {
  slug: string;
  incidentId: string;
  initial: SuggestionsWire;
  canMark: boolean;
  /** The time as the server rendered the page. */
  now: number;
  onCount: (count: number) => void;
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
  const now = useNow(fromServer);
  const refetch = () => queryClient.invalidateQueries({ queryKey });
  const ids = { slug, incidentId };
  const solutionHref = (id: string) => `/w/${slug}/solutions/${id}`;

  const count = fixes.length + incidents.length;
  useEffect(() => onCount(count), [onCount, count]);
  const triedFirst = useMore(fixes, 3, "fixes");
  const closest = useMore(incidents, 3, "similar incidents");

  const waiting =
    status === "off" ? (
      <Nothing>
        Similar incidents are off: search by meaning is not set up on this
        server (no OpenRouter key).
      </Nothing>
    ) : status === "pending" ? (
      <div role="status">
        <Nothing>
          Looking for similar incidents… They appear a few seconds after the
          incident is saved or its description changes.
        </Nothing>
      </div>
    ) : undefined;

  return (
    // Two cards: what to do, and what to read. Beside each other where there is room.
    <div className="grid items-start gap-3 @4xl:grid-cols-2">
      <Card
        id={HEADING}
        icon={<WrenchIcon aria-hidden="true" className="text-event-action" />}
        title="Fixes to try"
        about={fixes.length || undefined}
      >
        <ListProblem
          live={{ error: query.error, refetch: () => void query.refetch() }}
          what="the similar incidents"
        />
        {used.length > 0 && (
          <Group title="Used here">
            {used.map((fix) => (
              <Row key={fix.id} href={solutionHref(fix.id)} title={fix.title}>
                <p className="flex items-start gap-1.5 text-success-foreground">
                  <CheckIcon
                    aria-hidden="true"
                    className="mt-0.5 size-3.5 shrink-0"
                  />
                  <span className="min-w-0 wrap-anywhere">
                    Used by {fix.usedByName}
                    {fix.usedByType === "agent" && " (agent)"}
                  </span>
                </p>
                <p>{usedOn(fix.usageCount)}</p>
                {canMark && (
                  <UseButton
                    action={unmarkSolutionUsedAction}
                    fields={{ ...ids, solutionId: fix.id }}
                    about={fix.title}
                    onDone={refetch}
                  >
                    Undo
                  </UseButton>
                )}
              </Row>
            ))}
          </Group>
        )}
        {waiting ??
          (fixes.length === 0 ? (
            <Nothing>
              {used.length > 0
                ? "No other fix was found."
                : "No fixes found. If you fix this one, add the solution, so the next one is found."}
            </Nothing>
          ) : (
            <>
              <Group title={used.length > 0 ? "Others to try" : undefined}>
                {triedFirst.items.map((fix) => (
                  <Row
                    key={fix.id}
                    href={solutionHref(fix.id)}
                    title={fix.title}
                  >
                    <p className="wrap-anywhere">
                      {percent(fix.similarity)} similar ·{" "}
                      {fix.usageCount === 0
                        ? "not used yet"
                        : usedOn(fix.usageCount).toLowerCase()}
                      {fix.via === "incident" &&
                        fix.incidentTitle &&
                        ` · fixed “${fix.incidentTitle}”`}
                    </p>
                    {fix.rootCause && (
                      <Part name="Root cause" text={fix.rootCause} />
                    )}
                    <Part name="Fix" text={fix.fix} />
                    {canMark && (
                      <UseButton
                        action={markSolutionUsedAction}
                        fields={{ ...ids, solutionId: fix.id }}
                        about={fix.title}
                        onDone={refetch}
                      >
                        <CheckIcon aria-hidden="true" />
                        Used this fix
                      </UseButton>
                    )}
                  </Row>
                ))}
              </Group>
              {triedFirst.more}
            </>
          ))}
      </Card>

      {!waiting && (
        <Card
          icon={<HistoryIcon aria-hidden="true" className="text-person" />}
          title="Similar incidents"
          about={incidents.length || undefined}
        >
          {incidents.length === 0 ? (
            <Nothing>No incident like this one was found.</Nothing>
          ) : (
            <Group>
              {closest.items.map((incident) => {
                const startedAt = new Date(incident.startedAt);
                return (
                  <Row
                    key={incident.id}
                    href={`/w/${slug}/incidents/${incident.id}`}
                    title={incident.title}
                  >
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <SeverityBadge severity={incident.severity} />
                      <span className="flex items-center gap-1.5">
                        <StatusGlyph status={incident.status} />
                        {STATUS_CONFIG[incident.status].label}
                      </span>
                      <Age value={startedAt} text={ago(startedAt, now)} />
                    </div>
                    <p>
                      {percent(incident.similarity)} similar ·{" "}
                      {incident.solutionCount === 0
                        ? "no solution recorded"
                        : `${incident.solutionCount} ${incident.solutionCount === 1 ? "solution" : "solutions"}`}
                    </p>
                  </Row>
                );
              })}
            </Group>
          )}
          {closest.more}
        </Card>
      )}
    </div>
  );
}

function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className={title ? "border-t pt-3" : "border-t"}>
      {title && (
        <h3 className="px-4 text-[13px] font-medium text-muted-foreground">
          {title}
        </h3>
      )}
      <ul className="divide-y divide-border">{children}</ul>
    </div>
  );
}

function Row({
  href,
  title,
  children,
}: {
  href: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-1.5 px-4 py-3 text-[13px] text-muted-foreground">
      <Link
        href={href}
        className="text-sm font-medium wrap-anywhere text-foreground decoration-input underline-offset-4 hover:underline"
      >
        {title}
      </Link>
      {children}
    </li>
  );
}

/** "Root cause", "Fix": a small name above what someone wrote. */
export function Part({ name, text }: { name: string; text: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <p className="text-xs text-muted-foreground">{name}</p>
      <LongText text={text} lines={3} className="text-sm text-prose" />
    </div>
  );
}

/** Marks or unmarks a fix. Its row then moves to the other group, and this button with it. */
function UseButton({
  action,
  fields,
  about,
  onDone,
  children,
}: {
  action: typeof markSolutionUsedAction;
  fields: Record<string, string>;
  /** Which fix, for a screen reader that hears only the button. */
  about: string;
  onDone: () => Promise<void>;
  children: ReactNode;
}) {
  const [pending, start] = useTransition();
  const button = useRef<HTMLButtonElement>(null);
  return (
    <Button
      ref={button}
      variant="outline"
      size="sm"
      className="mt-0.5 text-foreground"
      disabled={pending}
      focusableWhenDisabled
      onClick={() =>
        start(async () => {
          const { ok, error } = await sendAction(action, fields);
          if (error) toast.error(error);
          else if (ok) toast.success(ok);
          // Also after an error: a deleted solution or a double click means that what is shown
          // is out of date.
          const hadFocus = document.activeElement === button.current;
          await onDone();
          if (!error && hadFocus) {
            document.getElementById(HEADING)?.focus({ preventScroll: true });
          }
        })
      }
    >
      {children}
      <span className="sr-only"> {about}</span>
    </Button>
  );
}

const percent = (similarity: number) => `${Math.round(similarity * 100)}%`;
const usedOn = (count: number) =>
  `Used on ${count} ${count === 1 ? "incident" : "incidents"}`;
