// The embedder against answers shaped like OpenRouter's, served by a fetch of our own: no key,
// no network, no cost. The real service is checked by hand (docs/05-Implementation-plan.md 5.3).
import { describe, expect, it } from "vitest";
import { EmbeddingFailed, openRouterEmbedder } from "../src/embeddings";

function answering(status: number, body: unknown, seen: unknown[] = []) {
  const fetch = async (_url: string | URL | Request, init?: RequestInit) => {
    seen.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  };
  return fetch as typeof globalThis.fetch;
}

const ok = (embedding: number[]) => ({
  object: "list",
  model: "mongodb/voyage-4",
  data: [{ object: "embedding", embedding, index: 0 }],
  usage: { prompt_tokens: 3, total_tokens: 3 },
});

async function failure(promise: Promise<unknown>) {
  const error = await promise.catch((e) => e);
  expect(error).toBeInstanceOf(EmbeddingFailed);
  return error as EmbeddingFailed;
}

describe("openRouterEmbedder", () => {
  it("returns the vector, and asks only providers that keep nothing", async () => {
    const seen: unknown[] = [];
    const embedder = openRouterEmbedder({
      apiKey: "test",
      fetch: answering(200, ok([0.1, 0.2, 0.3]), seen),
    });
    expect(embedder.model).toBe("mongodb/voyage-4");
    expect(await embedder.embed("pool exhausted")).toEqual([0.1, 0.2, 0.3]);
    expect(seen[0]).toMatchObject({
      model: "mongodb/voyage-4",
      input: ["pool exhausted"],
      provider: { data_collection: "deny" },
    });
  });

  it.each([
    [401, /refused OPENROUTER_API_KEY \(401\): User not found/],
    [402, /no credits/],
    [404, /does not know this model/],
    [400, /refused the request/],
  ])("%i cannot be fixed by retrying", async (status, message) => {
    const embedder = openRouterEmbedder({
      apiKey: "test",
      fetch: answering(status, { error: { message: "User not found." } }),
    });
    const error = await failure(embedder.embed("secret text"));
    expect(error.retryable).toBe(false);
    expect(error.message).toMatch(message);
    expect(error.message).not.toMatch(/secret text/);
  });

  it.each([429, 500, 502, 503])("%i is retried later", async (status) => {
    const embedder = openRouterEmbedder({
      apiKey: "test",
      fetch: answering(status, { error: { message: "busy" } }),
    });
    expect((await failure(embedder.embed("x"))).retryable).toBe(true);
  });

  it("a slow answer times out, and can be retried", async () => {
    const slow = ((_url: string | URL | Request, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(init.signal?.reason),
        );
      })) as typeof fetch;
    const embedder = openRouterEmbedder({
      apiKey: "test",
      fetch: slow,
      timeoutMs: 50,
    });
    const error = await failure(embedder.embed("x"));
    expect(error.retryable).toBe(true);
    expect(error.message).toMatch(/did not answer within/);
  });

  it("no connection can be retried", async () => {
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    const embedder = openRouterEmbedder({ apiKey: "test", fetch: down });
    expect((await failure(embedder.embed("x"))).retryable).toBe(true);
  });
});
