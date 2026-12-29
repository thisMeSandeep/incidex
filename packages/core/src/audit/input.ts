// What an agent sent, made safe to keep: no secrets, nothing huge, nothing Postgres refuses. The
// arguments may be anything at all: a call that failed the schema is recorded too.
import { maskSecrets } from "@incidex/ai";

const MAX_TEXT = 2_000;
const MAX_ENTRIES = 50;
const MAX_DEPTH = 5;
const MAX_TOTAL = 20_000;

const SECRET_NAME = /password|passwd|secret|api[_-]?key|access[_-]?key|token/i;

export function safeText(text: string, max = MAX_TEXT): string {
  // Not all of a long text: the mask's patterns get slow on very long words. Twice what is
  // kept, so that a secret at the cut is still whole when it is looked for.
  let start = text.slice(0, max * 2);
  if (start.length < text.length) {
    // The last word may be half a secret, which no pattern would recognise.
    const end = Math.max(start.lastIndexOf(" "), start.lastIndexOf("\n"));
    start = start.slice(0, Math.max(end, 0));
  }
  const masked = maskSecrets(start);
  const kept = masked.slice(0, max);
  const cut = kept.length < masked.length || start.length < text.length;
  // Postgres takes neither NUL nor half an emoji in JSON.
  return `${kept}${cut ? `… [${text.length} characters]` : ""}`
    .replaceAll("\0", "")
    .replace(/\p{Surrogate}/gu, "\uFFFD");
}

function safe(value: unknown, depth: number): unknown {
  if (typeof value === "string") return safeText(value);
  if (typeof value !== "object" || value === null) return value ?? null;
  if (depth >= MAX_DEPTH) return "[nested too deep]";
  if (Array.isArray(value)) {
    const kept = value.slice(0, MAX_ENTRIES).map((v) => safe(v, depth + 1));
    if (value.length > MAX_ENTRIES) kept.push(`… [${value.length} entries]`);
    return kept;
  }
  return Object.fromEntries(
    Object.entries(value)
      .slice(0, MAX_ENTRIES)
      .map(([name, v]) => [
        safeText(name, 100),
        SECRET_NAME.test(name.slice(0, 200)) ? "[secret]" : safe(v, depth + 1),
      ]),
  );
}

export function safeInput(input: unknown): unknown {
  const kept = safe(input ?? {}, 0);
  const size = JSON.stringify(kept).length;
  return size > MAX_TOTAL
    ? { note: `Too large to keep: ${size} characters.` }
    : kept;
}
