import { describe, expect, test } from "vitest";
import { eventTime } from "../lib/day";
import { hiddenMatch } from "../lib/hidden-match";
import { linkAddress } from "../lib/link-address";
import {
  EVERYTHING,
  inTimelineView,
  readTimelineView,
  writeTimelineView,
} from "../lib/timeline-view";

const read = (search: string) => readTimelineView(new URLSearchParams(search));
const event = {
  eventType: "action",
  body: "Rolled back to v2.13.",
  createdByName: "Claude Code",
  createdByType: "agent" as const,
  updatedByName: "Ivo",
};
const all = { ...EVERYTHING, oldestFirst: false } as ReturnType<typeof read>;

describe("the timeline's view", () => {
  test("goes into the URL and comes back, beside what else is there", () => {
    const view = read(
      "q=pool+limit&by=agent&type=action&type=finding&order=asc",
    );
    expect(view).toEqual({
      q: "pool limit",
      writers: ["agent"],
      types: ["action", "finding"],
      oldestFirst: true,
    });
    const search = writeTimelineView("?tab=x&q=old", view);
    expect(read(search)).toEqual(view);
    expect(search).toContain("tab=x");
    expect(writeTimelineView("?q=old&by=agent", all)).toBe("");
  });

  test("drops values nobody could have chosen", () => {
    expect(read("by=robot&type=__proto__&order=sideways")).toEqual(all);
  });

  test("finds parts of words in the text, the type and the names", () => {
    for (const q of ["ROLLED", "v2.1", "claude", "ivo", "action back", " "]) {
      expect(inTimelineView(event, { ...all, q }), q).toBe(true);
    }
    expect(inTimelineView(event, { ...all, q: "rolled forward" })).toBe(false);
  });

  test("combines who wrote it with the type", () => {
    expect(inTimelineView(event, { ...all, writers: ["agent"] })).toBe(true);
    expect(inTimelineView(event, { ...all, writers: ["human"] })).toBe(false);
    expect(
      inTimelineView(event, { ...all, writers: ["agent"], types: ["finding"] }),
    ).toBe(false);
  });
});

test("a match that a folded text would hide is known", () => {
  expect(hiddenMatch("Alert 7 fired.", ["alert"])).toBe(false);
  expect(hiddenMatch("Alert 7 fired.", [])).toBe(false);
  expect(hiddenMatch("One\ntwo needle", ["needle"])).toBe(true);
  expect(hiddenMatch(`${"word ".repeat(20)}Needle`, ["needle"])).toBe(true);
  // In view, and once more further on.
  expect(hiddenMatch("pool\npool", ["pool"])).toBe(true);
});

test("a day is named only once the reader's zone is known", () => {
  const now = Date.now();
  const iso = new Date(now).toISOString();
  expect(eventTime(iso, now, true).day).toMatch(/^Today, /);
  expect(eventTime(iso, now + 86_400_000, true).day).toMatch(/^Yesterday, /);
  const later = Date.parse("2027-06-01T00:00:00Z");
  expect(eventTime("2026-12-25T09:05:00Z", later, false)).toMatchObject({
    day: "Friday, December 25, 2026",
    clock: "09:05 AM UTC",
  });
});

test("a typed link is a web or email address, or nothing", () => {
  expect(linkAddress(" example.com/graph ")).toBe("https://example.com/graph");
  expect(linkAddress("example.com:8080/x")).toBe("https://example.com:8080/x");
  expect(linkAddress("http://grafana/d/1")).toBe("http://grafana/d/1");
  expect(linkAddress("mailto:ana@example.com")).toBe("mailto:ana@example.com");
  for (const bad of [
    "",
    "the graph",
    "graph",
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "data:text/html,x",
    "https://",
  ]) {
    expect(linkAddress(bad), bad).toBeUndefined();
  }
});
