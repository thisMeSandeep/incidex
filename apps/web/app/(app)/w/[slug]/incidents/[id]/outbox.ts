"use client";

// Timeline events this page has added but the server has not confirmed (step 4.7). Every add
// goes through here, online or not: the event gets its id in the browser, shows at once, and is
// sent; if the network or the server is away it waits and is sent again later, in order. The id
// makes sending twice harmless: the server returns the saved event instead of adding another.
//
// Kept in memory only (decided 2026-12-05): leaving the page with unsent events asks first.

/** An event as the person entered it, with the id the server will save it under. */
export interface NewEvent {
  id: string;
  occurredAt: string;
  eventType: string;
  body: string;
}

export interface Pending extends NewEvent {
  /** waiting: not sent yet (or sent and to be sent again); failed: needs the person. */
  state: "waiting" | "sending" | "failed";
  problem?: string;
}

export type SendResult =
  | { kind: "saved"; row: unknown }
  | { kind: "refused"; message: string }
  | { kind: "later" };

/** Waits between attempts: 2 s, 4 s, ... 30 s, at a random point in the upper half. */
function retryDelay(attempt: number): number {
  const ceiling = Math.min(30_000, 2_000 * 2 ** (attempt - 1));
  return ceiling / 2 + (Math.random() * ceiling) / 2;
}

export class TimelineOutbox {
  private items: Pending[] = [];
  private readonly listeners = new Set<() => void>();
  private running = false;
  private attempt = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;

  constructor(
    private readonly send: (event: NewEvent) => Promise<SendResult>,
    private readonly onSaved: (row: unknown) => void,
  ) {}

  // For useSyncExternalStore: a new array after every change.
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  snapshot = () => this.items;

  /** True while anything is not confirmed by the server (failed ones included). */
  get unsent(): boolean {
    return this.items.length > 0;
  }

  add(event: NewEvent): void {
    this.set([...this.items, { ...event, state: "waiting" }]);
    void this.run();
  }

  /** The person asks to send a failed one again (after signing in, say). */
  retry(id: string): void {
    this.update(id, { state: "waiting", problem: undefined });
    this.wake();
  }

  /** The person gives up on one that failed; it was never saved. */
  discard(id: string): void {
    this.set(this.items.filter((item) => item.id !== id));
  }

  /** The network or the realtime connection is back: send now instead of at the next try. */
  wake(): void {
    clearTimeout(this.timer);
    this.attempt = 0;
    void this.run();
  }

  /** While the page is mounted (React may stop and start it again in development). */
  start(): void {
    this.stopped = false;
    void this.run();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  /** Sends waiting events one at a time, oldest first; stops at the first that must wait. */
  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (;;) {
        const next = this.items.find((item) => item.state === "waiting");
        if (!next || this.stopped) return;
        this.update(next.id, { state: "sending" });
        const result = await this.send(next).catch(
          (): SendResult => ({ kind: "later" }),
        );
        if (this.stopped) return;
        if (result.kind === "saved") {
          this.attempt = 0;
          // Into the list first, then out of the outbox: never a moment without it.
          this.onSaved(result.row);
          this.discard(next.id);
        } else if (result.kind === "refused") {
          // Only this one needs the person; the others may still go.
          this.update(next.id, { state: "failed", problem: result.message });
        } else {
          // Kept in order: nothing later is sent before it.
          this.update(next.id, { state: "waiting" });
          this.attempt += 1;
          this.timer = setTimeout(
            () => void this.run(),
            retryDelay(this.attempt),
          );
          return;
        }
      }
    } finally {
      this.running = false;
    }
  }

  private update(id: string, change: Partial<Pending>): void {
    this.set(
      this.items.map((item) =>
        item.id === id ? { ...item, ...change } : item,
      ),
    );
  }

  private set(items: Pending[]): void {
    this.items = items;
    for (const listener of this.listeners) listener();
  }
}

/** Statuses that need the person; anything else (5xx, 429, no answer) is sent again later. */
const NEEDS_PERSON = new Set([400, 401, 403, 404, 409, 413, 415, 422]);

/** Sends one event to the web app. Never throws. */
export async function sendEvent(
  url: string,
  event: NewEvent,
): Promise<SendResult> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(event),
      // A request that hangs is sent again; the id makes that safe even if it got through.
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return { kind: "later" };
  }
  const answer = (await response.json().catch(() => ({}))) as {
    event?: unknown;
    error?: string;
    fieldErrors?: Record<string, string>;
  };
  if (response.ok && answer.event) return { kind: "saved", row: answer.event };
  if (!NEEDS_PERSON.has(response.status)) return { kind: "later" };
  let message = answer.error ?? "This event was not saved.";
  if (answer.fieldErrors?.occurredAt) {
    message +=
      " If this device's clock is ahead, correct it, then add the event again.";
  }
  return { kind: "refused", message };
}
