import { afterEach, describe, expect, it, vi } from "vitest";
import { requestExtraction } from "../app/(app)/w/[slug]/incidents/[id]/extraction";

const input = {
  incidentId: "0198c0de-0000-7000-8000-000000000001",
  text: "14:03 checkout 502s",
  timeZone: "UTC",
};
const ask = (more: object = {}, cancel = new AbortController().signal) =>
  requestExtraction("/extract", { ...input, ...more }, cancel);

function answering(response: () => Response | Promise<Response>) {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => response());
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

describe("requestExtraction", () => {
  it("returns the proposals", async () => {
    const fetch = answering(() => Response.json({ proposals: [] }));
    expect(await ask()).toEqual({ kind: "proposals", proposals: [] });
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1].body))).toEqual({
      text: input.text,
      timeZone: "UTC",
    });
  });

  it("does not send a text the server would refuse", async () => {
    const fetch = answering(() => Response.json({ proposals: [] }));
    expect(await ask({ text: " " })).toMatchObject({
      kind: "failed",
      message: expect.stringMatching(/Enter the text/),
    });
    expect(await ask({ text: "x".repeat(50_001) })).toMatchObject({
      message: expect.stringMatching(/at most 50000 characters/),
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("shows the server's message, or a plain one when it sent none", async () => {
    answering(() =>
      Response.json({ error: "Try again in 40 seconds." }, { status: 429 }),
    );
    expect(await ask()).toEqual({
      kind: "failed",
      message: "Try again in 40 seconds.",
    });
    answering(() => new Response("<h1>Bad gateway</h1>", { status: 502 }));
    expect(await ask()).toMatchObject({
      message: expect.stringMatching(/Something went wrong.*still here/),
    });
  });

  it("says when there is no connection", async () => {
    answering(() => {
      throw new TypeError("Failed to fetch");
    });
    expect(await ask()).toMatchObject({
      message: expect.stringMatching(/needs a connection/),
    });
  });

  it("is quiet about a cancelled request", async () => {
    const cancel = new AbortController();
    answering(() => {
      cancel.abort();
      throw new DOMException("Aborted", "AbortError");
    });
    expect(await ask({}, cancel.signal)).toEqual({ kind: "cancelled" });
  });
});
