// The frame around every workspace page (step U.3): sidebar, drawer, and what is shown when a
// page is missing or breaks.
import { expect, type Page, test } from "@playwright/test";
import { loaded, modal, seeded, sessionFile } from "./seeded";

const PHONE = { width: 390, height: 844 };
const UNKNOWN_ID = "01890000-0000-7000-8000-000000000000";
const sidebar = (page: Page) =>
  page.getByRole("navigation", { name: "Workspace" });

test.describe("a member", () => {
  test.use({ storageState: sessionFile("ana") });

  test("the sidebar marks the section you are in", async ({ page }) => {
    await page.goto(seeded().incident);
    const link = (name: string) => sidebar(page).getByRole("link", { name });
    await expect(link("Incidents")).toHaveAttribute("aria-current", "true");
    await expect(link("Overview")).not.toHaveAttribute("aria-current");
    await link("Members").click();
    await expect(link("Members")).toHaveAttribute("aria-current", "page");
    await expect(link("Incidents")).not.toHaveAttribute("aria-current");
    // One workspace: its name, and nothing to open.
    await expect(page.getByRole("button", { name: /Switch/ })).toHaveCount(0);
  });

  test("collapsed to icons: names, search and focus still work, and a reload keeps it", async ({
    page,
  }) => {
    await page.goto(seeded().members);
    await loaded(page);
    const aside = page.locator("aside");
    const isWide = (px: number) => expect(aside).toHaveCSS("width", `${px}px`);
    await isWide(232);
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await isWide(61);
    const expand = page.getByRole("button", { name: "Expand sidebar" });
    await expect(expand).toBeFocused();
    // Icons only, but each has its name: for screen readers, and in a tooltip.
    const solutions = sidebar(page).getByRole("link", { name: "Solutions" });
    await solutions.hover();
    await expect(page.getByText("Solutions", { exact: true })).toHaveCount(2);
    await solutions.click();
    await expect(page).toHaveURL(/\/solutions$/);
    await isWide(61);

    // Before any of our JavaScript has run: no flash of the wide one.
    await page.route("**/_next/static/**/*.js", (route) => route.abort());
    await page.reload();
    await expect(aside).toBeVisible();
    await isWide(61);
    await page.unroute("**/_next/static/**/*.js");
    await page.reload();

    // The drawer is the whole menu all the same.
    await page.setViewportSize(PHONE);
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    const drawer = page.getByRole("dialog", { name: "Menu" });
    await expect(drawer.getByRole("searchbox")).toBeVisible();
    expect(
      (await drawer.getByText("Members", { exact: true }).boundingBox())?.width,
    ).toBeGreaterThan(40);
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1280, height: 720 });

    await aside.getByRole("button", { name: "Search incidents" }).click();
    await isWide(232);
    await expect(
      aside.getByRole("searchbox", { name: "Search incidents" }),
    ).toBeFocused();
    await page.reload();
    await isWide(232);
  });

  test("with storage blocked, the sidebar still collapses", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Storage.prototype.getItem = Storage.prototype.setItem = () => {
        throw new Error("blocked");
      };
    });
    await page.goto(seeded().members);
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(
      page.getByRole("button", { name: "Expand sidebar" }),
    ).toBeVisible();
  });

  test("the sidebar stays while the page scrolls, and does not scroll the page", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 320 });
    await page.goto(seeded().incident);
    await loaded(page);
    const aside = page.locator("aside");
    const scrolled = () => page.evaluate(() => window.scrollY);
    await page.mouse.move(700, 160);
    // Not to the page's end, where half a pixel of its height would show.
    await page.mouse.wheel(0, 120);
    await expect.poll(scrolled).toBe(120);
    expect(await aside.boundingBox()).toMatchObject({ y: 0, height: 320 });

    // Lower than its content, it scrolls by itself, and stops there.
    const before = await scrolled();
    await page.mouse.move(100, 160);
    await page.mouse.wheel(0, 2000);
    await expect(
      page.getByRole("button", { name: "Account" }),
    ).toBeInViewport();
    await page.mouse.wheel(0, 2000);
    await page.waitForTimeout(300);
    expect(await scrolled()).toBe(before);
  });

  test("the first Tab offers to skip the menu", async ({ page }) => {
    await page.goto(seeded().members);
    await loaded(page);
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(page.locator("#content :focus")).toHaveCount(1);
  });

  test("on a phone the menu is a drawer that closes when you choose", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await page.goto(seeded().members);
    const menu = page.getByRole("button", { name: "Menu", exact: true });
    const drawer = page.getByRole("dialog", { name: "Menu" });
    await expect(sidebar(page)).toBeHidden();

    await menu.click();
    await expect(drawer).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(menu).toBeFocused();

    await menu.click();
    await drawer.getByRole("link", { name: "Incidents" }).click();
    await expect(page).toHaveURL(/\/incidents$/);
    await expect(drawer).toBeHidden();

    // The page you are on: nothing to load, but it still closes.
    await menu.click();
    await drawer.getByRole("link", { name: "Incidents" }).click();
    await expect(drawer).toBeHidden();
  });

  test("a drawer left open does not lock the page when the window grows", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await page.goto(seeded().members);
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
    await page.setViewportSize({ width: 1024, height: 768 });
    await expect(page.getByRole("dialog", { name: "Menu" })).toBeHidden();
    await sidebar(page).getByRole("link", { name: "Solutions" }).click();
    await expect(page).toHaveURL(/\/solutions$/);
  });

  test("a long name and email are cut short, in the sidebar and the drawer", async ({
    page,
  }) => {
    await page.goto(seeded().members);
    const account = page.getByRole("button", { name: "Account" });
    const stretch = () =>
      account.locator(".truncate").evaluateAll((spans) => {
        for (const span of spans) span.textContent = "long".repeat(40);
      });
    await stretch();
    expect((await account.boundingBox())?.width).toBeLessThanOrEqual(232);
    await page.setViewportSize(PHONE);
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await stretch();
    expect((await account.boundingBox())?.width).toBeLessThanOrEqual(288);
    const logo = page.getByRole("dialog").getByRole("img", { name: "Incidex" });
    expect((await logo.boundingBox())?.height).toBeCloseTo(20, 0);
  });

  test("a missing incident keeps the sidebar; a missing workspace says no more than that", async ({
    page,
  }) => {
    const { slug, deesWorkspaces } = seeded();
    await page.goto(`/w/${slug}/incidents/${UNKNOWN_ID}`);
    await expect(
      page.getByRole("heading", { name: "Not found" }),
    ).toBeVisible();
    await expect(sidebar(page)).toBeVisible();

    // One that exists and one that does not: the same page.
    for (const other of [deesWorkspaces[0]?.slug, "no-such-workspace"]) {
      await page.goto(`/w/${other}`);
      await expect(
        page.getByRole("heading", { name: "Page not found" }),
      ).toBeVisible();
      await expect(sidebar(page)).toHaveCount(0);
    }
    await page.getByRole("link", { name: "Go to your workspace" }).click();
    await expect(page).toHaveURL(`/w/${slug}`);
  });

  test("a crash keeps the sidebar, waits while offline, and can be retried", async ({
    context,
    page,
  }) => {
    // The server fails on an action, and the connection goes with it.
    await page.goto(`/w/${seeded().slug}/agents`);
    await loaded(page);
    await page.getByRole("button", { name: "Add agent" }).first().click();
    const form = modal(page, "Add an agent");
    await form.getByLabel("Name").fill("Codex");
    await page.route("**/agents", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      await context.setOffline(true);
      await route.fulfill({ status: 500, body: "Down" });
    });
    await form.getByRole("button", { name: "Add agent" }).click();
    await expect(
      page.getByRole("heading", { name: "You are offline" }),
    ).toBeVisible();
    const retry = page.getByRole("button", { name: "Try again" });
    await expect(retry).toBeDisabled();
    await expect(sidebar(page)).toBeVisible();

    await context.setOffline(false);
    await expect(
      page.getByRole("heading", { name: "This page could not be shown" }),
    ).toBeVisible();
    await retry.click();
    await expect(
      page.getByRole("heading", { name: "Agents", exact: true }),
    ).toBeVisible();
  });

  test("a sign-out that failed says so and stays", async ({ page }) => {
    await page.route("**/api/auth/sign-out", (route) => route.abort());
    await page.goto(seeded().members);
    await page.getByRole("button", { name: "Account" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page.getByText("You are still signed in")).toBeVisible();
    await expect(page).toHaveURL(seeded().members);
    await expect(
      page.getByRole("menuitem", { name: "Sign out" }),
    ).toBeEnabled();
  });
});

