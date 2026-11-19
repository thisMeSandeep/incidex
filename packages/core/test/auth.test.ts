// Sign-up through Better Auth's real endpoint, against incidex_test. The duplicate-email path
// must look identical to a new sign-up (no account enumeration) while emailing the real owner.
import { users } from "@incidex/db";
import { eq, sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getAuth } from "../src/auth";
import { getDb } from "../src/db";
import { devOutbox, setEmailTransportForTests } from "../src/email/mailer";

const PASSWORD = "correct horse battery";

const CALLBACK = "http://localhost:3000/verify-email?next=%2Fhome";

async function signUp(email: string, name = "Someone") {
  const response = await getAuth().api.signUpEmail({
    body: { name, email, password: PASSWORD, callbackURL: CALLBACK },
    asResponse: true,
  });
  return {
    status: response.status,
    // Ids and timestamps differ per user, so compare the shape, not the values.
    shape: shapeOf(await response.json()),
    setsSessionCookie: (response.headers.get("set-cookie") ?? "").includes(
      "session_token",
    ),
  };
}

function shapeOf(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(shapeOf);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, shapeOf(v)]),
    );
  }
  return typeof value;
}

function mailsTo(email: string) {
  return devOutbox.filter((m) => m.to === email);
}

async function userCount(email: string) {
  const [row] = await getDb()
    .select({ n: sql<number>`count(*)::int` })
    .from(users)
    .where(eq(sql`lower(${users.email})`, email.toLowerCase()));
  return row?.n ?? 0;
}

describe("sign-up with email and password", () => {
  it("a new address gets a confirmation email and no session yet", async () => {
    const email = "new-person@test.local";
    const result = await signUp(email, "New Person");

    expect(result.status).toBe(200);
    expect(result.setsSessionCookie).toBe(false);
    expect(await userCount(email)).toBe(1);
    const [mail] = mailsTo(email);
    expect(mail?.subject).toBe("Confirm your email for Incidex");
    expect(mail?.text).toContain("/api/auth/verify-email?token=");
  });

  it("an existing address: same response, no second user, the owner is told instead", async () => {
    const email = "owner@test.local";
    const first = await signUp(email, "Owner");
    devOutbox.length = 0;

    const second = await signUp(email, "Someone Else");

    // Indistinguishable from a new sign-up for whoever submitted the form...
    expect(second.status).toBe(first.status);
    expect(second.shape).toEqual(first.shape);
    expect(second.setsSessionCookie).toBe(false);
    // ...but nothing was created, and only the real owner hears about it.
    expect(await userCount(email)).toBe(1);
    const mails = mailsTo(email);
    expect(mails.map((m) => m.subject)).toEqual([
      "You already have an Incidex account",
    ]);
    expect(mails[0]?.text).toContain("Hi Owner"); // the stored name, not the form's
    expect(mails[0]?.text).not.toContain("verify-email");
  });

  it("treats a different letter case as the same address", async () => {
    const email = "mixed-case@test.local";
    await signUp(email, "Mixed");
    devOutbox.length = 0;

    await signUp("Mixed-Case@Test.LOCAL", "Mixed Again");

    expect(await userCount(email)).toBe(1);
    expect(mailsTo(email).map((m) => m.subject)).toEqual([
      "You already have an Incidex account",
    ]);
  });

  it("logging in before confirming is refused", async () => {
    const email = "unconfirmed@test.local";
    await signUp(email, "Unconfirmed");

    const response = await getAuth().api.signInEmail({
      body: { email, password: PASSWORD },
      asResponse: true,
    });
    expect(response.status).toBe(403);
    expect(((await response.json()) as { code?: string }).code).toBe(
      "EMAIL_NOT_VERIFIED",
    );
  });
});

function emailServiceDown() {
  setEmailTransportForTests(async () => ({
    ok: false,
    error: { name: "application_error", statusCode: null, message: "down" },
  }));
}

/** The confirmation link in the last email to `email`. */
function lastVerifyLink(email: string): string {
  const link = mailsTo(email)
    .at(-1)
    ?.text.match(/https?:\/\/\S+\/api\/auth\/verify-email\?\S+/)?.[0];
  if (!link) throw new Error(`no confirmation email to ${email}`);
  return link;
}

/** Opens a link the way a browser would; returns where it redirects. */
async function open(link: string) {
  const response = await getAuth().handler(new Request(link));
  return new URL(response.headers.get("location") ?? "", link);
}

async function resendVerification(email: string) {
  const response = await getAuth().api.sendVerificationEmail({
    body: { email, callbackURL: CALLBACK },
    asResponse: true,
  });
  return { status: response.status, body: await response.json() };
}

async function isVerified(email: string) {
  const [row] = await getDb()
    .select({ verified: users.emailVerified })
    .from(users)
    .where(eq(users.email, email));
  return row?.verified;
}

describe("when the email service is down", () => {
  afterEach(() => setEmailTransportForTests());

  it("sign-up still answers normally, so the person can ask for the email again later", async () => {
    emailServiceDown();
    const result = await signUp("outage@test.local", "Outage");
    expect(result.status).toBe(200);
    expect(result.setsSessionCookie).toBe(false);
    expect(await userCount("outage@test.local")).toBe(1);

    setEmailTransportForTests();
    await resendVerification("outage@test.local");
    expect(mailsTo("outage@test.local")).toHaveLength(1);
  });

  it("resending answers the same for real, unknown and outage cases (no account enumeration)", async () => {
    await signUp("waiting@test.local", "Waiting");

    const real = await resendVerification("waiting@test.local");
    const unknown = await resendVerification("never-signed-up@test.local");
    emailServiceDown();
    const duringOutage = await resendVerification("waiting@test.local");

    for (const result of [real, unknown, duringOutage]) {
      expect(result).toEqual({ status: 200, body: { status: true } });
    }
  });
});

describe("confirmation links", () => {
  afterEach(() => vi.useRealTimers());

  it("a resent link confirms the address and lands on the callback page with no error", async () => {
    const email = "resend-me@test.local";
    await signUp(email, "Resend Me");
    await resendVerification(email);
    expect(mailsTo(email)).toHaveLength(2);

    const landed = await open(lastVerifyLink(email));

    expect(landed.pathname).toBe("/verify-email");
    expect(landed.searchParams.get("error")).toBeNull();
    expect(landed.searchParams.get("next")).toBe("/home");
    expect(await isVerified(email)).toBe(true);
  });

  it("an expired link lands on the callback page with TOKEN_EXPIRED; a new link works", async () => {
    const email = "slow-reader@test.local";
    await signUp(email, "Slow Reader");
    const oldLink = lastVerifyLink(email);

    // 25 hours later: past the 24-hour expiry.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000);

    const landed = await open(oldLink);
    expect(landed.pathname).toBe("/verify-email");
    expect(landed.searchParams.get("error")).toBe("TOKEN_EXPIRED");
    expect(await isVerified(email)).toBe(false);

    await resendVerification(email);
    const fresh = await open(lastVerifyLink(email));
    expect(fresh.searchParams.get("error")).toBeNull();
    expect(await isVerified(email)).toBe(true);
  });
});
