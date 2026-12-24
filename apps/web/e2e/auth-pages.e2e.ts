import { expect, type Page, test } from "@playwright/test";
import { loaded, seeded, sessionFile } from "./seeded";

const password = (page: Page) => page.getByLabel("Password", { exact: true });

test("a refused form puts the cursor in the first field to fix", async ({
  page,
}) => {
  await page.goto("/sign-up");
  await expect(password(page)).toHaveAccessibleDescription(
    "At least 8 characters.",
  );
  await page.getByLabel("Name").fill("Cleo");
  await page.getByLabel("Email").fill("cleo@");
  await password(page).fill("short");
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByLabel("Email")).toBeFocused();
  await expect(page.getByLabel("Email")).toHaveAccessibleDescription(
    "Enter a valid email address",
  );
  // What was typed is still there, and the rule is now an error.
  await expect(password(page)).toHaveValue("short");
  await expect(password(page)).toHaveAccessibleDescription(
    "Password must be at least 8 characters",
  );
});

test("the password can be shown and hidden without losing it", async ({
  page,
}) => {
  await page.goto("/sign-in");
  await password(page).fill("correct horse");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(password(page)).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(password(page)).toHaveAttribute("type", "password");
  await expect(password(page)).toHaveValue("correct horse");
});

test("after log-in, ?next= cannot lead to another site", async ({ page }) => {
  const { bo, password: secret, slug } = seeded();
  await page.goto(`/sign-in?next=${encodeURIComponent("/\\\\evil.test")}`);
  await page.getByLabel("Email").fill(bo);
  await password(page).fill(secret);
  await page.getByRole("button", { name: "Log in" }).click();
  // /home, which sends members on to their workspace.
  await expect(page).toHaveURL(`/w/${slug}`);
});

test("on phones nothing scrolls sideways, and the ring stays off the logo", async ({
  page,
}) => {
  for (const width of [320, 390, 600]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of [
      "/sign-in",
      "/sign-up",
      "/verify-email?error=TOKEN_EXPIRED",
      seeded().invite,
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading").first()).toBeVisible();
      await loaded(page);
      const extra = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(extra, `${path} at ${width}`).toBe(0);
      const logo = await page
        .getByRole("link", { name: "Incidex" })
        .boundingBox();
      const ring = await page.locator("main > svg > path").boundingBox();
      expect((logo?.x ?? 0) + (logo?.width ?? 0)).toBeLessThan(ring?.x ?? 0);
    }
  }
});

test.describe("logged in as someone else", () => {
  test.use({ storageState: sessionFile("ana") });

  test("an invite for another address offers a way to switch, and comes back", async ({
    page,
  }) => {
    const { invite, invited } = seeded();
    // The other tests still need this session.
    await page.route("**/api/auth/sign-out", (route) =>
      route.fulfill({ json: { success: true } }),
    );
    await page.goto(invite);
    await expect(page.getByText(`this invite is for ${invited}`)).toBeVisible();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(`/sign-in?next=${encodeURIComponent(invite)}`);
  });
});

test("a form pressed before the page is ready waits, and keeps what was typed", async ({
  page,
}) => {
  // The one auth form that is in the server's HTML; sign-in and sign-up are drawn by JavaScript.
  const url = "/verify-email?error=TOKEN_EXPIRED";
  await page.route("**/_next/static/**/*.js", (route) => route.abort());
  await page.goto(url);
  const email = page.getByLabel("Email");
  const send = page.getByRole("button", { name: "Send a new link" });
  await email.fill("early@test.local");
  await expect(send).toBeDisabled();
  await send.click({ force: true });
  await email.press("Enter");
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(url);
  await expect(email).toHaveValue("early@test.local");

  await page.unroute("**/_next/static/**/*.js");
  await page.reload();
  await expect(send).toBeEnabled();
});

test("a submit that skips our code sends nothing and keeps what was typed", async ({
  page,
}) => {
  for (const url of [
    "/sign-in",
    "/sign-up",
    "/verify-email?error=TOKEN_EXPIRED",
  ]) {
    await page.goto(url);
    await expect(page.locator("form [type=submit]")).toBeEnabled();
    for (const field of await page.locator("form input").all()) {
      await field.fill("typed");
    }
    // As some password managers do: submit() skips the button and our onSubmit.
    await page
      .locator("form")
      .evaluate((form: HTMLFormElement) => form.submit());
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(url);
    await expect(page.locator("form input").last()).toHaveValue("typed");
  }
});
