// A stand-in for the embedding model in tests (step 5.4): tests never call OpenRouter. Each
// group of words below is one "meaning" (one direction), so texts that share no word can still
// mean the same thing, which is what search by meaning is about. Words outside every group get
// a direction of their own, far from everything else.
import type { Embedder } from "@incidex/ai";

const CONCEPTS = [
  ["pool", "connection", "connections", "slots", "database", "postgres", "db"],
  ["disk", "storage", "space", "full", "volume", "inode", "inodes"],
  ["dns", "resolve", "resolving", "hostname", "lookup", "nxdomain"],
  ["certificate", "certificates", "tls", "ssl", "expired", "handshake"],
  ["memory", "oom", "heap", "killed", "leak"],
  ["outage", "down", "unreachable", "offline"],
];

const DIMENSIONS = 1024;

/** Words with no meaning of their own, and the labels the worker adds: a real model gives
 * them little weight, so they do not dilute the meaning here either. */
const IGNORED = new Set(
  "a an the is it its of and or to in on at for by with why again during was were be this that symptoms root cause fix tags".split(
    " ",
  ),
);

/** One word's direction: its concept, or a fixed spot after the concepts for unknown words. */
function dimension(word: string): number {
  const concept = CONCEPTS.findIndex((group) => group.includes(word));
  if (concept >= 0) return concept;
  let hash = 0;
  for (const c of word) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return CONCEPTS.length + (hash % (DIMENSIONS - CONCEPTS.length));
}

/** Records the texts it was given; fails while `failing` is true. */
export function conceptEmbedder(model = "test/concepts") {
  const texts: string[] = [];
  const embedder = {
    model,
    texts,
    failing: false as boolean,
    async embed(text: string) {
      texts.push(text);
      if (embedder.failing) throw new Error("OpenRouter answered 503");
      const vector = new Array<number>(DIMENSIONS).fill(0);
      for (const word of text.toLowerCase().split(/[^a-z0-9]+/)) {
        if (word && !IGNORED.has(word)) {
          vector[dimension(word)] = (vector[dimension(word)] ?? 0) + 1;
        }
      }
      const length = Math.hypot(...vector) || 1;
      return vector.map((v) => v / length);
    },
  } satisfies Embedder & { texts: string[]; failing: boolean };
  return embedder;
}
