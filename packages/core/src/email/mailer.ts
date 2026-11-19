// Sending email. Resend is an outside service: it can be slow, rate-limit us, or be down.
// Every send is retried a few times with backoff, each attempt has a timeout, and every
// attempt of one send carries the same idempotency key, so a retry after a timeout that
// actually went through does not deliver a second copy.
//
// The retries run inside the request, so the total wait is kept to a few seconds. A durable
// outbox (retries over minutes, surviving a crash) needs a job queue; see the parking lot in
// docs/05-Implementation-plan.md.
import { randomUUID } from "node:crypto";
import { render } from "@react-email/render";
import type { ReactElement } from "react";
import { Resend } from "resend";
import { emailEnv } from "../env";

/** What the email is for. Logged and sent to Resend as a tag; never the address itself. */
export type EmailKind = "invite" | "verify-email" | "already-registered";

export interface Email {
  to: string;
  subject: string;
  react: ReactElement;
  kind: EmailKind;
}

/** One email, rendered, as a transport sends it. */
export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  kind: EmailKind;
  idempotencyKey: string;
}

export interface SendError {
  /** Resend's error name, e.g. "rate_limit_exceeded", "validation_error". */
  name: string;
  /** HTTP status, or null when no response came back (network error, timeout). */
  statusCode: number | null;
  message: string;
}

export type SendResult =
  | { ok: true }
  | { ok: false; error: SendError; retryAfterMs?: number };

/** Makes one delivery attempt. Must give up when `signal` aborts. */
export type Transport = (
  email: OutgoingEmail,
  signal: AbortSignal,
) => Promise<SendResult>;

/** Thrown when an email could not be sent, after retrying if the error allowed it. */
export class EmailNotSent extends Error {
  constructor(
    readonly kind: EmailKind,
    readonly attempts: number,
    readonly lastError: SendError,
  ) {
    super(
      `${kind} email not sent after ${attempts} attempt(s): ${lastError.name}: ${lastError.message}`,
    );
  }
}

export const RETRY_POLICY = {
  attempts: 3,
  /** Per attempt. Resend usually answers in well under a second. */
  timeoutMs: 3_000,
  /** The wait before retry n is random in [0, baseDelayMs * 4^(n-1)], at most maxDelayMs. */
  baseDelayMs: 300,
  maxDelayMs: 2_000,
};
// Worst case, all attempts time out: 3 × 3 s + 0.3 s + 1.2 s ≈ 10.5 s.

// These are permanent even though their status (429 or 409) looks temporary: retrying
// cannot help until a person changes something.
const NEVER_RETRY = new Set([
  "daily_quota_exceeded",
  "monthly_quota_exceeded",
  "invalid_idempotent_request",
]);

/**
 * Retry only what can succeed on a second try: no response at all, rate limits, server
 * errors, and the same idempotency key still being processed. A bad API key, an unverified
 * sender or an invalid address fails the same way every time, so it fails at once.
 */
export function isRetryable({ name, statusCode }: SendError): boolean {
  if (NEVER_RETRY.has(name)) return false;
  // The SDK reports network errors and timeouts as application_error with no status.
  // Its own input checks also have no status, but other names: those are bugs, not outages.
  if (statusCode === null) return name === "application_error";
  if (statusCode === 429) return true;
  if (statusCode === 409) return name === "concurrent_idempotent_requests";
  return statusCode >= 500;
}

export type Sleep = (ms: number) => Promise<void>;
const realSleep: Sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** "Full jitter": spreads retries out so many clients do not retry in step. */
function backoffMs(retry: number, retryAfterMs: number | undefined): number {
  const { baseDelayMs, maxDelayMs } = RETRY_POLICY;
  const jitter = Math.random() * baseDelayMs * 4 ** (retry - 1);
  return Math.min(maxDelayMs, Math.max(jitter, retryAfterMs ?? 0));
}

