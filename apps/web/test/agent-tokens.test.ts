import { describe, expect, it } from "vitest";
import { tokenState, until } from "../lib/agent-tokens";

const now = Date.parse("2026-12-29T12:00:00Z");
const day = 24 * 60 * 60_000;
const at = (days: number) => new Date(now + days * day);
const token = {
  createdAt: at(-1),
  lastUsedAt: null,
  revokedAt: null,
  expiresAt: null,
};

describe("tokenState", () => {
  it("a new token without an end has nothing to warn about", () => {
    expect(tokenState(token, now)).toEqual({
      works: true,
      expired: false,
      expiresSoon: false,
      unused: false,
    });
  });

  it("warns two weeks before the end; from the end on it does not work", () => {
    const ends = (days: number) =>
      tokenState({ ...token, expiresAt: at(days) }, now);
    expect(ends(15).expiresSoon).toBe(false);
    expect(ends(14).expiresSoon).toBe(true);
    expect(ends(0)).toMatchObject({
      works: false,
      expired: true,
      expiresSoon: false,
    });
  });

  it("unused: for 90 days, counted from its creation if it never was", () => {
    const old = { ...token, createdAt: at(-200) };
    expect(tokenState(old, now).unused).toBe(true);
    expect(tokenState({ ...old, lastUsedAt: at(-90) }, now).unused).toBe(true);
    expect(tokenState({ ...old, lastUsedAt: at(-89) }, now).unused).toBe(false);
    // Nothing to do about one that does not work.
    expect(tokenState({ ...old, revokedAt: at(-1) }, now).unused).toBe(false);
  });
});

it("until: rounded up to days, hours on the last day", () => {
  expect(until(new Date(now + 90 * day - 5_000), now)).toBe("in 90 days");
  expect(until(new Date(now + 5.5 * 60 * 60_000), now)).toBe("in 5h 30m");
});
