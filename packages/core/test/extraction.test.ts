// Timeline extraction (step 6.2) with a stand-in for the model: what core does around the call,
// and what it makes of the model's answer. The call itself is tested in packages/ai.
import { randomUUIDv7 } from "node:crypto";
import {
  type ExtractedEvent,
  ExtractionFailed,
  type TimelineExtractor,
} from "@incidex/ai";
import {
  EXTRACTION_LINES_MAX,
  EXTRACTION_TEXT_MAX,
  extractTimelineSchema,
} from "@incidex/shared";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { Actor } from "../src/actor";
import {
  Forbidden,
  NotFound,
  TooManyRequests,
  Unavailable,
  ValidationFailed,
} from "../src/errors";
import {
  extractTimeline,
  setTimelineExtractorForTests,
  timelineExtractionAvailable,
} from "../src/extraction/service";
import { dayIn, resolveTime } from "../src/extraction/times";
import { createIncident } from "../src/incidents/service";
import { closeRedis } from "../src/redis";
import {
  addTimelineEvent,
  listTimelineEvents,
} from "../src/timeline-events/service";
import { addMember, makeUser, makeWorkspace } from "./helpers";

const read: ExtractedEvent = {
  date: "2026-12-01",
  time: "14:03:05",
  utcOffset: null,
  unixTime: null,
  eventType: "detection",
  body: "Checkout started to fail.",
  firstLine: 1,
  lastLine: 1,
};

/** A model that answers with these events, and remembers what it was asked. */
function reading(...events: Partial<ExtractedEvent>[]) {
  const extract = vi.fn<TimelineExtractor["extract"]>(async () =>
    events.map((event) => ({ ...read, ...event })),
  );
  setTimelineExtractorForTests({ extract });
  return extract;
}

let workspace: { id: string; slug: string };
let admin: Actor;
let incidentId: string;
const TEXT = "14:03 checkout 502s\n14:05 rolled back v2.15\n14:09 recovered";
const ask = (more: object = {}) => ({
  incidentId,
  text: TEXT,
  timeZone: "UTC",
  ...more,
});

beforeAll(async () => {
  ({ workspace, actor: admin } = await makeWorkspace(await makeUser("Ana")));
  const incident = await createIncident(admin, {
    title: "Checkout down",
    severity: "SEV1",
    startedAt: "2026-12-01T14:00:00Z",
  });
  incidentId = incident.id;
});
afterEach(() => {
  setTimelineExtractorForTests(null);
  vi.restoreAllMocks();
});
afterAll(closeRedis);

