/**
 * What someone typed as a link, as a full address: "example.com/graph" gets https. Undefined for
 * anything that is not a web or email address, `javascript:` above all.
 */
export function linkAddress(typed: string): string | undefined {
  const text = typed.trim();
  if (!text || /\s/.test(text)) return undefined;
  // "localhost:3000" and "example.com:8080" have a port, not a scheme.
  const hasScheme = /^[a-z][a-z\d+.-]*:(?!\d)/i.test(text);
  let url: URL;
  try {
    url = new URL(hasScheme ? text : `https://${text}`);
  } catch {
    return undefined;
  }
  if (url.protocol === "mailto:") return url.href;
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
  const named = url.hostname.includes(".") || url.hostname === "localhost";
  return hasScheme || named ? url.href : undefined;
}
