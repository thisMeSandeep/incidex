// The audit log (step 7.2). Ivo is a responder, Jo a viewer.
import { type Browser, expect, test } from "@playwright/test";
import { loaded, seeded, sessionFile } from "./seeded";

async function openAs(browser: Browser, who: "ivo" | "jo") {
  const context = await browser.newContext({ storageState: sessionFile(who) });
  const page = await context.newPage();
  await page.goto(`/w/${seeded().shared}/audit`);
  await loaded(page);
  return page;
}

test("a failed call opens to what was sent, without its secrets; filters and pages", async ({
  browser,
}) => {
  const page = await openAs(browser, "ivo");
  const calls = page.getByRole("region", { name: "Calls" });
  const rows = calls.getByRole("listitem");
  await expect(rows).toHaveCount(50);
  await rows.first().locator("summary").click();
  await expect(rows.first()).toContainText("kind must be one of hypothesis");
  await expect(rows.first()).toContainText("The pool is too small.");
  await expect(calls).not.toContainText("hunter2");

  await page.getByRole("link", { name: "Older" }).click();
  await expect(rows).toHaveCount(11);
  await page.getByRole("link", { name: "Newest" }).click();
  await expect(rows).toHaveCount(50);

  await page.getByRole("button", { name: "Result: any" }).click();
  await page.getByRole("menuitemradio", { name: "Failed" }).click();
  await expect(rows).toHaveCount(1);
  await expect(page).toHaveURL(/outcome=error/);
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(rows).toHaveCount(50);
});

test("a viewer is told who can read it", async ({ browser }) => {
  const page = await openAs(browser, "jo");
  await expect(
    page.getByRole("main").getByText("Only admins and responders"),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Audit log" })).toHaveCount(0);
});
