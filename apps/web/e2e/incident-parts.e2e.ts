// The working parts of the incident page (step U.6): the timeline's search and filters, events
// read from pasted text, the notes' toolbar, and fixes to try. The AI model and the comparison by
// meaning are answered here: the server has no way out to either (playwright.config.ts).
import { type Browser, expect, type Page, test } from "@playwright/test";
import { addEvent, loaded, modal, seeded, sessionFile } from "./seeded";

const part = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });
const events = (page: Page) =>
  // Not by role: an open modal hides the page behind it from screen readers.
  page.locator("section:has(#timeline-heading) > ol > li");
const search = (page: Page) =>
  page.getByRole("searchbox", { name: /Search the timeline/ });

async function openAs(
  browser: Browser,
  who: "hana" | "ivo" | "jo",
  {
    which = "worked" as "worked" | "fresh" | "doomed",
    query = "",
    width = 1280,
    prepare = async (_: Page) => {},
  } = {},
) {
  const context = await browser.newContext({
    storageState: sessionFile(who),
    viewport: { width, height: 844 },
  });
  const page = await context.newPage();
  await prepare(page);
  await page.goto(`/w/${seeded().shared}/incidents/${seeded()[which]}${query}`);
  await loaded(page);
  await expect(page.getByRole("button", { name: /^Here now: / })).toBeVisible();
  return page;
}

test("the timeline: newest first, found by text and name, and kept in the URL", async ({
  browser,
}) => {
  const page = await openAs(browser, "ivo");
  const timeline = part(page, "Timeline");
  await expect(timeline.getByRole("heading", { name: /^Today, / })).toHaveCount(
    1,
  );
  // The agent's log is the oldest and says who wrote it.
  await timeline.getByRole("button", { name: "Page 2" }).click();
  await expect(page).toHaveURL(/events-page=2/);
  const log = events(page).last();
  await expect(log).toContainText("Claude Code");
  await expect(log).toContainText("Agent");
  // One line of its 200, until someone asks for the rest.
  const height = async () => (await log.boundingBox())?.height ?? 0;
  expect(await height()).toBeLessThan(130);
  await log.getByRole("button", { name: "Show more" }).click();
  expect(await height()).toBeGreaterThan(1_000);
  await log.getByRole("button", { name: "Show less" }).click();
  expect(await height()).toBeLessThan(130);

  // The word is in the folded part: the log unfolds, and the word is marked.
  await search(page).fill("needle claude");
  await expect(events(page)).toHaveCount(1);
  await expect(timeline.locator("mark", { hasText: "needle" })).toBeVisible();
  await expect(page).toHaveURL(/q=needle\+claude/);
  await page.reload();
  await expect(search(page)).toHaveValue("needle claude");
  await expect(events(page)).toHaveCount(1);

  await search(page).fill("nothing like this");
  await expect(timeline).toContainText("No events match.");
  await timeline.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).not.toHaveURL(/\?/);

  const writers = timeline.getByRole("group", { name: "Written by" });
  await writers.getByRole("button", { name: "Agents" }).click();
  await expect(events(page)).toHaveCount(1);
  await expect(page).toHaveURL(/by=agent/);
  await timeline.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(search(page)).toBeFocused();

  await timeline.getByRole("button", { name: /^Order: newest/ }).click();
  await expect(events(page).first()).toContainText("Claude Code");
  await expect(page).toHaveURL(/order=asc/);
});

test("a filter never hides what this person just wrote or is editing", async ({
  browser,
}) => {
  const page = await openAs(browser, "ivo", { query: "?type=detection" });
  const timeline = part(page, "Timeline");
  await timeline.getByRole("button", { name: "Add event" }).click();
  const body = modal(page, "Add an event").getByLabel("What happened");
  await expect(body).toBeFocused();
  await body.fill("Failed over to the replica.");
  await body.press("ControlOrMeta+Enter");
  await expect(body).toBeHidden();
  const mine = events(page).filter({ hasText: "Failed over to the replica." });
  await expect(mine.getByRole("button", { name: /^Edit/ })).toBeVisible();

  await events(page)
    .filter({ hasText: "Alert 7 fired." })
    .getByRole("button", { name: /^Edit/ })
    .click();
  const form = events(page).filter({
    has: page.getByRole("button", { name: "Save" }),
  });
  await form.getByLabel("What happened").fill("Half typed");
  await search(page).fill("nothing like this");
  await expect(mine).toHaveCount(0);
  await expect(form.getByLabel("What happened")).toHaveValue("Half typed");
  await form.getByRole("button", { name: "Cancel" }).click();
});