describe("extractTimeline", () => {
  it("returns proposals with instants and the pasted lines, and saves nothing", async () => {
    const extract = reading(
      {},
      { time: "14:05:00", eventType: "action", firstLine: 2, lastLine: 3 },
      { date: null, time: null, firstLine: 3, lastLine: 3 },
    );
    const proposals = await extractTimeline(
      admin,
      ask({ text: TEXT.replaceAll("\n", "\r\n"), timeZone: "Asia/Kolkata" }),
    );
    expect(proposals).toEqual([
      {
        occurredAt: "2026-12-01T08:33:05.000Z",
        eventType: "detection",
        body: "Checkout started to fail.",
        source: "14:03 checkout 502s",
        firstLine: 1,
        lastLine: 1,
      },
      expect.objectContaining({
        source: "14:05 rolled back v2.15\n14:09 recovered",
      }),
      expect.objectContaining({ occurredAt: null }),
    ]);
    expect(extract).toHaveBeenCalledWith(
      expect.objectContaining({ text: TEXT, startedOn: "2026-12-01" }),
    );
    expect(await listTimelineEvents(admin, { incidentId })).toEqual([]);
  });

  it("makes proposals that can be added as they are, once", async () => {
    reading({ body: "  Rolled back v2.15.  " });
    const [proposal] = await extractTimeline(admin, ask());
    const accepted = {
      id: randomUUIDv7(),
      incidentId,
      occurredAt: proposal?.occurredAt,
      eventType: proposal?.eventType,
      body: proposal?.body,
    };
    const saved = await addTimelineEvent(admin, accepted);
    expect(saved).toMatchObject({
      body: "Rolled back v2.15.",
      occurredAt: new Date("2026-12-01T14:03:05Z"),
      createdByName: "Ana",
      createdByType: "human",
    });
    expect((await addTimelineEvent(admin, accepted)).id).toBe(saved.id);
  });

  it("drops events that point at no real line or say nothing, and repairs a range", async () => {
    reading(
      { firstLine: 0 },
      { firstLine: 4, lastLine: 4 },
      { firstLine: 1.5 },
      { body: " \0 " },
      { firstLine: 2, lastLine: 1 },
      { firstLine: 3, lastLine: 99 },
    );
    expect(
      (await extractTimeline(admin, ask())).map((p) => [
        p.firstLine,
        p.lastLine,
      ]),
    ).toEqual([
      [2, 2],
      [3, 3],
    ]);
  });

  it("keeps an endless answer within limits", async () => {
    reading(...Array.from({ length: 90 }, () => ({ body: "x".repeat(9_000) })));
    const proposals = await extractTimeline(
      admin,
      ask({ text: "y".repeat(5_000) }),
    );
    expect(proposals).toHaveLength(40);
    expect(proposals[0]?.body).toHaveLength(5_000);
    expect(proposals[0]?.source.length).toBeLessThanOrEqual(2_001);
  });

  it("refuses before paying: viewers, other workspaces, unknown incidents, bad input", async () => {
    const extract = reading({});
    const viewer = await addMember(workspace, "Vic", "viewer");
    await expect(extractTimeline(viewer.actor, ask())).rejects.toThrow(
      Forbidden,
    );
    const other = await makeWorkspace(await makeUser("Oto"));
    await expect(extractTimeline(other.actor, ask())).rejects.toThrow(NotFound);
    await expect(
      extractTimeline(admin, ask({ incidentId: randomUUIDv7() })),
    ).rejects.toThrow(NotFound);
    for (const [field, value] of [
      ["text", "  \n "],
      ["text", "x".repeat(EXTRACTION_TEXT_MAX + 1)],
      ["text", "x\n".repeat(EXTRACTION_LINES_MAX + 1)],
      ["text", "binary \0 output"],
      ["timeZone", "Mars/Olympus"],
      ["timeZone", undefined],
    ] as const) {
      const error = await extractTimeline(admin, ask({ [field]: value })).catch(
        (e) => e,
      );
      expect(error).toBeInstanceOf(ValidationFailed);
      expect(Object.keys(error.fieldErrors)).toEqual([field]);
    }
    expect(extract).not.toHaveBeenCalled();
  });

  it("allows ten in a row per person, and tells when to come back", async () => {
    const extract = reading({});
    const { actor: busy } = await addMember(workspace, "Bo", "responder");
    for (let i = 0; i < 10; i++) await extractTimeline(busy, ask());
    const error = await extractTimeline(busy, ask()).catch((e) => e);
    expect(error).toBeInstanceOf(TooManyRequests);
    expect(error.message).toMatch(/Try again in \d+ seconds/);
    expect(extract).toHaveBeenCalledTimes(10);
    const { actor: other } = await addMember(workspace, "Cy", "responder");
    await expect(extractTimeline(other, ask())).resolves.toHaveLength(1);
  });

  it("says what the person can do when the model fails, and logs why", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { actor } = await addMember(workspace, "Di", "responder");
    for (const [reason, message] of [
      ["unavailable", /Try again in a moment/],
      ["misconfigured", /AI settings/],
      ["unusable", /shorter part/],
    ] as const) {
      setTimelineExtractorForTests({
        extract: async () => {
          throw new ExtractionFailed(`why: ${reason}`, reason);
        },
      });
      const error = await extractTimeline(actor, ask()).catch((e) => e);
      expect(error).toBeInstanceOf(Unavailable);
      expect(error.message).toMatch(message);
      expect(error.message).not.toMatch(/why/);
      expect(log).toHaveBeenLastCalledWith(
        `Timeline extraction failed: why: ${reason}`,
      );
    }
  });

  it("is off without a model", async () => {
    setTimelineExtractorForTests(null);
    expect(timelineExtractionAvailable()).toBe(false);
    await expect(extractTimeline(admin, ask())).rejects.toThrow(Unavailable);
    reading({});
    expect(timelineExtractionAvailable()).toBe(true);
  });
});

