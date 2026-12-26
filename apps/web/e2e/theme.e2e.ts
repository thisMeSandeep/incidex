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

test("is dark until the person chooses, also to follow the computer", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(seeded().members);
  await expectTheme(page, "dark");

  await choose(page, "Light");
  await expectTheme(page, "light");
  await page.reload();
  await expectTheme(page, "light");

  await choose(page, "System");
  await expectTheme(page, "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expectTheme(page, "dark");
});

test("a saved light theme is there before anything is drawn, without hydration errors", async ({
  page,
}) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(() => {
    localStorage.setItem("theme", "light");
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
  ).toMatch(/\blight\b/);
  await expectTheme(page, "light");
  expect(problems).toEqual([]);
});

test("another open tab changes with it", async ({ context, page }) => {
  const other = await context.newPage();
  await page.goto(seeded().members);
  await other.goto(seeded().members);
  await choose(page, "Light");
  await expectTheme(other, "light");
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

test("the landing page is dark, and switches with one press", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await expectTheme(page, "dark");
  const toggle = page.getByRole("button", {
    name: "Switch between light and dark",
  });
  // Pressed until it answers: the page may not be ready yet.
  await expect(async () => {
    await toggle.click();
    await expect(page.locator("html")).toHaveClass(/light/, { timeout: 500 });
  }).toPass();
  await expectTheme(page, "light");
  await page.reload();
  await expectTheme(page, "light");
  await expect(async () => {
    await toggle.click();
    await expect(page.locator("html")).toHaveClass(/dark/, { timeout: 500 });
  }).toPass();
  await expectTheme(page, "dark");
});
