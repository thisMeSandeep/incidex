// Solutions, members and agents (step U.8). Lea is the only admin of her workspace, Oz a viewer.
import { expect, type Page, test } from "@playwright/test";
import { loaded, modal, pick, seeded, sessionFile } from "./seeded";

const at = (path: string) => `/w/${seeded().crew}/${path}`;
const rows = (page: Page) =>
  page.getByRole("table", { name: "Solutions" }).getByRole("link");
const words = (page: Page) =>
  page.getByRole("searchbox", { name: "Search solutions" });
/** As a browser without the right to copy. */
const blockClipboard = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => Promise.reject(new Error("NotAllowed")) },
    });
  });
const selected = (page: Page) =>
  page.evaluate(() => getSelection()?.toString().trim());
const lookAgain = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));

test.describe("solutions", () => {
  test.use({ storageState: sessionFile("lea") });

  test("found while typing, filtered, sorted and paged, all in the address", async ({
    page,
  }) => {
    await page.goto(at("solutions"));
    await loaded(page);
    await expect(rows(page)).toHaveCount(25);
    await page.getByRole("button", { name: "Next page" }).click();
    await expect(rows(page)).toHaveCount(4);

    // A part of a word, in a text no column shows. The search starts at the first page.
    await words(page).fill("pool_si");
    await expect(rows(page)).toHaveCount(1);
    await expect(page.locator("mark").first()).toHaveText("POOL_SI");
    await expect(page).toHaveURL(/\/solutions\?q=pool_si$/);
    await rows(page).click();
    await expect(page.getByRole("heading", { name: "Fix" })).toBeVisible();
    await page.goBack();
    await expect(words(page)).toHaveValue("pool_si");
    await expect(rows(page)).toHaveCount(1);

    await page.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(words(page)).toBeFocused();
    await page.getByRole("button", { name: "By agents" }).click();
    await expect(rows(page)).toHaveCount(1);
    await page.getByRole("button", { name: "By agents" }).click();
    await page.getByRole("button", { name: "Tags: any" }).click();
    await page.getByPlaceholder("Search tags").fill("ngi");
    await page.getByRole("option", { name: /nginx/ }).click();
    await page.keyboard.press("Escape");
    await expect(rows(page)).toHaveCount(1);
    await expect(page).toHaveURL(/tag=nginx/);
    await page.reload();
    await expect(rows(page)).toHaveText(["Renew the certificate by hand"]);

    await words(page).fill("no such thing");
    await expect(page.getByText("No solution has these")).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await page.getByRole("button", { name: "Solution", exact: true }).click();
    await expect(rows(page).first()).toHaveText(/^Checkout 502s/);
  });

  test("similar meaning comes later, under rows that do not wait for it", async ({
    page,
  }) => {
    let answer = () => {};
    const asked = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route("**/solutions/similar?*", async (route) => {
      await asked;
      await route.fulfill({
        json: {
          byMeaning: "used",
          items: [
            { id: seeded().removed, title: "Free some slots", fix: "Do it." },
          ],
        },
      });
    });
    await page.goto(at("solutions"));
    await words(page).fill("certificate");
    await expect(rows(page)).toHaveCount(1);
    await expect(page.getByText("Looking for solutions")).toBeVisible();
    const before = await rows(page).boundingBox();
    answer();
    const similar = page.getByRole("region", { name: "Similar in meaning" });
    await expect(similar.getByRole("link")).toHaveText("Free some slots");
    expect(await rows(page).boundingBox()).toEqual(before);
  });

  test("without search by meaning the words still work, and it says so", async ({
    page,
  }) => {
    // The address of the model leads nowhere in these tests.
    await page.goto(at("solutions?q=certificate"));
    await expect(rows(page)).toHaveCount(1);
    await expect(
      page.getByText("search by meaning is unavailable right now"),
    ).toBeVisible();
  });

  test("a late answer to an earlier search is not shown", async ({ page }) => {
    await page.goto(at("solutions"));
    await loaded(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/**/solutions?q=cache", async (route) => {
      await held;
      await route.continue().catch(() => {});
    });
    const early = page.waitForRequest("**/api/**/solutions?q=cache");
    await words(page).fill("cache");
    await early;
    await words(page).fill("certificate");
    await expect(rows(page)).toHaveText(["Renew the certificate by hand"]);
    release();
    await page.waitForTimeout(500);
    await expect(rows(page)).toHaveText(["Renew the certificate by hand"]);
  });

  test("the fix is first and can be copied; refused, it is selected", async ({
    context,
    page,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const fix = "certbot renew --force-renewal\nsystemctl reload nginx";
    const path = at(`solutions/${seeded().edited}`);
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 2 }).first()).toHaveText(
      "Fix",
    );
    await page.getByRole("button", { name: "Copy the fix" }).click();
    await expect(page.getByText("Copied.")).toBeAttached();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(fix);

    const blocked = await context.newPage();
    await blockClipboard(blocked);
    await blocked.goto(path);
    await blocked.getByRole("button", { name: "Copy the fix" }).click();
    await expect(blocked.getByText("did not allow copying")).toBeVisible();
    expect(await selected(blocked)).toBe(fix);
  });

  test("editing keeps what was typed when someone else saves, or deletes it", async ({
    context,
    page,
  }) => {
    const path = at(`solutions/${seeded().removed}`);
    const other = await context.newPage();
    for (const one of [page, other]) {
      await one.goto(path);
      await one.getByRole("button", { name: "Edit" }).click();
    }
    await expect(page.getByLabel("Title")).toBeFocused();
    await page.getByLabel("Symptoms").fill("Nothing prints.");

    await other.getByLabel("Title").fill("Clear the print queue twice");
    await other.getByRole("button", { name: "Save" }).click();
    const title = (where: Page) =>
      where.getByRole("heading", { name: "Clear the print queue twice" });
    await expect(title(other)).toBeVisible();
    await expect(other.getByLabel("Title")).toHaveCount(0);

    await lookAgain(page);
    await expect(page.getByText("Lea changed the title while")).toBeVisible();
    await expect(page.getByLabel("Symptoms")).toHaveValue("Nothing prints.");
    // Only what changed here is sent, so the other title stays.
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Nothing prints.")).toBeVisible();
    await expect(title(page)).toBeVisible();

    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("Fix").fill("Turn it off and on.");
    await other.getByRole("button", { name: "Delete solution" }).click();
    await other
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete" })
      .click();
    await expect(other).toHaveURL(/\/solutions$/);
    await lookAgain(page);
    await expect(page.getByText("This solution was deleted")).toBeVisible();
    await expect(page.getByLabel("Fix")).toHaveValue("Turn it off and on.");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Solution not found")).toBeVisible();
    await expect(page.getByLabel("Fix")).toHaveValue("Turn it off and on.");
  });

  test("recording: any incident can be found, and a refusal keeps everything", async ({
    context,
    page,
  }) => {
    await page.goto(at("solutions/new"));
    await loaded(page);
    const incident = page.getByRole("combobox", {
      name: "Incident",
      exact: true,
    });
    await expect(incident).toHaveText("No incident");
    await incident.click();
    // Older than the ones offered first.
    await expect(page.getByText("7 more.")).toBeVisible();
    const search = page.getByRole("combobox", { name: "Incidents" });
    await search.fill("kafka cons");
    await page.getByRole("option", { name: /Kafka consumers/ }).click();
    await expect(incident).toHaveText(/Kafka consumers/);

    await page.getByLabel("Title").fill("Pin the client version");
    await page.getByLabel("Fix").fill("Go back to 3.8.");
    await page.getByLabel("Link").fill("javascript:alert(1)");
    const save = page.getByRole("button", { name: "Record solution" });
    await save.click();
    await expect(
      page.getByText("Link must be an http or https address"),
    ).toBeVisible();
    await expect(page.getByLabel("Title")).toHaveValue(
      "Pin the client version",
    );
    await expect(incident).toHaveText(/Kafka consumers/);

    await page.getByLabel("Link").fill("");
    await page.getByLabel("Symptoms").fill("Lag grows.");
    await context.setOffline(true);
    await save.click();
    await expect(page.getByText("Nothing was changed")).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByLabel("Symptoms")).toHaveValue("Lag grows.");
    await save.click();
    await expect(
      page.getByRole("heading", { name: "Pin the client version" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /Kafka/ })).toBeVisible();
  });

  test("a link from an incident chooses it; it can be taken out again", async ({
    page,
  }) => {
    await page.goto(at("solutions/new?incident=nonsense"));
    await expect(page.getByText("cannot be found")).toBeVisible();
    await page.goto(at("incidents?q=kafka"));
    const id = await page
      .getByRole("link", { name: /Kafka/ })
      .getAttribute("href");
    await page.goto(at(`solutions/new?incident=${id?.split("/").at(-1)}`));
    const incident = page.getByRole("combobox", {
      name: "Incident",
      exact: true,
    });
    await expect(incident).toHaveText(/Kafka/);
    // Opened and left with Enter, it is as it was.
    await incident.click();
    await expect(
      page.getByRole("option", { name: "Slow page number 30" }),
    ).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(incident).toHaveText(/Kafka/);
    await incident.click();
    await page.getByRole("option", { name: "No incident" }).click();
    await expect(page.locator('input[name="incidentId"]')).toHaveValue("");
  });
});

