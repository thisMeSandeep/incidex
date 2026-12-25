// The incident page's long lists: pages, and the views of findings and action items.
import { describe, expect, test } from "vitest";
import {
  ALL_ITEMS,
  inItemsView,
  readItemsView,
  sortItems,
  writeItemsView,
} from "../lib/action-items-view";
import {
  inFindingsView,
  readFindingsView,
  writeFindingsView,
} from "../lib/findings-view";
import { pageOf, readPaging, writePaging } from "../lib/paging";

const rows = Array.from({ length: 23 }, (_, i) => ({ id: `r${i}` }));

describe("pages", () => {
  test("hold their rows; past the end is the last page", () => {
    const second = pageOf(rows, { page: 2, rows: 10 });
    expect(second.items.map((row) => row.id)[0]).toBe("r10");
    expect(second.items).toHaveLength(10);
    expect(pageOf(rows, { page: 99, rows: 10 })).toMatchObject({
      page: 3,
      pages: 3,
    });
    expect(pageOf([], { page: 1, rows: 10 })).toEqual({
      page: 1,
      pages: 1,
      items: [],
    });
  });

  test("a row with an open form is on every page, once", () => {
    const stays = new Set(["r0", "r12"]);
    const ids = pageOf(rows, { page: 2, rows: 10 }, stays).items.map(
      (row) => row.id,
    );
    expect(ids).toHaveLength(11);
    expect(ids[0]).toBe("r0");
  });

  test("live in the URL beside other lists' pages, and drop nonsense", () => {
    const search = writePaging("?a-page=4", "b", { page: 2, rows: 50 }, 10);
    expect(search).toBe("?a-page=4&b-page=2&b-rows=50");
    const params = new URLSearchParams(search);
    expect(readPaging(params, "b", 10)).toEqual({ page: 2, rows: 50 });
    expect(writePaging("?b-page=2", "b", { page: 1, rows: 10 }, 10)).toBe("");
    for (const bad of ["b-page=-1&b-rows=7", "b-page=x", "b-page=1.5"]) {
      expect(readPaging(new URLSearchParams(bad), "b", 10)).toEqual({
        page: 1,
        rows: 10,
      });
    }
  });
});

const item = (id: string, more: object = {}) => ({
  id,
  title: `Item ${id}`,
  ownerId: null as string | null,
  ownerName: null as string | null,
  dueDate: null as string | null,
  doneAt: null as string | null,
  createdAt: `2026-12-0${id}T10:00:00.000Z`,
  ...more,
});
const TODAY = "2026-12-25";

describe("action items", () => {
  const late = item("1", {
    dueDate: "2026-12-20",
    ownerId: "u",
    ownerName: "Bo",
  });
  const done = item("2", { dueDate: "2026-12-01", doneAt: "2026-12-02" });
  const free = item("3");
  const soon = item("4", { dueDate: TODAY, ownerId: "v", ownerName: "Al" });
  const all = [late, done, free, soon];
  const shown = (search: string, today: string | undefined = TODAY) => {
    const view = readItemsView(new URLSearchParams(search));
    return sortItems(
      all.filter((one) => inItemsView(one, view, today)),
      view,
    ).map((one) => one.id);
  };

  test("by due day, those without one last in both orders", () => {
    expect(shown("")).toEqual(["2", "1", "4", "3"]);
    expect(shown("items-sort=due.desc")).toEqual(["4", "1", "2", "3"]);
    expect(shown("items-sort=owner.asc")).toEqual(["4", "1", "2", "3"]);
    expect(shown("items-sort=added.desc")).toEqual(["4", "3", "2", "1"]);
  });

  test("by state, owner and words", () => {
    expect(shown("items-state=open")).toEqual(["1", "4", "3"]);
    // Due today is not late yet, and done is never late.
    expect(shown("items-state=overdue")).toEqual(["1"]);
    expect(shown("items-state=overdue&items-state=done")).toEqual(["2", "1"]);
    expect(shown("items-owner=nobody")).toEqual(["2", "3"]);
    expect(shown("items-owner=u")).toEqual(["1"]);
    expect(shown("items-q=al")).toEqual(["4"]);
  });

  test("the view goes into the URL and comes back", () => {
    const search =
      "?tab=actions&items-q=a+b&items-state=open&items-sort=title.desc";
    const view = readItemsView(new URLSearchParams(search));
    expect(
      readItemsView(new URLSearchParams(writeItemsView("", view))),
    ).toEqual(view);
    expect(
      writeItemsView(search, { ...ALL_ITEMS, by: "due", order: "asc" }),
    ).toBe("?tab=actions");
    expect(
      readItemsView(new URLSearchParams("items-sort=nope.desc&items-state=x")),
    ).toEqual({ ...ALL_ITEMS, by: "due", order: "asc" });
  });
});

test("findings: by kind and by words, also in the evidence", () => {
  const finding = {
    kind: "root_cause" as const,
    statement: "The pool is too small.",
    evidence: "max=10",
    createdByName: "Claude Code",
    updatedByName: null,
  };
  const search = "findings-q=MAX+claude&findings-kind=root_cause";
  const view = readFindingsView(new URLSearchParams(search));
  expect(inFindingsView(finding, view)).toBe(true);
  expect(inFindingsView(finding, { ...view, kinds: ["hypothesis"] })).toBe(
    false,
  );
  expect(writeFindingsView("?tab=findings", view)).toBe(
    `?tab=findings&${search}`,
  );
});
