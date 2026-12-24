import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium, type FullConfig } from "@playwright/test";
import { PEOPLE, SEED_FILE, type Seed, sessionFile } from "./seeded";

/** Seeds the database, then logs everyone in once, for the tests to share. */
export default async function globalSetup(config: FullConfig) {
  const output = execFileSync("bun", ["e2e/seed.ts"], { encoding: "utf8" });
  const json = output.trim().split("\n").at(-1) ?? "";
  const seed: Seed = JSON.parse(json);
  mkdirSync("test-results", { recursive: true });
  writeFileSync(SEED_FILE, json);

  const browser = await chromium.launch();
  await Promise.all(
    PEOPLE.map(async (who, i) => {
      const page = await browser.newPage({
        baseURL: config.projects[0]?.use.baseURL,
        // As from different computers: log-in allows three tries in ten seconds from one address.
        extraHTTPHeaders: { "x-forwarded-for": `203.0.113.${i + 1}` },
      });
      await page.goto("/sign-in");
      await page.getByLabel("Email").fill(seed[who]);
      await page.getByLabel("Password", { exact: true }).fill(seed.password);
      await page.getByRole("button", { name: "Log in" }).click();
      await page.waitForURL(who === "cleo" ? "**/home" : "**/w/*");
      await page.context().storageState({ path: sessionFile(who) });
      await page.close();
    }),
  );
  await browser.close();
}
