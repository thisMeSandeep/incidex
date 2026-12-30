// The postmortem page (step U.7): one toolbar for seven editors, the outline, AI and suggestion
// states, and event links without a mouse. No model runs: a test writes a draft's state into the
// shared document itself, where the job would.
import { readFile } from "node:fs/promises";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { loaded, seeded, sessionFile } from "./seeded";

async function openAs(
  browser: Browser,
  who: "hana" | "ivo" | "jo",
  { which = "written" as "written" | "bare", width = 1280 } = {},
) {
  const context = await browser.newContext({
    storageState: sessionFile(who),
    viewport: { width, height: 844 },
  });
  const page = await context.newPage();
  await page.goto(
    `/w/${seeded().shared}/incidents/${seeded()[which]}/postmortem`,
  );
  await loaded(page);
  await expect(page.getByRole("button", { name: /^Here now: / })).toBeVisible();
  return page;
}

const editor = (page: Page, field: string) =>
  page.locator(`[data-section="${field}"] .ProseMirror`);
const outline = (page: Page) =>
  page.getByRole("navigation", { name: "Sections" });
const card = (page: Page) =>
  page.getByRole("dialog", { name: "Linked timeline event" });

/** Replaces a section's text, as this person. */
const write = (page: Page, field: string, content: unknown) =>
  editor(page, field).evaluate((element, content) => {
    // Tiptap leaves the editor on its element.
    // biome-ignore lint/suspicious/noExplicitAny: not in the DOM's types
    (element as any).editor.commands.setContent(content);
  }, content);

/** Sets what the draft job would: that it is writing a section, or that it failed. */
const setDraft = (page: Page, field: string, draft: object | null) =>
  editor(page, field).evaluate(
    (element, { field, draft }) => {
      // biome-ignore lint/suspicious/noExplicitAny: not in the DOM's types
      const { extensions } = (element as any).editor.extensionManager;
      const drafts = extensions
        .find(({ name }: { name: string }) => name === "collaboration")
        .options.document.getMap("drafts");
      if (draft) drafts.set(field, draft);
      else drafts.delete(field);
    },
    { field, draft },
  );

/** A paragraph with a link to an event of the incident, partly bold. */
async function writeLink(page: Page, field: string) {
  await write(page, field, "<p>Plain words</p>");
  await editor(page, field).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.getByRole("button", { name: "Link event" }).click();
  await page.getByRole("option", { name: /Rolled back to v2.13/ }).click();
  await expect(editor(page, field).locator(".event-ref")).toHaveText(
    "Plain words",
  );
}

test("the toolbar works on the section last used, also while someone else writes in it", async ({
  browser,
}) => {
  const hana = await openAs(browser, "hana");
  const ivo = await openAs(browser, "ivo");
  await expect(hana.getByText(/Click into a section to format/)).toBeVisible();
  await expect(hana.getByRole("toolbar")).toHaveCount(0);

  await write(hana, "impact", "<p>First line</p><p>Many carts were lost</p>");
  await editor(hana, "impact").getByText("Many carts were lost").dblclick();
  await expect(hana.getByRole("toolbar")).toContainText("Impact");
  const word = await hana.evaluate(() => String(getSelection()).trim());
  await hana.getByRole("button", { name: "Link event" }).click();
  await hana.getByPlaceholder("Search the timeline").fill("rolled v2");
  await expect(hana.getByRole("option")).toHaveCount(1);

  // Above the selection, while the list has the focus.
  await expect(editor(ivo, "impact")).toContainText("First line");
  await editor(ivo, "impact").evaluate((element) => {
    // biome-ignore lint/suspicious/noExplicitAny: not in the DOM's types
    (element as any).editor.commands.insertContentAt(1, "Before it all: ");
  });
  await expect(editor(hana, "impact")).toContainText("Before it all: First");
  await hana.keyboard.press("Enter");
  await expect(editor(ivo, "impact").locator(".event-ref")).toHaveText(word);
  // Back in the text.
  await expect(editor(hana, "impact")).toBeFocused();

  // The caret in the link: the same tool shows its event, or takes it off.
  await editor(hana, "impact").locator(".event-ref").click();
  await expect(card(hana)).toContainText("Rolled back to v2.13.");
  await expect(editor(hana, "impact")).toBeFocused();
  await hana.keyboard.press("Escape");
  await expect(card(hana)).toHaveCount(0);
  await hana.keyboard.press("Alt+F10");
  await expect(hana.getByRole("button", { name: "Link event" })).toBeFocused();
  await hana.getByRole("button", { name: "Link event" }).click();
  await hana.getByRole("button", { name: "Remove link" }).click();
  await expect(editor(ivo, "impact").locator(".event-ref")).toHaveCount(0);

  await editor(hana, "wentPoorly").click();
  await expect(hana.getByRole("toolbar")).toContainText("What went poorly");
});

