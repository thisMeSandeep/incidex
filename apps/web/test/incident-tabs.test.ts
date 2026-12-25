import { expect, test } from "vitest";
import { readTab, tabSearch } from "../lib/incident-tabs";

const read = (search: string) => readTab(new URLSearchParams(search));

test("the tab is in the URL, beside the timeline's filters", () => {
  const search = tabSearch("?q=pool&tab=notes", "findings");
  expect(read(search)).toBe("findings");
  expect(search).toContain("q=pool");
  expect(tabSearch("?tab=notes&q=pool", "timeline")).toBe("?q=pool");
});

test("no tab, or one nobody knows, is the timeline", () => {
  for (const search of ["", "?tab=", "?tab=nope", "?tab=constructor"]) {
    expect(read(search), search).toBe("timeline");
  }
});
