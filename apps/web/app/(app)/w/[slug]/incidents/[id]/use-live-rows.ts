"use client";

// One live list of an incident's rows (timeline events since 4.5, solutions since 5.1). The
// server renders it once; after that, rows arrive as stateless messages on the page's realtime
// connection and go into TanStack Query's cache.
//
// Messages are a hint, Postgres is the truth: a message can be lost (the connection dropped,
// Redis was down, the server restarted), so the list is fetched again whenever that may have
// happened: once connected (and after every reconnect), on focus, on "resync", and when the
// server renders the page again.
import {
  applyRowEvent,
  type CachedRow,
  newestRows,
  parseLiveMessage,
  RESYNC,
  type RowEntity,
  type RowEvent,
} from "@incidex/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import { useLive } from "./live-connection";

/** Why the last refetch failed, when it is not worth retrying by itself. */
export class RefetchFailed extends Error {
  constructor(readonly status: number) {
    super(`refetch: ${status}`);
  }
}

export function useLiveRows<T extends CachedRow>({
  entity,
  incidentId,
  url,
  read,
  initial,
  order,
}: {
  /** Which rows: messages about other entities are ignored. */
  entity: RowEntity;
  incidentId: string;
  /** Where the current list is fetched (a GET route that checks the session). */
  url: string;
  /** The list out of the route's JSON answer. */
  read: (body: unknown) => T[];
  /** The server's list as it rendered the page. */
  initial: T[];
  order: (a: T, b: T) => number;
}) {
  const queryClient = useQueryClient();
  const { provider, state } = useLive();
  const queryKey = useMemo(() => [entity, incidentId], [entity, incidentId]);

  // Ids deleted while this page is open: a late upsert must not bring one back.
  const deleted = useRef(new Set<string>()).current;
  // Events that arrive while a refetch is under way: its answer may be older than they are,
  // so they are applied again on top of it.
  const inFlight = useRef(new Set<RowEvent[]>()).current;
  // Read through refs, so callers may pass new functions on every render.
  const readRef = useRef(read);
  readRef.current = read;
  const orderRef = useRef(order);
  orderRef.current = order;

  const query = useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const arrived: RowEvent[] = [];
      inFlight.add(arrived);
      try {
        const response = await fetch(url, { signal, cache: "no-store" });
        if (!response.ok) throw new RefetchFailed(response.status);
        let rows = readRef.current(await response.json());
        for (const event of arrived) {
          rows = applyRowEvent(rows, event, deleted, orderRef.current);
        }
        return rows;
      } finally {
        inFlight.delete(arrived);
      }
    },
    initialData: initial,
    // The server just rendered it; the first refetch comes once the connection is up.
    refetchOnMount: false,
    // Signed out or no longer allowed: asking again will not help.
    retry: (count, error) =>
      !(error instanceof RefetchFailed && error.status < 500) && count < 3,
  });

  /** One change into the cache, also for a refetch under way (see inFlight). */
  const apply = useCallback(
    (event: RowEvent) => {
      for (const arrived of inFlight) arrived.push(event);
      queryClient.setQueryData<T[]>(queryKey, (rows) =>
        rows ? applyRowEvent(rows, event, deleted, orderRef.current) : rows,
      );
    },
    [queryClient, queryKey, inFlight, deleted],
  );

  // Rows from the realtime server.
  useEffect(() => {
    if (!provider) return;
    const onStateless = ({ payload }: { payload: string }) => {
      const message = parseLiveMessage(payload);
      if (!message) return;
      if (message === RESYNC) {
        void queryClient.invalidateQueries({ queryKey });
        return;
      }
      // The agents here (4.6) are the presence list's.
      if (!("op" in message)) return;
      if (message.entity !== entity || message.incidentId !== incidentId) {
        return;
      }
      apply(message);
    };
    provider.on("stateless", onStateless);
    return () => {
      provider.off("stateless", onStateless);
    };
  }, [provider, queryClient, queryKey, entity, incidentId, apply]);

  // Connected (first time or again): anything published before that was not received. This
  // also covers the gap between the server rendering the page and the connection opening.
  const listening = state.synced && state.connection === "connected";
  // The browser knows at once when the network is gone; a socket can take a while to notice.
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  useEffect(() => {
    if (listening) void queryClient.invalidateQueries({ queryKey });
  }, [listening, queryClient, queryKey]);

  // The server rendered the page again (this person's own form posts call refresh()): fetch,
  // rather than trust a list that may be older than the cache.
  const firstInitial = useRef(initial);
  useEffect(() => {
    if (initial !== firstInitial.current) {
      void queryClient.invalidateQueries({ queryKey });
    }
  }, [initial, queryClient, queryKey]);

  // This person's own save renders the page again, which can be ahead of the message and the
  // refetch: without this, a changed value would show its old self for a moment.
  const rows = useMemo(
    () => newestRows(query.data, initial),
    [query.data, initial],
  );

  return {
    rows,
    apply,
    /** Takes out a row this page deleted or decided, without waiting for the message. */
    remove: (id: string) =>
      apply({ op: "delete", entity, incidentId, id } as RowEvent),
    error: query.error,
    refetch: () => void query.refetch(),
    /** Connected to the realtime server and the network: live messages arrive. */
    listening: listening && online,
    /** The realtime server refused this page (signed out, no access): no offline notice. */
    refused: state.refused !== undefined,
  };
}

/** What to tell the person when the list could not be fetched again. */
export function refetchProblem(
  error: Error | null,
  what: string,
): string | undefined {
  if (!error) return undefined;
  if (error instanceof RefetchFailed && error.status === 401) {
    return "You are signed out, so live updates have stopped. Sign in again to see changes.";
  }
  if (error instanceof RefetchFailed && error.status === 404) {
    return "This incident cannot be loaded: it may have been deleted, or you may no longer be a member.";
  }
  return `Could not refresh ${what}. What you see may be out of date.`;
}

function subscribeOnline(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}
