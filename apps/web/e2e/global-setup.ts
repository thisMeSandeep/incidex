import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium, type FullConfig } from "@playwright/test";
import { SEED_FILE, type Seed, sessionFile } from "./seeded";

/** Seeds the database, then logs both people in once (sign-in is rate-limited). */
export default async function globalSetup(config: FullConfig) {
  const output = execFileSync("bun", ["e2e/seed.ts"], { encoding: "utf8" });
  const json = output.trim().split("\n").at(-1) ?? "";
  const seed: Seed = JSON.parse(json);
  mkdirSync("test-results", { recursive: true });
  writeFileSync(SEED_FILE, json);

  const browser = await chromium.launch();
  for (const who of ["ana", "bo"] as const) {
    const page = await browser.newPage({
      baseURL: config.projects[0]?.use.baseURL,
    });
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(seed[who]);
    await page.getByLabel("Password", { exact: true }).fill(seed.password);
    await page.getByRole("button", { name: "Log in" }).click();
    await page.waitForURL("**/home");
    await page.context().storageState({ path: sessionFile(who) });
    await page.close();
  }
  await browser.close();
}
