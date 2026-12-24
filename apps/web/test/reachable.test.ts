// Server actions while offline (step 4.7): a message and the typed values, not the error page.
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  NO_ANSWER_MESSAGE,
  OFFLINE_MESSAGE,
  reachable,
} from "../lib/reachable";

afterEach(() => vi.unstubAllGlobals());

const form = () => {
  const data = new FormData();
  data.set("body", "Rolled back to v41.");
  data.set("$ACTION_ID_abc", "internal");
  return data;
};

describe("reachable", () => {
  test("the browser knows it is offline: nothing is sent, and what was typed comes back", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    const action = vi.fn(async () => ({ ok: "Saved." }));
    expect(await reachable(action)({}, form())).toEqual({
      error: OFFLINE_MESSAGE,
      values: { body: "Rolled back to v41." },
    });
    expect(action).not.toHaveBeenCalled();
  });

  test("the request fails on the way (fetch's TypeError): it may have been saved, so it does not say otherwise", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    const action = async () => {
      throw new TypeError("Failed to fetch");
    };
    expect((await reachable(action)({}, form())).error).toBe(NO_ANSWER_MESSAGE);
  });

  test("any other error is not hidden", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    const action = async () => {
      throw new Error("Server action not found");
    };
    await expect(reachable(action)({}, form())).rejects.toThrow(
      "Server action not found",
    );
  });

  test("online: the action's own answer", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    expect(await reachable(async () => ({ ok: "Saved." }))({}, form())).toEqual(
      { ok: "Saved." },
    );
  });
});