test.describe("members", () => {
  test.use({ storageState: sessionFile("lea") });

  test("search and roles; someone given another role stays in sight", async ({
    page,
  }) => {
    await page.goto(at("members"));
    const list = page.getByRole("list", { name: "Members" });
    await expect(list.getByRole("listitem")).toHaveCount(3);
    await page.getByRole("searchbox", { name: "Search members" }).fill("maxi");
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await expect(page).toHaveURL(/q=maxi/);
    await page.getByRole("searchbox", { name: "Search members" }).fill("");
    await page.getByRole("button", { name: /^Responder/ }).click();
    const role = list.getByRole("combobox", { name: "Role" });
    await pick(role, "Viewer");
    await expect(page.getByText(/is now: Viewer/)).toBeVisible();
    await expect(role).toHaveText("Viewer");
    await pick(role, "Responder");
    await expect(page.getByText(/is now: Responder/)).toBeVisible();
  });

  test("the last admin is asked, refused, and still an admin", async ({
    page,
  }) => {
    await page.goto(at("members"));
    const me = page.getByRole("listitem").filter({ hasText: "(you)" });
    const role = me.getByRole("combobox", { name: "Role" });
    await pick(role, "Viewer");
    const question = page.getByRole("alertdialog", {
      name: "Make yourself a viewer?",
    });
    await question.getByRole("button", { name: "Cancel" }).click();
    await expect(role).toHaveText("Admin");
    await pick(role, "Viewer");
    await question.getByRole("button", { name: "Become a viewer" }).click();
    await expect(me.getByText("needs at least one admin")).toBeVisible();
    await expect(role).toHaveText("Admin");
  });

  test("a refused invite keeps the address; a sent one is listed", async ({
    context,
    page,
  }) => {
    await page.goto(at("members"));
    await page.getByRole("button", { name: "Invite someone" }).click();
    const form = modal(page, "Invite someone");
    const email = form.getByLabel("Email");
    const send = form.getByRole("button", { name: "Send invite" });
    await expect(email).toBeFocused();
    await email.fill(seeded().oz);
    await pick(form.getByRole("combobox", { name: "Role" }), "Viewer");
    await expect(form.getByText("Reads everything")).toBeVisible();
    await send.click();
    await expect(form.getByText("is already a member")).toBeVisible();
    await expect(email).toHaveValue(seeded().oz);
    await expect(form.getByRole("combobox")).toHaveText("Viewer");

    await email.fill("new.person@example.test");
    await context.setOffline(true);
    await send.click();
    await expect(form.getByText("Nothing was changed")).toBeVisible();
    await context.setOffline(false);
    await expect(email).toHaveValue("new.person@example.test");
    await send.click();
    await expect(form).toBeHidden();
    const invites = page.getByRole("region", { name: "Open invites" });
    await expect(invites.getByRole("listitem")).toContainText("Viewer");
    await invites.getByRole("button", { name: /^Revoke/ }).click();
    await expect(invites).toHaveCount(0);
  });
});

