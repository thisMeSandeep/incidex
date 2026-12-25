import { searchWords } from "@incidex/shared";

/** `text` with the words of a search marked, also inside longer words. */
export function Highlight({ text, search }: { text: string; search: string }) {
  const { words } = searchWords(search);
  if (words.length === 0) return text;
  // Longest first, so "checkout" is marked whole when "check" is searched too.
  const any = [...words]
    .sort((a, b) => b.length - a.length)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  // With a group in it, split() puts the matches at the odd places.
  return text.split(new RegExp(`(${any})`, "gi")).map((part, i) =>
    i % 2 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts of one text, always in this order
      <mark key={i} className="rounded-xs bg-highlight text-foreground">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}
