// The overview page, the incident list and opening an incident (step U.4).
import { expect, type Page, test } from "@playwright/test";
import { loaded, seeded, sessionFile } from "./seeded";

const overview = () => `/w/${seeded().busy}`;
const part = (page: Page, name: string) => page.getByRole("region", { name });
const LEAD = "Checkout API returns 502";
const card = (page: Page, title: string) =>
  page
    .getByRole("row")
    .filter({ has: page.getByRole("link", { name: title }) });
const waiting = (page: Page) =>
  page.getByRole("region", { name: "Waiting for you" });
const noSidewaysScroll = async (page: Page) =>
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBe(0);

test.describe("a busy workspace", () => {
  test.use({ storageState: sessionFile("fay") });

  test("the worst incident leads, with its story, and the others are a click away", async ({
    page,
  }) => {
    await page.goto(overview());
    const lead = part(page, LEAD);
    await expect(lead).toContainText("Claude Code is working");
    await expect(lead).toContainText("Root cause, high confidence");
    await expect(lead).toContainText("Rolled the pool size back.");
    await expect(lead).toContainText("Gus is the commander");
    await expect(lead.locator("[aria-current=step]")).toHaveText("Identified");
    await expect(part(page, "Activity on other incidents")).not.toContainText(
      LEAD,
    );
    await page.getByRole("link", { name: "open incidents" }).click();
    await expect(page).toHaveURL(
      /status=investigating&status=identified&status=mitigated$/,
    );
    await expect(card(page, "Avatars load slowly in Asia")).toBeVisible();
    await expect(card(page, "Login emails delayed")).toHaveCount(0);
    await page.goBack();
    await lead.getByRole("link", { name: "Open incident" }).click();
    await expect(page.getByRole("heading", { name: LEAD })).toBeVisible();
  });

  test("taking command: one wins, the other is told who, with the keyboard", async ({
    browser,
    page,
  }) => {
    const title = "Webhooks arrive twice";
    const context = await browser.newContext({
      storageState: sessionFile("gus"),
    });
    const gus = await context.newPage();
    await page.goto(overview());
    await gus.goto(overview());
    const take = (who: Page) =>
      who.getByRole("button", { name: `Take command: ${title}` });
    await expect(take(gus)).toBeVisible();

    await take(page).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("You are the commander.")).toBeVisible();
    await expect(take(page)).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Waiting for you" }),
    ).toBeFocused();

    // Gus still sees the button: the page is not live.
    await take(gus).click();
    await expect(gus.getByText("Fay is already the commander.")).toBeVisible();
    await expect(take(gus)).toHaveCount(0);
    await context.close();
  });

  test("what waits: the urgent first, tasks marked done and undone", async ({
    page,
  }) => {
    await page.goto(overview());
    const rows = waiting(page).getByRole("listitem");
    await expect(rows.nth(0)).toContainText("Disk full on db-replica-2");
    await expect(rows.nth(1)).toContainText("Add an alert on email queue");
    await expect(rows.nth(1)).toContainText("overdue");
    await expect(rows.nth(2)).toContainText(
      "2 postmortem suggestions from Claude Code",
    );
    await expect(rows.nth(6)).toBeHidden();
    await waiting(page)
      .getByText(/Show \d+ more/)
      .click();
    await expect(rows.nth(6)).toBeVisible();
    await expect(waiting(page)).toContainText("Due Dec 28, 2099");

    const task = rows.filter({ hasText: "Load test the connection pool" });
    await task.getByRole("button", { name: "Mark done" }).click();
    await expect(task).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(task).toHaveCount(1);
    await waiting(page).getByRole("link", { name: "Review" }).click();
    await expect(page).toHaveURL(/\/postmortem$/);
  });

  test("a pasted log is one line of activity, and agents are named as such", async ({
    page,
  }) => {
    await page.goto(overview());
    const activity = page.getByRole("region", {
      name: "Activity on other incidents",
    });
    await expect(
      activity.getByRole("listitem").filter({ hasText: "Log line" }),
    ).toHaveCount(1);
    await expect(activity).toContainText("and 11 more before it");
    await expect(
      activity.getByRole("listitem").filter({ hasText: "WAL archive" }),
    ).toContainText("Claude Code (agent) noted something on");
  });

  test("left open, the page catches up, and waits while the server is away", async ({
    page,
  }) => {
    await page.clock.install();
    await page.goto(overview());
    await loaded(page);
    const sidebarCount = page.getByRole("link", { name: /Incidents \d+ open/ });
    const before = Number.parseInt(
      (await sidebarCount.textContent())?.match(/\d+/)?.[0] ?? "",
      10,
    );
    const other = await page.context().newPage();
    await other.goto(`${overview()}/incidents/new`);
    await other.getByLabel("What is wrong?").fill("Opened elsewhere");
    await other.getByRole("radio", { name: /SEV2/ }).check();
    await other.getByRole("button", { name: "Open incident" }).click();
    await expect(
      other.getByRole("heading", { name: "Opened elsewhere" }),
    ).toBeVisible();
    // The number follows the new page, though the sidebar was not rendered again.
    await expect(
      other.getByRole("link", { name: `Incidents ${before + 1} open` }),
    ).toBeVisible();
    await other.close();

    await page.route("**/api/health", (route) => route.abort());
    await page.clock.fastForward(61_000);
    await expect(sidebarCount).toHaveAccessibleName(
      `Incidents ${before + 1} open`,
    );
    const row = waiting(page).getByRole("link", { name: "Opened elsewhere" });
    await expect(row).toHaveCount(0);
    await page.unroute("**/api/health");
    await page.clock.fastForward(61_000);
    await expect(row).toBeVisible();
  });

  test("on a phone: the lead, what waits for you, then the rest", async ({
    page,
  }) => {
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(overview());
      const top = async (name: string) =>
        (await part(page, name).boundingBox())?.y ?? 0;
      await expect(waiting(page)).toBeVisible();
      const order = [
        await top(LEAD),
        await top("Waiting for you"),
        await top("Activity on other incidents"),
        await top("Recently resolved"),
      ];
      expect(order).toEqual([...order].sort((a, b) => a - b));
      await noSidewaysScroll(page);
      await page.goto(`${overview()}/incidents`);
      await expect(card(page, "Disk full on db-replica-2")).toBeVisible();
      await noSidewaysScroll(page);
    }
  });

  test("several filters at once, pressed quickly, survive Back and a reload", async ({
    page,
  }) => {
    await page.goto(`${overview()}/incidents`);
    await loaded(page);
    const status = page.getByRole("group", { name: "Status" });
    const chip = (name: string) => page.getByRole("button", { name });
    // In one go, before the first answer can arrive.
    await status.evaluate(async (group) => {
      const frame = () => new Promise(requestAnimationFrame);
      const [first, second] = group.querySelectorAll("button");
      first?.click();
      await frame();
      second?.click();
    });
    await chip("SEV1").click();
    await expect(page).toHaveURL(
      /\?status=investigating&status=identified&severity=SEV1$/,
    );
    await expect(chip("SEV1")).toBeFocused();
    await expect(card(page, "Checkout API returns 502")).toBeVisible();
    await expect(card(page, "Disk full on db-replica-2")).toHaveCount(0);
    await page.reload();
    await expect(chip("Identified")).toHaveAttribute("aria-pressed", "true");

    await card(page, "Checkout API returns 502").getByRole("link").click();
    await expect(
      page.getByRole("heading", { name: "Checkout API returns 502" }),
    ).toBeVisible();
    await page.goBack();
    await expect(chip("SEV1")).toHaveAttribute("aria-pressed", "true");
    await chip("Clear").click();
    await expect(page).toHaveURL(/\/incidents$/);
    await expect(card(page, "Disk full on db-replica-2")).toBeVisible();
  });

  test("the list is a table, and a click anywhere in a row opens that incident", async ({
    page,
  }) => {
    await page.goto(`${overview()}/incidents`);
    const table = page.getByRole("table", { name: "Incidents" });
    await expect(table.getByRole("columnheader")).toHaveText([
      "Incident",
      "Severity",
      "Status",
      "Commander",
      "Started",
      "Duration",
    ]);
    const cells = card(page, LEAD).getByRole("cell");
    await expect(cells).toHaveCount(6);
    await expect(cells.nth(1)).toHaveText("SEV1");
    await expect(cells.nth(2)).toHaveText("Identified");
    await expect(cells.nth(3)).toContainText("Gus");
    await expect(cells.nth(5)).toHaveText("Still open");
    await expect(
      card(page, "Login emails delayed").getByRole("cell").nth(3),
    ).toContainText("Nobody");

    // Narrow, the same facts are under the title, once.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(cells).toHaveCount(2);
    await expect(cells.first()).toContainText("SEV1");
    await expect(cells.first()).toContainText("Gus");
    await page.setViewportSize({ width: 1280, height: 720 });

    // The link of one row must not lie over the others.
    const box = await cells.nth(5).boundingBox();
    await page.mouse.click((box?.x ?? 0) + 5, (box?.y ?? 0) + 5);
    await expect(page.getByRole("heading", { name: LEAD })).toBeVisible();
  });

  test("search from the sidebar, no match, and a wrong address", async ({
    page,
  }) => {
    await page.goto(overview());
    const quick = page.getByRole("searchbox", { name: "Search incidents" });
    await quick.fill("replica");
    await quick.press("Enter");
    await expect(page).toHaveURL(/\/incidents\?q=replica$/);
    await expect(card(page, "Disk full on db-replica-2")).toBeVisible();
    const field = page.getByLabel("Search title and description");
    await expect(field).toHaveValue("replica");
    await expect(quick).toHaveValue("");
    await field.fill("nothingmatchesthis");
    await field.press("Enter");
    await expect(
      page.getByText("No incidents match these filters."),
    ).toBeVisible();
    await page.goto(`${overview()}/incidents?status=broken`);
    await expect(page.getByText(/status must be one of/)).toBeVisible();
    await page.getByRole("link", { name: "Start over" }).click();
    await expect(card(page, "Disk full on db-replica-2")).toBeVisible();
  });

  test("a new incident: a missing title, offline, and a lost answer keep what was typed", async ({
    context,
    page,
  }) => {
    await page.goto(`${overview()}/incidents/new`);
    const title = page.getByLabel("What is wrong?");
    const submit = page.getByRole("button", { name: "Open incident" });
    await page.getByRole("radio", { name: /SEV2/ }).check();
    await submit.click();
    await expect(page.getByText("Enter a title")).toBeVisible();
    await expect(title).toBeFocused();
    await expect(page.getByRole("radio", { name: /SEV2/ })).toBeChecked();

    await title.fill("Queue stuck");
    await context.setOffline(true);
    await submit.click();
    await expect(page.getByText("Nothing was changed")).toBeVisible();
    await expect(title).toHaveValue("Queue stuck");
    await context.setOffline(false);

    await page.route("**/incidents/new", (route) =>
      route.request().method() === "POST" ? route.abort() : route.continue(),
    );
    await submit.click();
    await expect(page.getByText("may already be saved")).toBeVisible();
    await expect(title).toHaveValue("Queue stuck");
    await expect(page.getByRole("radio", { name: /SEV2/ })).toBeChecked();
  });
});

test.describe("nothing open", () => {
  test.use({ storageState: sessionFile("dee") });

  test("a viewer in an empty workspace sees what it is for, and no button that would be refused", async ({
    page,
  }) => {
    const [own, other] = seeded().deesWorkspaces;
    await page.goto(`/w/${other?.slug}`);
    await expect(
      page.getByRole("heading", { name: "No incidents yet" }),
    ).toBeVisible();
    const main = page.getByRole("main");
    await expect(main.getByRole("link", { name: "New incident" })).toHaveCount(
      0,
    );
    await expect(waiting(page)).toHaveCount(0);
    // The same person is an admin in the other one, where everything is solved.
    await page.goto(`/w/${own?.slug}`);
    await expect(
      page.getByRole("heading", { name: "All clear" }),
    ).toBeVisible();
    await expect(part(page, "All clear")).toContainText("Printer on fire");
    await expect(part(page, "Recently resolved")).toContainText(
      "Printer on fire",
    );
    await expect(main.getByRole("link", { name: "New incident" })).toHaveCount(
      1,
    );
  });
});
