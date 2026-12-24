import { expect, test } from "@playwright/test";
import { seeded, sessionFile } from "./seeded";

test("logged out: the logo leads back to the landing page, and the icons load", async ({
  page,
  request,
}) => {
  await page.goto("/sign-in");
  // proxy.ts sends visitors without a session to /sign-in; the icons must not be caught by it.
  const icons = await page
    .locator('link[rel="icon"], link[rel="apple-touch-icon"]')
    .evaluateAll((links) =>
      links.map((link) => (link as HTMLLinkElement).href),
    );
  expect(icons).toHaveLength(3);
  for (const icon of icons) {
    const response = await request.get(icon);
    expect(response.headers()["content-type"], icon).toMatch(/^image\//);
  }

  await page.getByRole("link", { name: "Incidex" }).click();
  await expect(page).toHaveURL("/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Incidex" }),
  ).toBeVisible();
});

test.describe("logged in", () => {
  test.use({ storageState: sessionFile("ana") });

  test("on a phone the logo keeps its size beside a long email", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(seeded().members);
    const theme = page.getByRole("button", { name: "Theme" });
    await expect(theme).toBeVisible();
    // The email is the part that gives way.
    await page.locator("header span.truncate").evaluate((span) => {
      span.textContent = `${"long".repeat(20)}@acme.test`;
    });
    const logo = page.getByRole("link", { name: "Incidex" });
    const box = await logo.getByRole("img").boundingBox();
    expect(box?.height).toBeCloseTo(20, 0);
    expect(box?.width).toBeCloseTo((20 * 134) / 26, 0);
    await expect(theme).toBeInViewport({ ratio: 1 });
    await logo.click();
    // /home sends members on to their workspace.
    await expect(page).toHaveURL(`/w/${seeded().slug}`);
  });
});