test("a viewer opens an event link with the keyboard and gets back to it", async ({
  browser,
}) => {
  const hana = await openAs(browser, "hana");
  await writeLink(hana, "summary");
  const jo = await openAs(browser, "jo");
  await expect(jo.getByText(/Read only: viewers cannot/)).toBeVisible();
  await expect(jo.getByText(/Click into a section/)).toHaveCount(0);
  const link = jo.getByRole("button", {
    name: "Plain words, linked timeline event",
  });
  await expect(link).toHaveCount(1);
  await jo.getByRole("heading", { name: "Summary" }).focus();
  await jo.keyboard.press("Tab");
  await expect(link).toBeFocused();
  await jo.keyboard.press("Enter");
  await expect(card(jo)).toBeFocused();
  await expect(card(jo)).toContainText("Rolled back to v2.13.");
  await jo.keyboard.press("Escape");
  await expect(link).toBeFocused();

  // Gone while its event is open: the focus goes to the section, not to nowhere.
  await jo.keyboard.press("Enter");
  await expect(card(jo)).toBeFocused();
  await write(hana, "summary", "<p>Rewritten</p>");
  await expect(editor(jo, "summary")).toContainText("Rewritten");
  await jo.getByRole("button", { name: "Close" }).press("Enter");
  await expect(jo.getByRole("heading", { name: "Summary" })).toBeFocused();

  // For a writer the link is text with a caret, not a stop.
  await writeLink(hana, "summary");
  await expect(
    hana.locator("[data-section=summary] .event-ref [tabindex]"),
  ).toHaveCount(0);
});

test("a link to an event that is not there says so", async ({ browser }) => {
  const hana = await openAs(browser, "hana");
  await write(
    hana,
    "summary",
    '<p><span data-event-ref="0198c0de-0000-7000-8000-000000000001">Lost</span></p>',
  );
  await editor(hana, "summary").locator(".event-ref").click();
  await expect(card(hana)).toContainText("It was deleted");
  await card(hana).getByRole("button", { name: "Remove link" }).click();
  await expect(editor(hana, "summary").locator(".event-ref")).toHaveCount(0);
  await expect(editor(hana, "summary")).toContainText("Lost");
});

test("an AI draft: its section waits, a failure stays visible and can be dismissed", async ({
  browser,
}) => {
  const hana = await openAs(browser, "hana");
  const ivo = await openAs(browser, "ivo");
  await write(hana, "rootCauses", "<p>The pool was too small</p>");
  await editor(hana, "rootCauses").click();
  await expect(hana.getByRole("toolbar")).toBeVisible();
  await setDraft(ivo, "rootCauses", { startedAt: Date.now(), replaces: true });
  await expect(
    hana.getByText(/AI is writing “Root cause candidates”/),
  ).toBeVisible();
  await expect(hana.getByRole("toolbar")).toHaveCount(0);
  await expect(editor(hana, "rootCauses")).toHaveAttribute(
    "contenteditable",
    "false",
  );
  const item = outline(hana).getByRole("link", { name: /^Root cause/ });
  await expect(item).toContainText("AI is writing");

  await setDraft(ivo, "rootCauses", { failed: "unavailable", replaces: true });
  await expect(item).toContainText("AI failed");
  const section = hana.getByRole("region", { name: "Root cause candidates" });
  await expect(section.getByRole("alert")).toContainText(
    "The text has not changed.",
  );
  await expect(
    section.getByRole("button", { name: /^Try again/ }),
  ).toBeVisible();
  // Its toolbar is back.
  await expect(hana.getByRole("toolbar")).toContainText("Root cause");
  await section.getByRole("button", { name: /^Dismiss/ }).click();
  await expect(ivo.getByText(/AI could not write/)).toHaveCount(0);
  await expect(item).not.toContainText("AI failed");
});

test("text that arrives above does not move what someone reads", async ({
  browser,
}) => {
  const hana = await openAs(browser, "hana");
  const jo = await openAs(browser, "jo");
  await write(hana, "timelineHighlights", `${"<p>A moment.</p>".repeat(40)}`);
  await expect(editor(jo, "timelineHighlights").locator("p")).toHaveCount(40);
  await outline(jo)
    .getByRole("link", { name: /^What went well/ })
    .click();
  const heading = jo.getByRole("heading", { name: "What went well" });
  await expect(heading).toBeInViewport();
  await expect(
    outline(jo).getByRole("link", { name: /^What went well/ }),
  ).toHaveAttribute("aria-current", "location");
  const top = async () => Math.round((await heading.boundingBox())?.y ?? 0);
  const before = await top();
  // Clear of the bar that sticks.
  const bar = await jo.locator("[data-bar]").boundingBox();
  expect(before).toBeGreaterThanOrEqual((bar?.y ?? 0) + (bar?.height ?? 0));
  await write(hana, "impact", `${"<p>Another effect.</p>".repeat(30)}`);
  await expect(editor(jo, "impact").locator("p")).toHaveCount(30);
  await expect
    .poll(async () => Math.abs((await top()) - before))
    .toBeLessThan(3);
  await write(hana, "timelineHighlights", "");
  await write(hana, "impact", "");
});

