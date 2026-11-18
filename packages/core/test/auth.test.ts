// Sign-up through Better Auth's real endpoint, against incidex_test. The duplicate-email path
// must look identical to a new sign-up (no account enumeration) while emailing the real owner.
import { users } from "@incidex/db";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getAuth } from "../src/auth";
import { getDb } from "../src/db";
import { devOutbox } from "../src/email/mailer";

const PASSWORD = "correct horse battery";

async function signUp(email: string, name = "Someone") {
  const response = await getAuth().api.signUpEmail({
    body: { name, email, password: PASSWORD },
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
