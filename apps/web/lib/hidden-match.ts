/** On the narrowest screen, this much of a first line is always in view. */
const IN_VIEW = 25;

/** Whether a search found something that a text cut to its first line may hide. */
export function hiddenMatch(text: string, words: string[]): boolean {
  if (words.length === 0) return false;
  const lineEnd = text.indexOf("\n");
  const seen = Math.min(IN_VIEW, lineEnd === -1 ? text.length : lineEnd);
  const lower = text.toLowerCase();
  // The last place: a word can be in view and also further on.
  return words.some((word) => {
    const at = lower.lastIndexOf(word.toLowerCase());
    return at !== -1 && at + word.length > seen;
  });
}
