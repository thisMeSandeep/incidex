import { afterEach, describe, expect, it, vi } from "vitest";

// env.ts caches what it read, so each test imports a fresh copy.
async function freshEnv() {
  vi.resetModules();
  return import("../src/env");
}

describe("environment", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  // Docker Compose passes `${GITHUB_CLIENT_ID:-}` as "" when the VM's .env leaves it out.
  it("treats empty optional variables as unset", async () => {
    vi.stubEnv("GITHUB_CLIENT_ID", "");
    vi.stubEnv("GITHUB_CLIENT_SECRET", "");
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("EMAIL_FROM", "");
    const { authEnv, emailEnv } = await freshEnv();
    expect(authEnv().GITHUB_CLIENT_ID).toBeUndefined();
    expect(authEnv().GITHUB_CLIENT_SECRET).toBeUndefined();
    expect(emailEnv()).toEqual({});
  });

  it("still rejects a value that is set but wrong", async () => {
    vi.stubEnv("EMAIL_FROM", "mail.example.com");
    const { emailEnv } = await freshEnv();
    expect(() => emailEnv()).toThrow(/EMAIL_FROM/);
  });
});
