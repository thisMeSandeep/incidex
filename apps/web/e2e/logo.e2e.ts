import { expect, test } from "@playwright/test";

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
    page.getByRole("heading", { level: 1, name: "Your team and its agents" }),
  ).toBeVisible();
});