test.describe("in two workspaces", () => {
  test.use({ storageState: sessionFile("dee") });

  test("the switcher goes to the other one, with that role's links", async ({
    page,
  }) => {
    const [own, other] = seeded().deesWorkspaces;
    if (!own || !other) throw new Error("Dee needs two workspaces.");
    await page.goto(`/w/${own.slug}`);
    await expect(
      sidebar(page).getByRole("link", { name: "Agents" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: `Workspace: ${own.name}. Switch` })
      .click();
    await page.getByRole("menuitem", { name: other.name }).click();
    await expect(page).toHaveURL(`/w/${other.slug}`);
    await expect(
      page.getByRole("button", { name: `Workspace: ${other.name}. Switch` }),
    ).toBeVisible();
    // A viewer there.
    await expect(
      sidebar(page).getByRole("link", { name: "Agents" }),
    ).toHaveCount(0);
  });
});

test.describe("in no workspace", () => {
  test.use({ storageState: sessionFile("cleo") });

  test("home shows the invite, and an offline submit keeps what was typed", async ({
    context,
    page,
  }) => {
    await page.goto("/home");
    await expect(
      page.getByRole("button", { name: "Accept and join" }),
    ).toBeVisible();
    await page.getByLabel("Workspace name").fill("Night shift");
    await context.setOffline(true);
    await page.getByRole("button", { name: "Create workspace" }).click();
    await expect(page.getByText("This needs a connection")).toBeVisible();
    await expect(page.getByLabel("Workspace name")).toHaveValue("Night shift");
  });
});

test("a broken invite link says what to do", async ({ page }) => {
  await page.goto("/invite/cut-short");
  await expect(
    page.getByRole("heading", { name: "This invite link doesn't work" }),
  ).toBeVisible();
});
