import { describe, expect, test } from "vitest";
import { ago, duration, longDuration } from "../lib/duration";
import { filtersHref, readFilters } from "../lib/incident-filters";

const MINUTE = 60_000;

describe("duration", () => {
  test.each([
    [0, "under 1m"],
    [59_999, "under 1m"],
    [MINUTE, "1m"],
    [60 * MINUTE, "1h"],
    [130 * MINUTE, "2h 10m"],
    [24 * 60 * MINUTE - 1, "23h 59m"],
    [24 * 60 * MINUTE, "1d"],
    [40 * 24 * 60 * MINUTE, "40d"],
  ])("%d ms is %s", (ms, text) => expect(duration(ms)).toBe(text));

  test("in a heading", () => {
    expect(longDuration(59 * MINUTE)).toBeUndefined();
    expect(longDuration(60 * MINUTE)).toBe("1 hour");
    expect(longDuration(73 * 60 * MINUTE)).toBe("3 days");
  });

  test("a start slightly in the future is now, not negative", () => {
    expect(ago(new Date(30_000), 0)).toBe("just now");
    expect(ago(new Date(0), 5 * MINUTE)).toBe("5m ago");
  });
});

describe("incident filters", () => {
  test("a URL and back, with several values", () => {
    const url = "/x?status=investigating&status=mitigated&severity=SEV1&q=disk";
    const filters = readFilters(new URLSearchParams(url.split("?")[1]));
    expect(filters).toEqual({
      statuses: ["investigating", "mitigated"],
      severities: ["SEV1"],
      q: "disk",
    });
    expect(filtersHref("/x", filters)).toBe(url);
  });

  test("unknown and repeated values are dropped; no filter, no question mark", () => {
    const params = new URLSearchParams(
      "status=open&severity=SEV1&severity=SEV1&cursor=abc&q=%20",
    );
    const filters = readFilters(params);
    expect(filters).toEqual({ statuses: [], severities: ["SEV1"], q: "" });
    expect(filtersHref("/x", { ...filters, severities: [] })).toBe("/x");
  });
});