test.describe("agents", () => {
  test.use({ storageState: sessionFile("lea") });
  const card = (page: Page, name: string) => page.getByRole("region", { name });

  test("a new agent gets a token, which is not lost by accident", async ({
    context,
    page,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto(at("agents"));
    await expect(card(page, "Nightly bot")).toContainText("Can't connect");
    await expect(card(page, "Claude Code")).toContainText("Can connect");

    await page.getByRole("button", { name: "Add agent" }).click();
    const add = modal(page, "Add an agent");
    await add.getByLabel("Name").fill("claude code");
    await add.getByRole("button", { name: "Add agent" }).click();
    await expect(add.getByText("already an agent named")).toBeVisible();
    await expect(add.getByLabel("Name")).toHaveValue("claude code");
    await add.getByLabel("Name").fill("Codex");
    await add.getByRole("button", { name: "Add agent" }).click();
    await expect(add).toBeHidden();

    await card(page, "Codex")
      .getByRole("button", { name: "Create token" })
      .click();
    await modal(page, "Create a token for Codex")
      .getByRole("radio", { name: /Read only/ })
      .check();
    await page.keyboard.press("Enter");
    const shown = modal(page, "Token for Codex");
    const token = (await shown.locator("code").textContent()) ?? "";
    expect(token).toMatch(/^inx_/);

    await page.keyboard.press("Escape");
    const question = page.getByRole("alertdialog", {
      name: "Close without copying the token?",
    });
    await question.getByRole("button", { name: "Cancel" }).click();
    await expect(shown).toBeVisible();
    await shown.getByRole("button", { name: /^Copy setup/ }).click();
    const setup = await page.evaluate(() => navigator.clipboard.readText());
    expect(JSON.parse(setup).mcpServers.incidex.headers.Authorization).toBe(
      `Bearer ${token}`,
    );
    // Copied, so nothing to ask.
    await page.keyboard.press("Escape");
    await expect(shown).toBeHidden();
    await expect(question).toHaveCount(0);
    await expect(card(page, "Codex")).toContainText("Can connect");
    await expect(page.getByText(token)).toHaveCount(0);

    await card(page, "Codex")
      .getByRole("button", { name: /^Revoke/ })
      .click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Revoke" })
      .click();
    await expect(card(page, "Codex")).toContainText("Can't connect");
  });

  test("a labelled token with an end; disabling the agent and back", async ({
    page,
  }) => {
    await page.goto(at("agents"));
    const agent = card(page, "Claude Code");
    await agent.getByRole("button", { name: "Create token" }).click();
    const form = modal(page, "Create a token for Claude Code");
    await form.getByRole("radio", { name: /Read only/ }).check();
    await form.getByLabel("Label (optional)").fill("Build server");
    await pick(form.getByLabel("Expires"), "In 30 days");
    await form.getByRole("button", { name: "Create token" }).click();
    const shown = modal(page, "Token for Claude Code");
    await expect(shown).toContainText("It works until");
    await shown.getByRole("button", { name: "I have saved it" }).click();
    await expect(agent).toContainText("Build server · Read only");
    await expect(agent).toContainText("expires in 30 days");

    await agent.getByRole("button", { name: "Disable Claude Code" }).click();
    await page
      .getByRole("alertdialog", { name: "Disable Claude Code?" })
      .getByRole("button", { name: "Disable" })
      .click();
    await expect(agent).toContainText("its tokens don't work");
    await expect(
      agent.getByRole("button", { name: "Create token" }),
    ).toHaveCount(0);
    await agent.getByRole("button", { name: "Enable Claude Code" }).click();
    await expect(agent).toContainText("Can connect");
  });

  test("a browser that refuses to copy selects the token", async ({ page }) => {
    await blockClipboard(page);
    await page.goto(at("agents"));
    await card(page, "Nightly bot")
      .getByRole("button", { name: "Create token" })
      .click();
    await page.getByRole("radio", { name: /Read only/ }).check();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Create token" })
      .click();
    const shown = modal(page, "Token for Nightly bot");
    await shown.getByRole("button", { name: "Copy token" }).click();
    await expect(shown.getByText("did not allow copying")).toBeVisible();
    expect(await selected(page)).toBe(
      await shown.locator("code").textContent(),
    );
    // Still not copied.
    await page.keyboard.press("Escape");
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Close anyway" })
      .click();
    await expect(shown).toBeHidden();
  });
});

test("a viewer reads, and is told who can do the rest", async ({ browser }) => {
  const page = await (
    await browser.newContext({ storageState: sessionFile("oz") })
  ).newPage();
  await page.goto(at(`solutions/${seeded().edited}`));
  await expect(
    page.getByRole("button", { name: /^Copy the fix/ }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Delete/ })).toHaveCount(0);
  await page.goto(at("solutions/new"));
  await expect(page.getByText("can read solutions but not")).toBeVisible();
  await page.goto(at("members"));
  await expect(page.getByRole("list", { name: "Members" })).toBeVisible();
  await expect(page.getByRole("combobox")).toHaveCount(0);
  await page.goto(at("agents"));
  await expect(
    page.getByText("Only admins and responders of this workspace"),
  ).toBeVisible();
});

test("an empty workspace says what belongs here", async ({ browser }) => {
  const page = await (
    await browser.newContext({ storageState: sessionFile("kim") })
  ).newPage();
  await page.goto(`/w/${seeded().long}/solutions`);
  await expect(page.getByText("No solutions yet")).toBeVisible();
  await page.goto(`/w/${seeded().long}/agents`);
  await expect(page.getByText("No agents yet")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add agent" })).toHaveCount(1);
});

test("long names and texts fit a phone", async ({ browser }) => {
  const page = await (
    await browser.newContext({
      storageState: sessionFile("lea"),
      viewport: { width: 390, height: 844 },
    })
  ).newPage();
  for (const path of ["solutions", "members", "agents"]) {
    await page.goto(at(path));
    await loaded(page);
    if (path === "solutions") {
      await words(page).fill("refund");
      await expect(rows(page)).toHaveCount(1);
    }
    const extra = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
    expect(await extra(), path).toBe(0);
    if (path === "solutions") {
      await rows(page).click();
      await expect(page.getByRole("heading", { name: "Fix" })).toBeVisible();
      expect(await extra(), "one solution").toBe(0);
    }
  }
});
