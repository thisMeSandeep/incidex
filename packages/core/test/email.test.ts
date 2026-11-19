// The mailer's retry rules, with a fake transport standing in for Resend's HTTP API (an
// outside service, not our database, so rule 5 does not apply). No real waiting: sleep is
// recorded instead.
import { afterEach, describe, expect, it } from "vitest";
import {
  deliver,
  EmailNotSent,
  type OutgoingEmail,
  RETRY_POLICY,
  type SendResult,
  type Transport,
} from "../src/email/mailer";

const email: OutgoingEmail = {
  to: "someone@test.local",
  subject: "Hello",
  html: "<p>Hello</p>",
  text: "Hello",
  kind: "invite",
  idempotencyKey: "invite/test-key",
};

const ok: SendResult = { ok: true };
const fail = (
  name: string,
  statusCode: number | null,
  retryAfterMs?: number,
): SendResult => ({
  ok: false,
  error: { name, statusCode, message: name },
  retryAfterMs,
});

/** A transport that answers with `results` in order, recording each call. */
function scripted(...results: (SendResult | Error)[]) {
  const calls: OutgoingEmail[] = [];
  const transport: Transport = async (sent) => {
    calls.push(sent);
    const next = results[calls.length - 1] ?? ok;
    if (next instanceof Error) throw next;
    return next;
  };
  return { transport, calls };
}

function recordSleeps() {
  const waits: number[] = [];
  return { waits, sleep: async (ms: number) => void waits.push(ms) };
}

describe("deliver", () => {
  const timeoutMs = RETRY_POLICY.timeoutMs;
  afterEach(() => {
    RETRY_POLICY.timeoutMs = timeoutMs;
  });

  it("retries a server error and succeeds, with the same idempotency key each time", async () => {
    const { transport, calls } = scripted(
      fail("internal_server_error", 500),
      ok,
    );
    const { waits, sleep } = recordSleeps();

    await deliver(transport, email, sleep);

    expect(calls).toHaveLength(2);
    expect(new Set(calls.map((c) => c.idempotencyKey))).toEqual(
      new Set(["invite/test-key"]),
    );
    expect(waits).toHaveLength(1);
    expect(waits[0]).toBeLessThanOrEqual(RETRY_POLICY.baseDelayMs);
  });

  it("retries network errors, thrown errors and rate limits", async () => {
    const { transport, calls } = scripted(
      fail("application_error", null),
      new Error("fetch failed"),
      ok,
    );
    await deliver(transport, email, recordSleeps().sleep);
    expect(calls).toHaveLength(3);

    const rateLimited = scripted(fail("rate_limit_exceeded", 429), ok);
    await deliver(rateLimited.transport, email, recordSleeps().sleep);
    expect(rateLimited.calls).toHaveLength(2);
  });

  it("waits as long as Retry-After asks, up to the cap", async () => {
    const { transport } = scripted(
      fail("rate_limit_exceeded", 429, 1_500),
      fail("rate_limit_exceeded", 429, 60_000),
      ok,
    );
    const { waits, sleep } = recordSleeps();
    await deliver(transport, email, sleep);
    expect(waits).toEqual([1_500, RETRY_POLICY.maxDelayMs]);
  });

  it("does not retry errors that will fail the same way again", async () => {
    for (const [name, status] of [
      ["validation_error", 422],
      ["invalid_api_key", 403],
      ["invalid_from_address", 422],
      ["daily_quota_exceeded", 429],
      ["invalid_parameter", null], // the SDK's own input check, not an outage
    ] as const) {
      const { transport, calls } = scripted(fail(name, status));
      await expect(
        deliver(transport, email, recordSleeps().sleep),
      ).rejects.toBeInstanceOf(EmailNotSent);
      expect(calls, name).toHaveLength(1);
    }
  });

  it("gives up after the last attempt", async () => {
    const { transport, calls } = scripted(
      fail("internal_server_error", 503),
      fail("internal_server_error", 503),
      fail("internal_server_error", 503),
      ok,
    );
    const error = await deliver(transport, email, recordSleeps().sleep).catch(
      (e) => e,
    );
    expect(error).toBeInstanceOf(EmailNotSent);
    expect(error).toMatchObject({ attempts: RETRY_POLICY.attempts });
    expect(calls).toHaveLength(RETRY_POLICY.attempts);
  });

  it("times out an attempt that never answers, then retries", async () => {
    RETRY_POLICY.timeoutMs = 20;
    let calls = 0;
    const hangsOnce: Transport = (_email, signal) => {
      calls += 1;
      if (calls > 1) return Promise.resolve(ok);
      // Ignores its signal on purpose: deliver must not depend on the transport honoring it.
      expect(signal).toBeInstanceOf(AbortSignal);
      return new Promise(() => {});
    };
    await deliver(hangsOnce, email, recordSleeps().sleep);
    expect(calls).toBe(2);
  });
});
