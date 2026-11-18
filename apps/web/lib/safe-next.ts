/** Only same-site paths, so `?next=` cannot send people to another site after log-in. */
export function safeNext(next: string | null | undefined): string {
  return next?.startsWith("/") && !next.startsWith("//") ? next : "/home";
}