describe("resolveTime", () => {
  const startedAt = new Date("2026-12-01T14:00:00Z");
  const now = new Date("2026-12-23T00:00:00Z");
  const at = (
    written: Partial<ExtractedEvent>,
    clock: { timeZone?: string; startedAt?: Date; now?: Date } = {},
  ) =>
    resolveTime(
      { ...read, ...written },
      { timeZone: "UTC", startedAt, now, ...clock },
    )?.toISOString() ?? null;

  it("uses the written offset, and the chosen zone only when there is none", () => {
    const timeZone = "America/New_York";
    expect(at({ utcOffset: "Z" }, { timeZone })).toBe(
      "2026-12-01T14:03:05.000Z",
    );
    expect(at({ utcOffset: "+05:30" }, { timeZone })).toBe(
      "2026-12-01T08:33:05.000Z",
    );
    expect(at({ utcOffset: "-0800" }, { timeZone })).toBe(
      "2026-12-01T22:03:05.000Z",
    );
    expect(at({}, { timeZone })).toBe("2026-12-01T19:03:05.000Z");
  });

  it("follows daylight saving on both sides of a change", () => {
    const timeZone = "America/New_York"; // Clocks went back on 2026-11-01 at 06:00 UTC.
    const time = "12:00:00";
    expect(at({ date: "2026-10-31", time }, { timeZone })).toBe(
      "2026-10-31T16:00:00.000Z",
    );
    expect(at({ date: "2026-11-01", time }, { timeZone })).toBe(
      "2026-11-01T17:00:00.000Z",
    );
    expect(at({ date: "2026-11-01", time: "00:30:00" }, { timeZone })).toBe(
      "2026-11-01T04:30:00.000Z",
    );
  });

  it("puts a time without a date on the day closest to the start", () => {
    const midnight = { startedAt: new Date("2026-12-02T00:10:00Z") };
    expect(at({ date: null, time: "23:50" }, midnight)).toBe(
      "2026-12-01T23:50:00.000Z",
    );
    expect(at({ date: null, time: "00:20" }, midnight)).toBe(
      "2026-12-02T00:20:00.000Z",
    );
    // 01:00 on the 2nd in Kolkata is still the 1st in UTC.
    expect(
      at(
        { date: null, time: "01:00" },
        {
          timeZone: "Asia/Kolkata",
          startedAt: new Date("2026-12-01T19:20:00Z"),
        },
      ),
    ).toBe("2026-12-01T19:30:00.000Z");
  });

  it("does not put a time without a date in the future", () => {
    expect(
      at(
        { date: null, time: "01:55" },
        { now: new Date("2026-12-01T14:30:00Z") },
      ),
    ).toBe("2026-12-01T01:55:00.000Z");
  });

  it("reads Unix timestamps in any common unit", () => {
    const expected = "2026-12-01T14:03:05.000Z";
    for (const unit of [1, 1e3, 1e6, 1e9]) {
      expect(
        at({
          unixTime: 1_796_133_785 * unit,
          date: null,
          time: null,
        })?.slice(0, 19),
      ).toBe(expected.slice(0, 19));
    }
    expect(at({ unixTime: 5432 })).toBeNull();
  });

  it("gives no time rather than a wrong one", () => {
    for (const written of [
      { time: null },
      { time: "25:00:00" },
      { time: "around noon" },
      { date: "2026-02-30" },
      { date: "yesterday" },
    ]) {
      expect(at(written)).toBeNull();
    }
  });

  it("knows the day an instant falls on in a zone", () => {
    const instant = new Date("2026-12-01T20:00:00Z");
    expect(dayIn(instant, "UTC")).toBe("2026-12-01");
    expect(dayIn(instant, "Asia/Kolkata")).toBe("2026-12-02");
  });
});

it("accepts any zone a browser can report", () => {
  for (const timeZone of ["UTC", "Asia/Calcutta", "America/New_York"]) {
    expect(
      extractTimelineSchema.shape.timeZone.safeParse(timeZone).success,
    ).toBe(true);
  }
});
