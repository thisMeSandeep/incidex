// The incident page (step U.5): live fields and lists, edit forms that nobody else's save wipes,
// the bar that stays in view, and the phone's tabs.
import { type Browser, expect, type Page, test } from "@playwright/test";
import { loaded, pick, seeded, sessionFile } from "./seeded";

type Who = "hana" | "ivo" | "jo" | "fay";
const url = (which: "worked" | "fresh") =>
  `/w/${seeded().shared}/incidents/${seeded()[which]}`;
const choice = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}: `) });
const part = (page: Page, name: string) => page.getByRole("region", { name });
const row = (page: Page, card: string, text: string) =>
  part(page, card).getByRole("listitem").filter({ hasText: text });
const hereNow = (page: Page) =>
  page.getByRole("button", { name: /^Here now: / });

async function openAs(
  browser: Browser,
  who: Who,
  which: "worked" | "fresh",
  { live = true, ...options }: { live?: boolean; viewport?: Size } = {},
) {
  const context = await browser.newContext({
    storageState: sessionFile(who),
    ...options,
  });
  const page = await context.newPage();
  // Not connected: the page keeps showing what it was rendered with.
  if (!live) await page.routeWebSocket(/:3104/, () => {});
  await page.goto(url(which));
  await loaded(page);
  if (live) await expect(hereNow(page)).toBeVisible();
  return page;
}
type Size = { width: number; height: number };

async function choose(page: Page, name: string, option: string | RegExp) {
  await choice(page, name).click();
  await page.getByRole("menuitemradio", { name: option }).click();
}

test("status, severity and commander change for everyone, and stay in view", async ({
  browser,
}) => {
  const hana = await openAs(browser, "hana", "worked");
  const ivo = await openAs(browser, "ivo", "worked");
  await expect(hereNow(ivo)).toHaveAccessibleName(/Ivo \(you\)/);
  await expect(hereNow(ivo)).toHaveAccessibleName(/Hana/);
  await row(ivo, "Timeline", "Alert 25 fired.").scrollIntoViewIfNeeded();
  await expect(choice(ivo, "Status")).toBeInViewport();

  await choose(hana, "Status", "Identified");
  await choose(hana, "Severity", /^SEV1/);
  await choose(hana, "Commander", "Hana (you)");
  for (const page of [hana, ivo]) {
    await expect(choice(page, "Status")).toHaveAccessibleName(
      "Status: Identified",
    );
    await expect(choice(page, "Severity")).toHaveAccessibleName(
      "Severity: SEV1",
    );
    await expect(choice(page, "Commander")).toHaveAccessibleName(
      "Commander: Hana",
    );
    await expect(choice(page, "Commander")).toBeInViewport();
  }
  await expect(
    row(ivo, "Timeline", "Status changed from investigating to identified."),
  ).toHaveCount(1);
});

test("with the keyboard, passing an option saves nothing", async ({
  browser,
}) => {
  const page = await openAs(browser, "hana", "fresh");
  const posts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.headers()["next-action"]) {
      posts.push(request.postData() ?? "");
    }
  });
  await choice(page, "Severity").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitemradio").first()).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(choice(page, "Severity")).toBeFocused();
  await expect(choice(page, "Severity")).toHaveAccessibleName("Severity: SEV2");
  expect(posts.filter((body) => body.includes("severity"))).toEqual([]);
});

test("a page that missed the news: the first commander stays, a refused status says why", async ({
  browser,
}) => {
  const hana = await openAs(browser, "hana", "fresh");
  const ivo = await openAs(browser, "ivo", "fresh", { live: false });
  await expect(ivo.getByText("Not live")).toBeVisible();
  await choose(hana, "Commander", "Hana (you)");
  await expect(choice(hana, "Commander")).toHaveAccessibleName(
    "Commander: Hana",
  );
  await choose(ivo, "Commander", "Ivo (you)");
  await expect(ivo.getByText("Hana is already the commander.")).toBeVisible();
  await expect(choice(ivo, "Commander")).toHaveAccessibleName(
    "Commander: Hana",
  );

  await choose(hana, "Status", "Resolved");
  await expect(
    hana.getByRole("link", { name: "Open postmortem" }),
  ).toBeVisible();
  await choose(ivo, "Status", "Mitigated");
  await expect(ivo.getByText(/This incident is resolved/)).toBeVisible();
  await expect(choice(ivo, "Status")).toHaveAccessibleName("Status: Resolved");
  await expect(
    ivo.getByRole("link", { name: "Open postmortem" }),
  ).toBeVisible();
  await choose(hana, "Status", "Reopen as investigating");
  await expect(choice(hana, "Status")).toHaveAccessibleName(
    "Status: Investigating",
  );
});

test("someone saves a finding you are editing: your text stays, and theirs is offered", async ({
  browser,
}) => {
  const hana = await openAs(browser, "hana", "worked");
  const ivo = await openAs(browser, "ivo", "worked");
  const add = part(hana, "Findings");
  await add.getByRole("button", { name: "Add a finding" }).click();
  await expect(add.getByLabel("Finding", { exact: true })).toBeFocused();
  await add.getByLabel("Finding", { exact: true }).fill("The cache is cold.");
  await add.getByRole("button", { name: "Add finding" }).click();

  const mine = row(ivo, "Findings", "The cache is cold");
  await mine.getByRole("button", { name: /^Edit/ }).click();
  // The row's text is now in a field, so it is found by its form.
  const form = part(ivo, "Findings")
    .getByRole("listitem")
    .filter({ has: ivo.getByRole("button", { name: "Save" }) });
  const text = form.getByLabel("Finding", { exact: true });
  await text.fill("The cache is cold after a deploy.");

  const theirs = row(hana, "Findings", "The cache is cold");
  const editors = part(hana, "Findings")
    .getByRole("listitem")
    .filter({ has: hana.getByRole("button", { name: "Save" }) });
  await theirs.getByRole("button", { name: /^Edit/ }).click();
  await pick(editors.getByLabel("Confidence"), "high confidence");
  await editors.getByRole("button", { name: "Save" }).click();

  await expect(form).toContainText(
    "Hana changed the confidence while you were editing.",
  );
  await expect(text).toHaveValue("The cache is cold after a deploy.");
  await expect(text).toBeFocused();
  await form.getByRole("button", { name: "Save" }).click();
  // Both changes are kept.
  for (const page of [hana, ivo]) {
    const saved = row(page, "Findings", "The cache is cold after a deploy.");
    await expect(saved).toContainText("high confidence");
    await expect(saved).toContainText("edited by Ivo");
  }
  await expect(mine.getByRole("button", { name: /^Edit/ })).toBeFocused();

  // The other way out: drop what was typed and take the new version.
  await mine.getByRole("button", { name: /^Edit/ }).click();
  await text.fill("Something else.");
  await theirs.getByRole("button", { name: /^Edit/ }).click();
  await editors.getByLabel("Finding", { exact: true }).fill("Cache: cold.");
  await editors.getByRole("button", { name: "Save" }).click();
  await form.getByRole("button", { name: "Load the new version" }).click();
  await expect(text).toHaveValue("Cache: cold.");
  await expect(form).not.toContainText("while you were editing");
  await form.getByRole("button", { name: "Cancel" }).click();

  // Deleted for everyone, and the keyboard goes on from the heading.
  await row(ivo, "Findings", "Cache: cold.")
    .getByRole("button", { name: /^Delete/ })
    .click();
  await ivo
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(row(ivo, "Findings", "Cache: cold.")).toHaveCount(0);
  await expect(ivo.getByRole("heading", { name: "Findings" })).toBeFocused();
  await expect(row(hana, "Findings", "Cache: cold.")).toHaveCount(0);
});

test("the title and a timeline event keep what is typed too", async ({
  browser,
}) => {
  const hana = await openAs(browser, "hana", "worked");
  const ivo = await openAs(browser, "ivo", "worked");
  const edit = (page: Page) =>
    page.getByRole("button", { name: "Edit title and description" });
  await edit(ivo).click();
  await ivo
    .getByRole("textbox", { name: "Description" })
    .fill("Ivo's description.");
  await edit(hana).click();
  await hana
    .getByRole("textbox", { name: "Title" })
    .fill("Payments time out for everyone");
  await hana.getByRole("button", { name: "Save" }).click();
  await expect(ivo.getByText(/Someone changed the title/)).toBeVisible();
  await expect(ivo.getByRole("textbox", { name: "Description" })).toHaveValue(
    "Ivo's description.",
  );
  await ivo.getByRole("button", { name: "Save" }).click();
  await expect(
    hana.getByRole("heading", { name: "Payments time out for everyone" }),
  ).toBeVisible();
  await expect(hana.getByText("Ivo's description.")).toBeVisible();

  const event = (page: Page) => row(page, "Timeline", "Alert 3 fired.");
  await event(ivo).getByRole("button", { name: "Edit" }).click();
  await event(ivo).getByLabel("What happened").fill("Alert 3, a false one.");
  await event(hana).getByRole("button", { name: "Edit" }).click();
  await pick(event(hana).getByLabel("Type"), "action");
  await event(hana).getByRole("button", { name: "Save" }).click();
  await expect(event(ivo)).toContainText("Hana changed the type");
  await expect(event(ivo).getByLabel("What happened")).toHaveValue(
    "Alert 3, a false one.",
  );
});

test("a row that arrives moves nothing, takes no focus and is marked once", async ({
  browser,
}) => {
  const ivo = await openAs(browser, "ivo", "worked");
  await ivo.evaluate(() => {
    const counted = window as unknown as { marked: number };
    counted.marked = 0;
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      if (this.matches("[data-row]")) counted.marked += 1;
      return animate.apply(this, args);
    };
  });
  const marked = () =>
    ivo.evaluate(() => (window as unknown as { marked: number }).marked);
  const field = part(ivo, "Timeline").getByLabel("What happened");
  await field.click();
  await field.fill("Typing while");
  const top = async () => (await field.boundingBox())?.y ?? 0;
  const before = await top();

  const hana = await openAs(browser, "hana", "worked");
  const findings = part(hana, "Findings");
  await findings.getByRole("button", { name: "Add a finding" }).click();
  await findings
    .getByLabel("Finding", { exact: true })
    .fill("DNS answers slowly.");
  await findings.getByRole("button", { name: "Add finding" }).click();
  await expect(row(ivo, "Findings", "DNS answers slowly.")).toHaveCount(1);
  // Within a pixel: the browser scrolls by whole ones.
  expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
  await expect(field).toBeFocused();
  await ivo.keyboard.type(" others work");
  await expect(field).toHaveValue("Typing while others work");
  expect(await marked()).toBe(1);

  // Next.js keeps the page, hidden, and shows it again.
  await ivo.getByRole("link", { name: "Solutions", exact: true }).click();
  await expect(ivo).toHaveURL(/\/solutions$/);
  await ivo.goBack();
  await expect(field).toBeVisible();
  await expect(hereNow(ivo)).toBeVisible();
  expect(await marked()).toBe(1);
});

test("action items: done for everyone at once, and overdue ones are counted", async ({
  browser,
}) => {
  const hana = await openAs(browser, "hana", "worked");
  const ivo = await openAs(browser, "ivo", "worked");
  const items = part(ivo, "Action items");
  await expect(items).toContainText("0 of 2 done, 1 overdue");
  const box = (page: Page) =>
    page.getByRole("checkbox", { name: "Done: Raise the pool limit" });
  await box(hana).check();
  await expect(box(ivo)).toBeChecked();
  await expect(items).toContainText("1 of 2 done");
  await expect(items).not.toContainText("overdue");

  // Refused: back to how it is, and why.
  await ivo.context().setOffline(true);
  await box(ivo).click();
  await expect(ivo.getByText("Nothing was changed")).toBeVisible();
  await expect(box(ivo)).toBeChecked();
  await ivo.context().setOffline(false);
  await box(ivo).uncheck();
  await expect(box(hana)).not.toBeChecked();
});

test("offline, the forms keep what was typed", async ({ browser }) => {
  const page = await openAs(browser, "hana", "worked");
  const findings = part(page, "Findings");
  await findings.getByRole("button", { name: "Add a finding" }).click();
  const text = findings.getByLabel("Finding", { exact: true });
  await text.fill("Offline thought.");
  await pick(findings.getByLabel("Confidence"), "low confidence");
  await page.context().setOffline(true);
  await findings.getByRole("button", { name: "Add finding" }).click();
  await expect(findings.getByText("Nothing was changed")).toBeVisible();
  await expect(text).toHaveValue("Offline thought.");
  await expect(findings.getByLabel("Confidence")).toHaveText("low confidence");
  // Closed and opened again, it is still there.
  await findings.getByRole("button", { name: "Close" }).click();
  await expect(text).toBeHidden();
  await findings.getByRole("button", { name: "Add a finding" }).click();
  await expect(text).toHaveValue("Offline thought.");

  const items = part(page, "Action items");
  await items.getByRole("button", { name: /^Edit: Tell the provider/ }).click();
  await items.getByRole("textbox", { name: "Title" }).fill("Call the provider");
  await items.getByRole("button", { name: "Save" }).click();
  await expect(items.getByText("Nothing was changed")).toBeVisible();
  await expect(items.getByRole("textbox", { name: "Title" })).toHaveValue(
    "Call the provider",
  );
});

test("signed out, the page says so once", async ({ browser }) => {
  const context = await browser.newContext({
    storageState: sessionFile("hana"),
  });
  const page = await context.newPage();
  await page.route("**/api/w/**", (route) =>
    route.fulfill({ status: 401, json: { error: "signed-out" } }),
  );
  await page.goto(url("worked"));
  await expect(page.getByText(/You are signed out/)).toHaveCount(1);
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(1);
});

test("on a phone: one part at a time, and an unsent event is not lost behind a tab", async ({
  browser,
}) => {
  const page = await openAs(browser, "ivo", "worked", {
    viewport: { width: 390, height: 844 },
  });
  const tab = (name: string) =>
    page
      .getByRole("group", { name: "Parts of the incident" })
      .getByRole("button", { name });
  const timeline = part(page, "Timeline");
  await expect(part(page, "Findings")).toBeVisible();
  await expect(timeline).toBeHidden();
  await tab("Timeline").click();
  await expect(part(page, "Findings")).toBeHidden();
  await timeline.getByLabel("What happened").fill("Seen from the train.");
  await page.context().setOffline(true);
  await timeline.getByRole("button", { name: "Add event" }).click();
  await expect(timeline).toContainText("Not sent yet");

  // From the end of a long part to the start of a short one, with the status still in view.
  await tab("Follow-up").click();
  const items = page.getByRole("heading", { name: "Action items" });
  await expect(items).toBeInViewport();
  const bar = await page.locator("[data-bar]").boundingBox();
  const top = (await items.boundingBox())?.y ?? 0;
  expect(top).toBeGreaterThan((bar?.y ?? 0) + (bar?.height ?? 0));
  await expect(choice(page, "Status")).toBeInViewport();
  await expect(tab("Timeline")).toHaveAccessibleName(/not sent yet/);

  await page.context().setOffline(false);
  await expect(tab("Timeline")).toHaveAccessibleName("Timeline");
  await tab("Timeline").click();
  await expect(row(page, "Timeline", "Seen from the train.")).toHaveCount(1);
  await expect(timeline).not.toContainText("Not sent yet");

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    for (const which of ["worked", "fresh"] as const) {
      await page.goto(url(which));
      await expect(hereNow(page)).toBeVisible();
      for (const name of ["Summary", "Timeline", "Notes", "Follow-up"]) {
        await tab(name).click();
        const extra = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(extra, `${which}, ${name}, ${width}px`).toBe(0);
      }
      // The people here are at the end of the bar: nothing pushed them out of it.
      const people = await hereNow(page).boundingBox();
      expect((people?.x ?? 0) + (people?.width ?? 0)).toBeLessThanOrEqual(
        width,
      );
    }
  }
});

test("a viewer sees everything and is offered nothing that would be refused", async ({
  browser,
}) => {
  const page = await openAs(browser, "jo", "worked");
  const main = page.getByRole("main");
  await expect(main).toContainText(/Status: /);
  await expect(main).toContainText(/Commander: /);
  await expect(
    main.getByRole("button", {
      name: /^(Status|Severity|Commander|Edit|Delete|Add)/,
    }),
  ).toHaveCount(0);
  for (const box of await main.getByRole("checkbox").all()) {
    await expect(box).toBeDisabled();
  }
});

test("the page's data is refused to strangers, the same way for everyone", async ({
  browser,
}) => {
  const { shared, worked, busy } = seeded();
  const stranger = await browser.newContext({
    storageState: sessionFile("fay"),
  });
  const nobody = await browser.newContext();
  for (const list of ["", "/findings", "/action-items"]) {
    const path = `/api/w/${shared}/incidents/${worked}${list}`;
    expect((await stranger.request.get(path)).status()).toBe(404);
    // Her own workspace, someone else's incident.
    const mixed = `/api/w/${busy}/incidents/${worked}${list}`;
    expect((await stranger.request.get(mixed)).status()).toBe(404);
    expect((await nobody.request.get(path)).status()).toBe(401);
  }
});
