// How a page applies live row events (step 4.5): pure functions from packages/shared.
import {
  applyRowEvent,
  byOccurredAt,
  newestRows,
  parseLiveMessage,
  RESYNC,
  type RowEvent,
} from "@incidex/shared";
import { describe, expect, test } from "vitest";

const WS = "00000000-0000-4000-8000-0000000000aa";
const INC = "00000000-0000-4000-8000-0000000000bb";
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

type Row = {
  id: string;
  occurredAt: string;
  updatedAt: string;
  body: string;
};

const row = (
  n: number,
  body: string,
  updatedAt: string,
  occurredAt = updatedAt,
) => ({
  id: id(n),
  occurredAt,
  updatedAt,
  body,
});

const upsert = (r: Row): RowEvent => ({
  workspaceId: WS,
  incidentId: INC,
  entity: "timelineEvent",
  op: "upsert",
  row: r,
});

const remove = (n: number): RowEvent => ({
  workspaceId: WS,
  incidentId: INC,
  entity: "timelineEvent",
  op: "delete",
  id: id(n),
});

const T1 = "2026-12-05T10:00:00.000Z";
const T2 = "2026-12-05T10:01:00.000Z";
const T3 = "2026-12-05T10:02:00.000Z";

describe("applyRowEvent", () => {
  test("a new row is added in timeline order, not at the end", () => {
    const rows = [row(1, "first", T1), row(3, "third", T3)];
    const next = applyRowEvent(
      rows,
      upsert(row(2, "second", T2)),
      new Set(),
      byOccurredAt,
    );
    expect(next.map((r) => r.body)).toEqual(["first", "second", "third"]);
  });

  test("an older version arriving late does not replace a newer one", () => {
    const rows = [row(1, "edited", T2, T1)];
    const next = applyRowEvent(
      rows,
      upsert(row(1, "original", T1)),
      new Set(),
      byOccurredAt,
    );
    expect(next).toBe(rows);
  });

  test("a newer version replaces the row, and a changed time moves it", () => {
    const rows = [row(1, "a", T1), row(2, "b", T2)];
    const moved = { ...row(1, "a, later", T3), occurredAt: T3 };
    const next = applyRowEvent(rows, upsert(moved), new Set(), byOccurredAt);
    expect(next.map((r) => r.body)).toEqual(["b", "a, later"]);
  });

  test("the same event twice changes nothing the second time", () => {
    const deleted = new Set<string>();
    const once = applyRowEvent(
      [],
      upsert(row(1, "a", T1)),
      deleted,
      byOccurredAt,
    );
    const twice = applyRowEvent(
      once,
      upsert(row(1, "a", T1)),
      deleted,
      byOccurredAt,
    );
    expect(twice).toEqual(once);
  });

  test("a delete removes the row, and a late update cannot bring it back", () => {
    const deleted = new Set<string>();
    const rows = [row(1, "a", T1)];
    const gone = applyRowEvent(rows, remove(1), deleted, byOccurredAt);
    expect(gone).toEqual([]);
    const after = applyRowEvent(
      gone,
      upsert(row(1, "a, edited", T2)),
      deleted,
      byOccurredAt,
    );
    expect(after).toEqual([]);
  });

  test("deleting a row the page never had changes nothing", () => {
    const rows = [row(1, "a", T1)];
    expect(applyRowEvent(rows, remove(2), new Set(), byOccurredAt)).toBe(rows);
  });
});

describe("newestRows", () => {
  test("takes the newer version of each row, and neither adds nor removes any", () => {
    const cached = [row(1, "old", T1), row(2, "newer here", T3)];
    const rendered = [
      row(1, "saved", T2),
      row(2, "older", T2),
      row(3, "deleted meanwhile", T1),
    ];
    expect(newestRows(cached, rendered).map((r) => r.body)).toEqual([
      "saved",
      "newer here",
    ]);
  });

  test("the same array when nothing is newer, so the page does not render again", () => {
    const cached = [row(1, "a", T1)];
    expect(newestRows(cached, [row(1, "a", T1)])).toBe(cached);
  });
});

describe("parseLiveMessage", () => {
  test("reads row events and resync", () => {
    expect(parseLiveMessage(JSON.stringify(remove(1)))).toEqual(remove(1));
    expect(parseLiveMessage(JSON.stringify(RESYNC))).toEqual(RESYNC);
  });

  test("ignores what is not one of ours", () => {
    for (const payload of [
      "not json",
      "null",
      "[]",
      JSON.stringify({ op: "upsert" }),
      JSON.stringify({ ...remove(1), entity: "member" }),
      JSON.stringify({ ...upsert(row(1, "a", T1)), row: { id: id(1) } }),
      JSON.stringify({ ...remove(1), workspaceId: "not-a-uuid" }),
    ]) {
      expect(parseLiveMessage(payload)).toBeUndefined();
    }
  });
});
