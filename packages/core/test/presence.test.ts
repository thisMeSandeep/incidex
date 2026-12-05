// Presence (step 4.4): who has an incident open, from its notes document's awareness states.
// The functions live in shared (the browser uses them); tested here, like document names.
import {
  keepRecentlyLeft,
  type PresentPerson,
  peopleHere,
} from "@incidex/shared";
import { describe, expect, it } from "vitest";

const ana = { id: "u-ana", name: "Ana", color: "#b91c1c" };
const bo = { id: "u-bo", name: "Bo", color: "#15803d" };
const cy = { id: "u-cy", name: "Cy", color: "#1d4ed8" };

describe("peopleHere", () => {
  it("lists each person once, however many tabs, with you first", () => {
    const people = peopleHere(
      [
        [1, { user: cy }],
        [2, { user: ana, cursor: null }],
        [3, { user: bo }],
        [4, { user: ana }],
        [5, { user: ana }],
      ],
      bo.id,
    );
    expect(people).toEqual([
      { ...bo, tabs: 1, you: true },
      { ...ana, tabs: 3, you: false },
      { ...cy, tabs: 1, you: false },
    ]);
  });

  it("skips states without a valid user", () => {
    const people = peopleHere(
      [
        [1, {}],
        [2, { user: null }],
        [3, { user: { name: "No id" } }],
        [4, { user: { id: 7, name: "Number id", color: "#000000" } }],
        [5, null],
        [6, { user: bo }],
      ],
      ana.id,
    );
    expect(people.map((p) => p.id)).toEqual([bo.id]);
  });

  it("names someone without a name", () => {
    expect(
      peopleHere([[1, { user: { ...bo, name: "  " } }]], ana.id)[0]?.name,
    ).toBe("Someone");
  });

  it("is empty when nobody is here", () => {
    expect(peopleHere([], ana.id)).toEqual([]);
  });
});

describe("keepRecentlyLeft", () => {
  const here = (...users: (typeof ana)[]): PresentPerson[] =>
    users.map((u) => ({ ...u, tabs: 1, you: u.id === ana.id }));

  it("keeps someone who left for the grace period, then drops them", () => {
    const first = keepRecentlyLeft([], here(ana, bo), 0, 3_000);
    const left = keepRecentlyLeft(first, here(ana), 1_000, 3_000);
    expect(left.map((p) => [p.id, p.leftAt])).toEqual([
      [ana.id, undefined],
      [bo.id, 1_000],
    ]);
    // Still within 3 s of leaving: the time they left is kept, not reset.
    const later = keepRecentlyLeft(left, here(ana), 3_999, 3_000);
    expect(later.find((p) => p.id === bo.id)?.leftAt).toBe(1_000);
    expect(
      keepRecentlyLeft(later, here(ana), 4_000, 3_000).map((p) => p.id),
    ).toEqual([ana.id]);
  });

  it("shows a reload as never having left", () => {
    const first = keepRecentlyLeft([], here(ana, bo), 0, 3_000);
    const reloading = keepRecentlyLeft(first, here(ana), 100, 3_000);
    const back = keepRecentlyLeft(reloading, here(ana, bo), 900, 3_000);
    expect(back).toEqual(here(ana, bo));
  });
});
