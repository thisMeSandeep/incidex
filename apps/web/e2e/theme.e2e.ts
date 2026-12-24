import { expect, type Page, test } from "@playwright/test";
import { seeded, sessionFile } from "./seeded";

test.use({ storageState: sessionFile("ana") });

const CANVAS = { light: "rgb(247, 247, 248)", dark: "rgb(14, 14, 16)" };
const expectTheme = (page: Page, theme: keyof typeof CANVAS) =>
  expect(page.locator("body")).toHaveCSS("background-color", CANVAS[theme]);

async function choose(page: Page, name: "System" | "Light" | "Dark") {
  await page.getByRole("button", { name: "Account" }).click();
  await page.getByRole("menuitemradio", { name }).click();
}

test("follows the computer until the person chooses", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(seeded().members);
  await expectTheme(page, "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expectTheme(page, "light");

  await choose(page, "Dark");
  await expectTheme(page, "dark");
  await page.reload();
  await expectTheme(page, "dark");

  await choose(page, "System");
  await expectTheme(page, "light");
});

test("a saved dark theme is there before anything is drawn, without hydration errors", async ({
  page,
}) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() => {
    localStorage.setItem("theme", "dark");
    // The class at the moment the body's first content exists, long before React starts.
    new MutationObserver((_, observer) => {
      if (!document.body?.querySelector("header, main")) return;
      (window as { firstClass?: string }).firstClass =
        document.documentElement.className;
      observer.disconnect();
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto(seeded().members);
  await expect(page.getByRole("button", { name: "Account" })).toBeVisible();
  expect(
    await page.evaluate(() => (window as { firstClass?: string }).firstClass),
  ).toMatch(/\bdark\b/);
  await expectTheme(page, "dark");
  expect(problems).toEqual([]);
});

test("another open tab changes with it", async ({ context, page }) => {
  const other = await context.newPage();
  await page.goto(seeded().members);
  await other.goto(seeded().members);
  await choose(page, "Dark");
  await expectTheme(other, "dark");
});

test("works when the browser blocks storage", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("denied", "SecurityError");
      },
    });
  });
  await page.goto(seeded().members);
  await choose(page, "Light");
  await expectTheme(page, "light");
});
