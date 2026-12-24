/** Equal once line breaks are normalized (browsers may send \r\n for what was stored as \n). */
export function sameText(
  a: FormDataEntryValue,
  b: FormDataEntryValue,
): boolean {
  const norm = (v: FormDataEntryValue) =>
    typeof v === "string" ? v.replace(/\r\n?/g, "\n") : v;
  return norm(a) === norm(b);
}