test("a suggestion is added once, labelled as AI text until someone checks it", async ({
  browser,
}) => {
  const hana = await openAs(browser, "hana");
  const ivo = await openAs(browser, "ivo");
  const item = outline(hana).getByRole("link", { name: /^What went well/ });
  await expect(item).toContainText("1 suggestion");
  const suggestion = (page: Page) =>
    page.getByRole("article", { name: "Suggestion for What went well" });
  await suggestion(ivo).getByRole("button", { name: "Add to section" }).click();
  await expect(suggestion(hana)).toHaveCount(0);
  await expect(editor(hana, "wentWell")).toContainText("One person led.");
  await expect(item).toContainText("AI text to check");
  await hana.getByRole("button", { name: /^Mark as checked/ }).click();
  await expect(item).not.toContainText("AI text to check");
  await expect(ivo.getByText("Written by AI, not checked yet.")).toHaveCount(0);
});

test("downloads as Markdown what is on the page, also before it is saved", async ({
  browser,
}) => {
  const page = await openAs(browser, "hana");
  await write(
    page,
    "wentWell",
    "<p>The <strong>rollback</strong> was fast</p>",
  );
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download .md" }).click();
  const file = await downloading;
  expect(file.suggestedFilename()).toMatch(
    /^postmortem-\d{4}-\d\d-\d\d-.+\.md$/,
  );
  const text = await readFile(await file.path(), "utf8");
  expect(text).toMatch(/^# Postmortem: /);
  expect(text).toContain("## What went well\n\nThe **rollback** was fast\n");

  // A half-written draft is not worth a file.
  await setDraft(page, "impact", { startedAt: Date.now(), replaces: false });
  await page.getByRole("button", { name: "Download .md" }).click();
  await expect(page.getByText(/AI is still writing/)).toBeVisible();
  await setDraft(page, "impact", null);
});

test("publishing puts the postmortem in search, until it is taken back", async ({
  browser,
}) => {
  const page = await openAs(browser, "hana");
  const button = (name: string) =>
    page.getByRole("main").getByRole("button", { name, exact: true });
  const dialog = page.getByRole("alertdialog");
  // Asked for right after typing: it waits for the save by itself.
  await write(page, "rootCauses", "<p>A runaway zeppelin batch</p>");
  await button("Publish").click();
  await dialog.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText("Published. Search finds it now.")).toBeVisible({
    timeout: 20_000,
  });
  await expect(button("Published")).toBeDisabled();
  await expect(page.getByText(/^Published .+ by Hana\.$/)).toBeVisible();

  // A viewer sees that it is published, and cannot change that.
  const jo = await openAs(browser, "jo");
  await expect(
    jo.getByText(/^Published .+ by Hana\./).filter({ visible: true }),
  ).toBeVisible();
  await expect(jo.getByRole("button", { name: /ublish/ })).toHaveCount(0);
  await jo.goto(`/w/${seeded().shared}/incidents?q=zeppelins`);
  await expect(
    jo
      .getByText(/In its postmortem: [\s\S]*zeppelin batch/)
      .filter({ visible: true }),
  ).toBeVisible();

  await write(page, "rootCauses", "<p>A runaway airship batch</p>");
  await expect(page.getByText(/Later changes are not published/)).toBeVisible();
  await expect(button("Publish changes")).toBeEnabled();

  await button("Unpublish").click();
  await dialog.getByRole("button", { name: "Unpublish" }).click();
  await expect(button("Publish")).toBeEnabled();
  await jo.reload();
  await expect(jo.getByText(/In its postmortem/)).toHaveCount(0);
});

test("a search that finds nothing, a phone, and a reopened incident", async ({
  browser,
}) => {
  const page = await openAs(browser, "hana", { which: "bare", width: 390 });
  await editor(page, "summary").click();
  await page.keyboard.type("All good again.");
  await page.getByRole("button", { name: "Link event" }).click();
  await page.getByPlaceholder("Search the timeline").fill("nowhere");
  await expect(page.getByText("No event matches.")).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(page.getByRole("option")).not.toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(outline(page)).toBeHidden();
  await page.getByRole("button", { name: /^Sections, now at/ }).click();
  await page.getByRole("menuitem", { name: /^What went poorly/ }).click();
  await expect(
    page.getByRole("heading", { name: "What went poorly" }),
  ).toBeInViewport();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBe(0);
  // What belongs in an empty section fits in its box.
  const box = editor(page, "actionItems");
  const height = async () => (await box.boundingBox())?.height ?? 0;
  const empty = await height();
  await box.evaluate((element) => element.removeAttribute("data-placeholder"));
  expect(empty).toBeGreaterThan(await height());
  await expect(page.getByText("All changes sent.")).toBeVisible();

  const incident = await page.context().newPage();
  await incident.goto(`/w/${seeded().shared}/incidents/${seeded().bare}`);
  await incident.getByRole("button", { name: /^Status: / }).click();
  await incident
    .getByRole("menuitemradio", { name: /^Reopen as investigating/ })
    .click();
  await expect(
    page.getByText(/Read only: the incident is not resolved/),
  ).toBeVisible();
  await expect(page.getByRole("toolbar")).toHaveCount(0);
  await expect(editor(page, "summary")).toContainText("All good again.");
});
