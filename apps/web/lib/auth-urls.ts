/**
 * Where a confirmation link lands: a public page that can explain an expired or invalid link
 * before forwarding to `next`. A protected page cannot: the proxy would redirect a logged-out
 * visitor to log in and drop Better Auth's `?error=` on the way. Browser only.
 */
export function verifyEmailCallbackURL(next: string): string {
  return `${window.location.origin}/verify-email?next=${encodeURIComponent(next)}`;
}