test("an event that arrives does not move what someone is reading", async ({
  browser,
}) => {
  const ivo = await openAs(browser, "ivo");
  const reading = events(ivo).filter({ hasText: "Alert 15 fired." });
  await reading.scrollIntoViewIfNeeded();
  const top = async () => (await reading.boundingBox())?.y ?? 0;
  const before = await top();
  const hana = await openAs(browser, "hana");
  const text = "Traffic moved to the second provider.";
  await addEvent(hana, text);
  await expect(events(ivo).filter({ hasText: text })).toHaveCount(1);
  expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
});

const at = (minutesAgo: number) =>
  new Date(Date.now() - minutesAgo * 60_000).toISOString();
const proposals = [
  ["The deploy of v9 started.", at(50)],
  ["Error rate passed 5%.", null],
  ["Someone said good morning.", at(40)],
  ["v9 was rolled back.", at(30)],
].map(([body, occurredAt], i) => ({
  body,
  occurredAt,
  eventType: "action",
  source: `raw line ${i + 1}`,
  firstLine: i + 1,
  lastLine: i + 1,
}));

test("pasted logs: each proposal is decided on, corrected or brought back", async ({
  browser,
}) => {
  let answer = () => {};
  const asked = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const page = await openAs(browser, "hana", {
    which: "fresh",
    prepare: async (p) => {
      await p.route("**/extract", async (route) => {
        await asked;
        await route.fulfill({ json: { proposals } });
      });
    },
  });
  const timeline = part(page, "Timeline");
  await timeline.getByRole("button", { name: "From logs or chat" }).click();
  const box = page.getByLabel("Text to read events from");
  await expect(box).toBeFocused();
  await box.fill("some logs");
  await page.getByRole("button", { name: "Find events" }).click();

  // Closed while the model reads: the button says what goes on, then what waits.
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  await expect(
    timeline.getByRole("button", { name: "Reading…" }),
  ).toBeFocused();
  answer();
  await timeline.getByRole("button", { name: "4 to review" }).click();
  const review = page.getByRole("region", { name: "Proposed events" });
  await expect(review).toContainText("4 proposed events, 4 to decide");
  await expect(review).toContainText("raw line 1");

  // With the keyboard: accepting one leads to the next.
  await review.getByRole("button", { name: /^Accept The deploy/ }).focus();
  await page.keyboard.press("Enter");
  await expect(
    events(page).filter({ hasText: "The deploy of v9" }),
  ).toHaveCount(1);
  // This one has no time, so it is open as a form, and stays until it has one.
  const untimed = review
    .getByRole("listitem")
    .filter({ hasText: "raw line 2" });
  await expect(untimed.getByLabel("What happened")).toBeFocused();
  await untimed.getByRole("button", { name: /^Accept/ }).click();
  await expect(untimed).toContainText("Enter when it happened");
  await untimed.getByLabel("What happened").fill("Error rate passed 6%.");
  await untimed.getByRole("button", { name: /^Reject/ }).click();

  // Undo brings back the corrected text.
  await review
    .getByRole("button", { name: "Undo Error rate passed 6%." })
    .click();
  await expect(untimed.getByLabel("What happened")).toHaveValue(
    "Error rate passed 6%.",
  );
  await untimed.getByLabel("When it happened").fill("2026-12-20T10:00");
  await untimed.getByRole("button", { name: /^Accept/ }).click();
  await expect(events(page).filter({ hasText: "passed 6%" })).toHaveCount(1);

  await review.getByRole("button", { name: /^Reject Someone/ }).click();
  await expect(
    review.getByRole("button", { name: /^Accept v9 was/ }),
  ).toBeFocused();
  await review.getByRole("button", { name: "Discard the rest" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Discard" })
    .click();
  await expect(review).toHaveCount(0);
  await expect(events(page).filter({ hasText: "good morning" })).toHaveCount(0);
});

test("the notes: the toolbar formats for everyone, and refuses an unsafe link", async ({
  browser,
}) => {
  const hana = await openAs(browser, "hana", { query: "?tab=notes" });
  const ivo = await openAs(browser, "ivo", { query: "?tab=notes" });
  const jo = await openAs(browser, "jo", { query: "?tab=notes" });
  const notes = (page: Page) =>
    page.getByRole("textbox", { name: "Shared notes" });
  const tools = hana.getByRole("toolbar", { name: "Formatting" });
  // Ready before anything is typed.
  await expect(tools.getByRole("button", { name: "Bold" })).toBeEnabled();
  await expect(tools.getByRole("button", { name: "Undo" })).toBeDisabled();
  await notes(hana).click();
  await hana.keyboard.type("Pool graph");
  await hana.keyboard.press("ControlOrMeta+A");
  await tools.getByRole("button", { name: "Bold" }).click();
  await expect(tools.getByRole("button", { name: "Bold" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(notes(ivo).locator("strong")).toHaveText("Pool graph");

  await tools.getByRole("button", { name: "Link" }).click();
  const address = hana.getByRole("textbox", { name: "Address" });
  await address.fill("javascript:alert(1)");
  await address.press("Enter");
  await expect(hana.getByText("Enter a web address")).toBeVisible();
  await address.fill("example.com/pool");
  await address.press("Enter");
  await expect(notes(ivo).getByRole("link")).toHaveAttribute(
    "href",
    "https://example.com/pool",
  );
  await expect(notes(hana)).toBeFocused();

  // Along the toolbar with the arrows; it is one stop for Tab.
  await tools.getByRole("button", { name: "Bold" }).focus();
  await hana.keyboard.press("ArrowRight");
  await expect(tools.getByRole("button", { name: "Italic" })).toBeFocused();

  // A viewer reads the same, without buttons.
  await expect(notes(jo)).toContainText("Pool graph");
  await expect(jo.getByRole("toolbar")).toHaveCount(0);
});

test("a fix to try: marked as used, it moves, and the keyboard goes on", async ({
  browser,
}) => {
  const solution = {
    id: seeded().poolFix,
    title: "Raise the pool size",
    rootCause: "Too few connections.",
    fix: "Set it back to 50.",
    usageCount: 1,
    incidentTitle: "Pool ran out in May",
  };
  let used = false;
  const page = await openAs(browser, "hana", {
    query: "?tab=fixes&fixes=similar",
    prepare: async (p) => {
      await p.route("**/suggestions", (route) =>
        route.fulfill({
          json: {
            suggestions: {
              status: "ready",
              used: used
                ? [{ ...solution, usedByName: "Hana", usedByType: "human" }]
                : [],
              fixes: used
                ? []
                : [{ ...solution, similarity: 0.82, via: "incident" }],
              incidents: [
                {
                  id: seeded().fresh,
                  title: "Pool ran out in May",
                  severity: "SEV1",
                  status: "investigating",
                  startedAt: at(180),
                  similarity: 0.82,
                  solutionCount: 1,
                },
              ],
            },
          },
        }),
      );
      await p.route("**/incidents/**", async (route) => {
        const saves = route.request().postData()?.includes(solution.id);
        if (!saves) return route.fallback();
        const response = await route.fetch();
        used = true;
        await route.fulfill({ response });
      });
    },
  });
  const card = part(page, "Fixes to try");
  await expect(card).toContainText("82% similar");
  const incidents = part(page, "Similar incidents");
  await expect(incidents).toContainText("Investigating");
  await card.getByRole("button", { name: /^Used this fix/ }).click();
  await expect(card.getByRole("heading", { name: "Used here" })).toBeVisible();
  await expect(card).toContainText("Used by Hana");
  await expect(card.getByRole("button", { name: /^Undo/ })).toBeVisible();
  await expect(page.getByText("Marked as used.")).toBeVisible();
  await expect(
    card.getByRole("heading", { name: "Fixes to try" }),
  ).toBeFocused();
});

test("the fixes: the solution first, what solved others apart from it", async ({
  browser,
}) => {
  const page = await openAs(browser, "hana", { query: "?tab=fixes" });
  const add = page.getByRole("link", { name: "Add solution" });
  await expect(add).toBeVisible();
  await expect(part(page, "Similar incidents")).toBeHidden();
  await page.getByRole("tab", { name: /^Similar incidents and fixes/ }).click();
  await expect(part(page, "Fixes to try")).toBeVisible();
  await expect(add).toBeHidden();
  await expect(page).toHaveURL(/fixes=similar/);
  await page.reload();
  await expect(part(page, "Fixes to try")).toBeVisible();
});

test("the notes' toolbar stays in view in long notes", async ({ browser }) => {
  const page = await openAs(browser, "hana", {
    which: "fresh",
    query: "?tab=notes",
  });
  const notes = page.getByRole("textbox", { name: "Shared notes" });
  const tools = page.getByRole("toolbar", { name: "Formatting" });
  await expect(tools.getByRole("button", { name: "Bold" })).toBeEnabled();
  await notes.click();
  for (let line = 0; line < 60; line++) await page.keyboard.press("Enter");
  await page.keyboard.type("The end");
  await expect(notes.getByText("The end")).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
  await expect(tools).toBeInViewport({ ratio: 1 });
  // Right under the bar with the status and the tabs, neither behind it nor apart from it.
  const bar = await page.locator("[data-bar]").boundingBox();
  const top = (await tools.boundingBox())?.y ?? 0;
  expect(Math.abs(top - ((bar?.y ?? 0) + (bar?.height ?? 0)))).toBeLessThan(2);
});

test("action items: found, sorted and paged, and a new one is shown", async ({
  browser,
}) => {
  const page = await openAs(browser, "hana", {
    which: "fresh",
    query: "?tab=actions",
  });
  const items = part(page, "Action items");
  const rows = items.locator("tbody tr");
  const open = items.getByRole("button", { name: "Add action item" });
  const form = modal(page, "Add an action item");
  for (let n = 1; n <= 12; n++) {
    await open.click();
    await form.getByLabel("Title").fill(`Task ${n}`);
    if (n === 12) await form.getByLabel("Due date").fill("2026-01-01");
    await form.getByRole("button", { name: "Add action item" }).click();
    await expect(form).toBeHidden();
    // Also when the order puts it on the second page.
    await expect(rows.filter({ hasText: `Task ${n}` }).last()).toBeVisible();
  }
  // The only one with a day comes first.
  await expect(rows.first()).toContainText("Task 12");
  await expect(rows.first()).toContainText("overdue");
  await expect(rows).toHaveCount(10);
  await items.getByRole("button", { name: "Next page" }).click();
  await expect(rows).toHaveCount(2);

  await items.getByRole("button", { name: "Action item", exact: true }).click();
  await expect(rows.first()).toContainText("Task 1");
  await items.getByRole("button", { name: "Action item", exact: true }).click();
  await expect(rows.first()).toContainText("Task 12");
  await expect(page).toHaveURL(/items-sort=title.desc/);

  // Done under the filter "Open": it stays until the view changes.
  await items.getByRole("button", { name: "Open", exact: true }).click();
  await items.getByRole("checkbox", { name: "Done: Task 11" }).check();
  await expect(rows.filter({ hasText: "Task 11" })).toHaveCount(1);
  await items.getByRole("searchbox").fill("task 1");
  await expect(rows.filter({ hasText: "Task 11" })).toHaveCount(0);
  await items.getByRole("searchbox").fill("nothing like this");
  await expect(items).toContainText("No action items match.");
  await items.getByRole("button", { name: "Clear filters" }).click();
  await expect(rows).toHaveCount(10);
});

test("an incident is deleted by an admin only, after a question, and others are told", async ({
  browser,
}) => {
  const admin = await openAs(browser, "hana", { which: "doomed" });
  const other = await openAs(browser, "ivo", { which: "doomed" });
  const remove = (page: Page) =>
    page.getByRole("button", { name: "Delete this incident" });
  await expect(remove(other)).toHaveCount(0);
  await remove(admin).click();
  const question = admin.getByRole("alertdialog");
  await expect(question).toContainText("Solutions recorded on it are kept");
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(other.getByText("This incident was deleted.")).toHaveCount(0);
  await remove(admin).click();
  await question.getByRole("button", { name: "Delete incident" }).click();
  await expect(admin).toHaveURL(/\/incidents$/);
  await expect(admin.getByRole("link", { name: "Opened twice" })).toHaveCount(
    0,
  );

  const notice = other.getByText("This incident was deleted.");
  await expect(notice).toBeVisible();
  await notice.getByRole("link", { name: "All incidents" }).click();
  await expect(other).toHaveURL(/\/incidents$/);
});
