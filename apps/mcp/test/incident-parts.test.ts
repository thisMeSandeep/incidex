import { describe, expect, test } from "vitest";
import { incidentPart } from "../src/tools/incident-parts";

const incident = {
  id: "i",
  title: "T",
  status: "investigating",
  description: "",
};
const entry = (id: string, size = 10) => ({ id, text: "x".repeat(size) });
const ids = (list: unknown[]) => (list as { id: string }[]).map((e) => e.id);
const none = { timeline: [], findings: [], actionItems: [] };

describe("incidentPart", () => {
  test("a short incident is one part, every list oldest first", () => {
    const result = incidentPart(
      incident,
      {
        timeline: [entry("t1"), entry("t2")],
        findings: [entry("f1"), entry("f2")],
        actionItems: [entry("a1")],
      },
      1,
    );
    expect(result).toMatchObject({ part: 1, parts: 1, incident });
    expect(ids(result.timeline)).toEqual(["t1", "t2"]);
    expect(ids(result.findings)).toEqual(["f1", "f2"]);
    expect(ids(result.actionItems)).toEqual(["a1"]);
  });

  test("an empty incident has one part; part 2 does not exist", () => {
    expect(incidentPart(incident, none, 1).parts).toBe(1);
    expect(() => incidentPart(incident, none, 2)).toThrow("has 1 part.");
  });

  test("the newest events are in part 1, and the older ones follow", () => {
    const timeline = ["t1", "t2", "t3", "t4"].map((id) => entry(id, 18_000));
    const all = { ...none, timeline };
    expect(ids(incidentPart(incident, all, 1).timeline)).toEqual(["t3", "t4"]);
    const second = incidentPart(incident, all, 2);
    expect(ids(second.timeline)).toEqual(["t1", "t2"]);
    expect(second.incident).toEqual({
      id: "i",
      title: "T",
      status: "investigating",
    });
  });

  test("an entry longer than a part is whole, in a part of its own", () => {
    const timeline = [entry("t1"), entry("huge", 100_000), entry("t3")];
    const all = { ...none, timeline };
    const parts = [1, 2, 3].map((n) => incidentPart(incident, all, n));
    expect(parts.map((p) => ids(p.timeline))).toEqual([
      ["t3"],
      ["huge"],
      ["t1"],
    ]);
    expect(JSON.stringify(parts[1]).length).toBeGreaterThan(100_000);
  });

  test("a long description and a long first entry are not put together", () => {
    const long = { ...incident, description: "d".repeat(20_000) };
    const all = { ...none, findings: [entry("f1", 25_000)] };
    expect(incidentPart(long, all, 1).findings).toEqual([]);
    expect(ids(incidentPart(long, all, 2).findings)).toEqual(["f1"]);
  });
});
