// The timeline outbox (step 4.7): in order, once, and never lost without the person deciding.
// The network is a function here; the browser checks run it against the real server.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  type NewEvent,
  type SendResult,
  sendEvent,
  TimelineOutbox,
} from "../app/(app)/w/[slug]/incidents/[id]/outbox";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const event = (id: string): NewEvent => ({
  id,
  occurredAt: "2026-12-05T10:00:00.000Z",
  eventType: "action",
  body: `event ${id}`,
});

/** An outbox whose network answers from `answer`; records what was sent and saved. */
function make(answer: (e: NewEvent) => Promise<SendResult> | SendResult) {
  const sent: string[] = [];
  const saved: string[] = [];
  const outbox = new TimelineOutbox(
    async (e) => {
      sent.push(e.id);
      return answer(e);
    },
    (row) => saved.push((row as { id: string }).id),
  );
  outbox.start();
  return { outbox, sent, saved };
}

const settle = () => vi.advanceTimersByTimeAsync(0);
const states = (outbox: TimelineOutbox) =>
  outbox.snapshot().map((item) => `${item.id}:${item.state}`);

describe("online", () => {
  test("sends at once, puts the row in the list, then leaves the outbox", async () => {
    const { outbox, sent, saved } = make((e) => ({ kind: "saved", row: e }));
    outbox.add(event("a"));
    expect(states(outbox)).toEqual(["a:sending"]);
    await settle();
    expect(sent).toEqual(["a"]);
    expect(saved).toEqual(["a"]);
    expect(outbox.snapshot()).toEqual([]);
    expect(outbox.unsent).toBe(false);
  });
});

describe("offline", () => {
  test("waits, keeps order, and sends each once when the network is back", async () => {
    let up = false;
    const { outbox, sent, saved } = make((e) =>
      up ? { kind: "saved", row: e } : { kind: "later" },
    );
    outbox.add(event("a"));
    outbox.add(event("b"));
    await settle();
    // Only the first was tried: nothing overtakes it.
    expect(sent).toEqual(["a"]);
    expect(states(outbox)).toEqual(["a:waiting", "b:waiting"]);
    expect(outbox.unsent).toBe(true);

    up = true;
    outbox.wake();
    await settle();
    expect(saved).toEqual(["a", "b"]);
    expect(sent).toEqual(["a", "a", "b"]);
    expect(outbox.snapshot()).toEqual([]);
  });

  test("tries again by itself, waiting longer each time, at most 30 s", async () => {
    // The wait is picked at random in the upper half; here always its longest.
    vi.spyOn(Math, "random").mockReturnValue(0.999_999);
    const { outbox, sent } = make(() => ({ kind: "later" }));
    outbox.add(event("a"));
    await settle();
    for (const ceiling of [2_000, 4_000, 8_000, 16_000, 30_000, 30_000]) {
      const before = sent.length;
      await vi.advanceTimersByTimeAsync(ceiling);
      expect(sent.length).toBe(before + 1);
    }
  });

  test("a send that throws counts as 'later', not as lost", async () => {
    const { outbox } = make(() => {
      throw new TypeError("Failed to fetch");
    });
    outbox.add(event("a"));
    await settle();
    expect(states(outbox)).toEqual(["a:waiting"]);
  });
});

describe("refused", () => {
  test("only that event waits for the person; the next one still goes", async () => {
    const { outbox, saved } = make((e) =>
      e.id === "a"
        ? {
            kind: "refused",
            message: "Your role no longer lets you add events",
          }
        : { kind: "saved", row: e },
    );
    outbox.add(event("a"));
    outbox.add(event("b"));
    await settle();
    expect(saved).toEqual(["b"]);
    expect(outbox.snapshot()).toMatchObject([
      {
        id: "a",
        state: "failed",
        problem: "Your role no longer lets you add events",
      },
    ]);
    // Not sent again by itself, and still counts as unsent when leaving.
    await vi.advanceTimersByTimeAsync(120_000);
    expect(states(outbox)).toEqual(["a:failed"]);
    expect(outbox.unsent).toBe(true);
  });

  test("Try again sends it again, once allowed", async () => {
    let allowed = false;
    const { outbox, saved } = make((e) =>
      allowed || e.id !== "a"
        ? { kind: "saved", row: e }
        : { kind: "refused", message: "You are signed out." },
    );
    outbox.add(event("a"));
    outbox.add(event("c"));
    await settle();
    expect(saved).toEqual(["c"]);
    allowed = true; // signed in again in another tab
    outbox.retry("a");
    await settle();
    expect(saved).toEqual(["c", "a"]);
    expect(outbox.snapshot()).toEqual([]);
  });

  test("Discard drops it, and it is never sent", async () => {
    const { outbox, sent } = make(() => ({
      kind: "refused",
      message: "Not allowed.",
    }));
    outbox.add(event("a"));
    await settle();
    outbox.discard("a");
    expect(outbox.snapshot()).toEqual([]);
    expect(outbox.unsent).toBe(false);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(sent).toEqual(["a"]);
  });
});

describe("the page going away", () => {
  test("stopped: nothing is sent; started again (React in development): it carries on", async () => {
    const { outbox, sent } = make((e) => ({ kind: "saved", row: e }));
    outbox.stop();
    outbox.add(event("a"));
    await settle();
    expect(sent).toEqual([]);
    outbox.start();
    await settle();
    expect(sent).toEqual(["a"]);
  });
});

describe("sendEvent", () => {
  const answer = (status: number, body: unknown) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(body), { status })),
    );

  test("201 is saved, with the row", async () => {
    answer(201, { event: { id: "a" } });
    expect(await sendEvent("/x", event("a"))).toEqual({
      kind: "saved",
      row: { id: "a" },
    });
  });

  test("statuses that need the person are refused, with the server's words", async () => {
    for (const status of [401, 403, 404, 409, 422]) {
      answer(status, { error: `no (${status})` });
      expect(await sendEvent("/x", event("a"))).toEqual({
        kind: "refused",
        message: `no (${status})`,
      });
    }
  });

  test("a time in the future mentions the device's clock", async () => {
    answer(422, {
      error: "Time can't be in the future",
      fieldErrors: { occurredAt: "Time can't be in the future" },
    });
    const result = await sendEvent("/x", event("a"));
    expect(result.kind === "refused" && result.message).toContain(
      "device's clock",
    );
  });

  test("server errors, rate limits and no answer are tried again later", async () => {
    for (const status of [500, 502, 503, 429]) {
      answer(status, {});
      expect(await sendEvent("/x", event("a"))).toEqual({ kind: "later" });
    }
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    expect(await sendEvent("/x", event("a"))).toEqual({ kind: "later" });
  });

  test("an answer that is not JSON is tried again later", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () => new Response("<html>Bad gateway</html>", { status: 502 }),
      ),
    );
    expect(await sendEvent("/x", event("a"))).toEqual({ kind: "later" });
  });
});
