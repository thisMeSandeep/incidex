// Writing a postmortem section against streams shaped like OpenRouter's (step 6.4): no key, no
// network, no cost. The real model is checked by hand with scripts/check-postmortem.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configuredPostmortemWriter, WritingFailed } from "../src/postmortem";

const chunk = (delta: object, finish_reason: string | null = null) =>
  `data: ${JSON.stringify({ id: "c", created: 1, model: "test/chat", choices: [{ index: 0, delta, finish_reason }] })}\n\n`;

/** A stream of these texts; `end` is its finish reason, or null to break off there. */
function streaming(texts: string[], end: string | null = "stop") {
  const body = new ReadableStream({
    start(controller) {
      const send = (s: string) => controller.enqueue(encoder.encode(s));
      for (const content of texts) send(chunk({ role: "assistant", content }));
      if (end === null) {
        controller.error(new Error("socket closed"));
        return;
      }
      send(chunk({}, end));
      send("data: [DONE]\n\n");
      controller.close();
    },
  });
  return new Response(body, {
    headers: { "Content-Type": "text/event-stream" },
  });
}
const encoder = new TextEncoder();

function answering(answer: () => Response | Promise<Response>) {
  const fetch = vi.fn(async (_url: unknown, _init?: RequestInit) => answer());
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

beforeEach(() => {
  vi.stubEnv("OPENROUTER_API_KEY", "test-key");
  vi.stubEnv("CHAT_MODEL", "test/chat");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function write(
  incident = "Title: x",
  signal = new AbortController().signal,
) {
  const writer = configuredPostmortemWriter();
  if (!writer) throw new Error("Expected a writer");
  const got: string[] = [];
  let error: unknown;
  try {
    for await (const text of writer.write({
      section: "summary",
      incident,
      signal,
    }))
      got.push(text);
  } catch (e) {
    error = e;
  }
  return { got, error: error as WritingFailed | undefined };
}

describe("configuredPostmortemWriter", () => {
  it("is off without a key", () => {
    vi.stubEnv("OPENROUTER_API_KEY", "");
    expect(configuredPostmortemWriter()).toBeUndefined();
  });

  it("streams the text, and sends the record masked, as data", async () => {
    const fetch = answering(() => streaming(["Checkout ", "failed."]));
    const { got, error } = await write(
      "1| <b> password=hunter2hunter2 ana@acme.test",
    );
    expect(error).toBeUndefined();
    expect(got.join("")).toBe("Checkout failed.");
    const body = String(fetch.mock.calls[0]?.[1]?.body);
    expect(body).toContain("&lt;b&gt;");
    expect(body).toContain("[email]");
    expect(body).not.toMatch(/hunter2|ana@acme/);
    expect(JSON.parse(body)).toMatchObject({ stream: true });
  });

  it.each([
    ["a refused key", () => Response.json({}, { status: 401 }), false],
    ["an unknown model", () => Response.json({}, { status: 404 }), false],
    ["a stream that breaks off", () => streaming(["Che"], null), true],
    ["an answer without text", () => streaming([" "]), true],
    ["a filtered answer", () => streaming(["Che"], "content_filter"), true],
  ])("fails for %s", async (_, answer, retryable) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    answering(answer);
    const { error } = await write("SECRET-RECORD");
    expect(error).toBeInstanceOf(WritingFailed);
    expect(error?.retryable).toBe(retryable);
    expect(error?.message).not.toContain("SECRET-RECORD");
    // The SDK prints stream errors by itself unless told not to.
    expect(logged).not.toHaveBeenCalled();
  });

  it("keeps an answer that was cut at the length limit", async () => {
    answering(() => streaming(["Long text"], "length"));
    expect(await write()).toEqual({ got: ["Long text"], error: undefined });
  });

  it("writes without reasoning, or with little for a model that insists, and remembers which", async () => {
    vi.stubEnv("CHAT_MODEL", "test/insists");
    const asked: unknown[] = [];
    vi.stubGlobal("fetch", async (_url: unknown, init?: RequestInit) => {
      const { reasoning } = JSON.parse(String(init?.body));
      asked.push(reasoning);
      return reasoning.enabled === false
        ? Response.json(
            { error: { code: 400, message: "Reasoning is mandatory." } },
            { status: 400 },
          )
        : streaming(["Text."]);
    });
    expect(await write()).toEqual({ got: ["Text."], error: undefined });
    expect(await write()).toEqual({ got: ["Text."], error: undefined });
    expect(asked).toEqual([
      { enabled: false },
      { effort: "minimal" },
      { effort: "minimal" },
    ]);
  });

  it("does not ask again for another refusal", async () => {
    const fetch = answering(() =>
      Response.json({ error: { message: "Bad input" } }, { status: 400 }),
    );
    const { error } = await write();
    expect(error?.retryable).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("stops when told to", async () => {
    const stop = new AbortController();
    answering(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(encoder.encode(chunk({ content: "One" })));
              setTimeout(() => stop.abort(), 50);
            },
          }),
          { headers: { "Content-Type": "text/event-stream" } },
        ),
    );
    const { got, error } = await write("x", stop.signal);
    expect(got).toEqual(["One"]);
    expect(error).toBeInstanceOf(WritingFailed);
  });
});