/** One attempt, bounded by a timeout even if the transport ignores its signal. */
async function attempt(
  transport: Transport,
  email: OutgoingEmail,
): Promise<SendResult> {
  const signal = AbortSignal.timeout(RETRY_POLICY.timeoutMs);
  const timedOut = new Promise<SendResult>((resolve) => {
    signal.addEventListener("abort", () =>
      resolve({
        ok: false,
        error: {
          name: "application_error",
          statusCode: null,
          message: `no answer within ${RETRY_POLICY.timeoutMs} ms`,
        },
      }),
    );
  });
  try {
    return await Promise.race([transport(email, signal), timedOut]);
  } catch (error) {
    // A thrown error (aborted fetch, DNS failure) means no answer: worth retrying.
    return {
      ok: false,
      error: {
        name: "application_error",
        statusCode: null,
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }
}

/** Sends with retries. Exported for tests; services call sendEmail. */
export async function deliver(
  transport: Transport,
  email: OutgoingEmail,
  sleep: Sleep = realSleep,
): Promise<void> {
  for (let n = 1; ; n++) {
    const result = await attempt(transport, email);
    if (result.ok) return;

    const { error } = result;
    const willRetry = isRetryable(error) && n < RETRY_POLICY.attempts;
    log(willRetry ? "warn" : "error", {
      event: willRetry ? "email_retry" : "email_not_sent",
      kind: email.kind,
      attempt: n,
      error: error.name,
      statusCode: error.statusCode,
      message: error.message,
    });
    if (!willRetry) throw new EmailNotSent(email.kind, n, error);
    await sleep(backoffMs(n, result.retryAfterMs));
  }
}

/** Structured log line. No email addresses: logs are kept longer than they need to be. */
function log(level: "warn" | "error", fields: Record<string, unknown>) {
  if (process.env.NODE_ENV === "test") return;
  console[level](JSON.stringify({ level, ...fields }));
}

// --- Transports -----------------------------------------------------------------------------

export interface SentEmail {
  to: string;
  subject: string;
  text: string;
  kind: EmailKind;
}

/** Emails "sent" without Resend configured. Tests read it; dev prints each one. */
export const devOutbox: SentEmail[] = [];

const devTransport: Transport = async ({ to, subject, text, kind }) => {
  devOutbox.push({ to, subject, text, kind });
  if (process.env.NODE_ENV !== "test") {
    console.info(
      `\n--- email (RESEND_API_KEY not set, not sent) ---\nTo: ${to}\nSubject: ${subject}\n\n${text}\n---\n`,
    );
  }
  return { ok: true };
};

function resendTransport(apiKey: string, from: string): Transport {
  const resend = new Resend(apiKey);
  return async (email, signal) => {
    const { error, headers } = await resend.emails.send(
      {
        from,
        to: email.to,
        subject: email.subject,
        html: email.html,
        text: email.text,
        tags: [{ name: "kind", value: email.kind.replaceAll("-", "_") }],
      },
      // Resend keeps the key for 24 hours: the same key returns the first result.
      { idempotencyKey: email.idempotencyKey, signal },
    );
    if (!error) return { ok: true };
    const retryAfter = Number(headers?.["retry-after"]);
    return {
      ok: false,
      error: {
        name: error.name,
        statusCode: error.statusCode,
        message: error.message,
      },
      retryAfterMs: Number.isFinite(retryAfter) ? retryAfter * 1000 : undefined,
    };
  };
}

let transport: Transport | undefined;
let sleep: Sleep = realSleep;

function getTransport(): Transport {
  if (!transport) {
    const { RESEND_API_KEY, EMAIL_FROM } = emailEnv();
    // Tests never send real email, even when .env has a Resend key.
    transport =
      process.env.NODE_ENV !== "test" && RESEND_API_KEY && EMAIL_FROM
        ? resendTransport(RESEND_API_KEY, EMAIL_FROM)
        : devTransport;
  }
  return transport;
}

/**
 * Tests only: replace the transport (to simulate Resend failing) and skip the backoff waits.
 * Call with no argument to go back to the dev outbox.
 */
export function setEmailTransportForTests(t?: Transport) {
  transport = t ?? devTransport;
  sleep = t ? async () => {} : realSleep;
}

/**
 * Renders and sends one email. Throws EmailNotSent if it could not be sent; the caller
 * decides what that means for the user.
 */
export async function sendEmail(email: Email): Promise<void> {
  const [html, text] = await Promise.all([
    render(email.react),
    render(email.react, { plainText: true }),
  ]);
  await deliver(
    getTransport(),
    {
      to: email.to,
      subject: email.subject,
      html,
      text,
      kind: email.kind,
      // One key per send, shared by its retries. Two sends (say, "resend email" clicked
      // twice) are two different emails with different links, so they get different keys.
      idempotencyKey: `${email.kind}/${randomUUID()}`,
    },
    sleep,
  );
}
