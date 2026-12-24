const HERE = "http://here.invalid";

/**
 * Only same-site paths, so `?next=` cannot send people to another site after log-in. Asked of
 * the URL parser, which decides as the browser will: it also reads "/\\evil.com" and a tab
 * between two slashes as another site.
 */
export function safeNext(next: string | null | undefined): string {
  if (!next?.startsWith("/")) return "/home";
  try {
    return new URL(next, HERE).origin === HERE ? next : "/home";
  } catch {
    return "/home"; // e.g. "//["
  }
}
