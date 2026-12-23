// Secrets out of text before it leaves Incidex (docs/03-tech-stack.md §6). Incident text is
// often pasted logs and config: they carry connection strings, tokens and addresses. Applied to
// everything sent to a model; step 6.1 reuses it for chat models.
//
// Regular expressions, so this is a net, not a guarantee: it catches the common shapes (JWTs,
// bearer tokens, well-known key prefixes, key=value secrets, credentials in URLs, emails). The
// text stored in Incidex is not changed.

const RULES: [RegExp, string][] = [
  // user:password@ in a URL (postgres://app:hunter2@db:5432), before emails: it looks like one.
  [/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/gi, "$1[credentials]@"],
  // A JWT: three base64url parts, the first two starting with {" encoded (eyJ).
  [/\beyJ[\w-]{4,}\.eyJ[\w-]{4,}\.[\w-]*/g, "[jwt]"],
  // Authorization: Bearer <anything>.
  [/\b(bearer)(\s+)[\w.~+/=-]+/gi, "$1$2[token]"],
  // Keys recognisable by their prefix: OpenAI/OpenRouter/Anthropic, GitHub, GitLab, Slack, AWS,
  // Google, Resend, Stripe, and Incidex's own agent tokens.
  [
    /\b(?:sk-(?:or-v1-|ant-|proj-)?[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|glpat-[\w-]{20,}|xox[abprs]-[\w-]{10,}|AKIA[0-9A-Z]{16}|AIza[\w-]{35}|re_\w{16,}|[rsp]k_(?:live|test)_\w{16,}|inx_[\w-]{16,})/g,
    "[key]",
  ],
  // Quoted assignments can contain spaces, punctuation and escaped quotes.
  [
    /\b(\w*(?:password|passwd|secret|api[_-]?key|access[_-]?key|token)\w*["']?\s*[:=]\s*)(["'])(?:\\[^\r\n]|(?!\2)[^\\\r\n])*\2/gi,
    "$1$2[secret]$2",
  ],
  // Unquoted NAME=value assignments, also used for truncated log lines.
  [
    /\b(\w*(?:password|passwd|secret|api[_-]?key|access[_-]?key|token)\w*["']?\s*[:=]\s*["']?)[^\s"',;&]{8,}/gi,
    "$1[secret]",
  ],
  // Email addresses: people's names, and they identify accounts.
  [/[\w.%+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/gi, "[email]"],
];

/**
 * The text with secrets and email addresses replaced by placeholders like [key]. Line breaks
 * are kept, so line numbers mean the same before and after (timeline extraction, step 6.2).
 */
export function maskSecrets(text: string): string {
  let masked = text;
  for (const [pattern, replacement] of RULES) {
    masked = masked.replace(pattern, replacement);
  }
  return masked;
}
