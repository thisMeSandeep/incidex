import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { type FullConfig, request } from "@playwright/test";
import { PEOPLE, SEED_FILE, type Seed, sessionFile } from "./seeded";

/** Seeds the database, then logs everyone in once, for the tests to share. */
export default async function globalSetup(config: FullConfig) {
  const output = execFileSync("bun", ["e2e/seed.ts"], { encoding: "utf8" });
  const json = output.trim().split("\n").at(-1) ?? "";
  const seed: Seed = JSON.parse(json);
  mkdirSync("test-results", { recursive: true });
  writeFileSync(SEED_FILE, json);

  // Asked of the server, without a browser: only the session matters here, and nine pages at once
  // are slow. auth-pages.e2e.ts logs in through the form.
  const baseURL = config.projects[0]?.use.baseURL ?? "";
  for (const [i, who] of PEOPLE.entries()) {
    const client = await request.newContext({
      baseURL,
      extraHTTPHeaders: {
        origin: baseURL,
        // As from different computers: log-in allows three tries in ten seconds from one address.
        "x-forwarded-for": `203.0.113.${i + 1}`,
      },
    });
    const answer = await client.post("/api/auth/sign-in/email", {
      data: { email: seed[who], password: seed.password },
    });
    if (!answer.ok())
      throw new Error(`${who} cannot log in: ${answer.status()}`);
    await client.storageState({ path: sessionFile(who) });
    await client.dispose();
  }
}
