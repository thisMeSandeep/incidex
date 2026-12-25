import { searchWords } from "@incidex/shared";

/** Whether every word of a search is somewhere in these texts, also inside longer words. */
export function matches(q: string, texts: (string | null)[]): boolean {
  const text = texts.join("\n").toLowerCase();
  return searchWords(q).words.every((word) =>
    text.includes(word.toLowerCase()),
  );
}

/** `values` with this one added, or taken out if it was there. */
export const toggled = <T>(values: T[], value: T): T[] =>
  values.includes(value)
    ? values.filter((one) => one !== value)
    : [...values, value];
