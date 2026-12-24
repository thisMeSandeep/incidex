import { expect, test } from "@playwright/test";
import { loaded, seeded, sessionFile } from "./seeded";

test("a field shows focus with its border, without a ring", async ({
  page,
}) => {
  await page.goto("/sign-in");
  const email = page.getByLabel("Email");
  const border = () =>
    email.evaluate((field) => getComputedStyle(field).borderColor);
  const before = await border();
  await email.click();
  await expect.poll(border).not.toBe(before);
  await expect(email).toHaveCSS("border-top-width", "1px");
  // Tailwind's shadow and ring utilities both end up in box-shadow.
  await expect(email).toHaveCSS("box-shadow", "none");
  await expect(email).toHaveCSS("outline-style", "none");
  // Windows high-contrast mode ignores border colours, so there an outline shows it.
  await page.emulateMedia({ forcedColors: "active" });
  await expect(email).toHaveCSS("outline-style", "solid");
});

test("a button shows an outline for the keyboard, not for the mouse", async ({
  page,
}) => {
  await page.goto("/sign-in");
  const button = page.getByRole("button", { name: "Log in" });
  await page.getByRole("button", { name: "Show password" }).focus();
  await page.keyboard.press("Tab");
  await expect(button).toBeFocused();
  await expect(button).toHaveCSS("outline-style", "solid");
  await expect(button).toHaveCSS("outline-width", "1px");
  await page.reload();
  await button.focus(); // As a click does; clicking would submit the form.
  await page.mouse.down();
  await expect(button).not.toHaveCSS("outline-style", "solid");
});

test("a link that looks like an outline button has its border", async ({
  page,
}) => {
  await page.goto("/");
  const link = page.getByRole("link", { name: "Log in" });
  await expect(link).toHaveCSS("border-top-width", "1px");
  await expect(link).not.toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
});

test.describe("signed in", () => {
  test.use({ storageState: sessionFile("ana") });

  test("no page scrolls sideways on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { slug, incident, members } = seeded();
    const workspace = `/w/${slug}`;
    for (const path of [
      workspace,
      `${workspace}/incidents`,
      `${workspace}/incidents/new`,
      incident,
      `${incident}/postmortem`,
      members,
      `${workspace}/agents`,
      `${workspace}/solutions`,
      `${workspace}/solutions/new`,
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading").first()).toBeVisible();
      await loaded(page);
      const extra = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(extra, path).toBe(0);
    }
  });

  test("deleting asks first: Cancel has the focus, Escape changes nothing", async ({
    page,
  }) => {
    await page.goto(seeded().incident);
    const event = page
      .getByRole("listitem")
      .filter({ hasText: "Restarted the pods." });
    await event.getByRole("button", { name: "Delete" }).click();
    const dialog = page.getByRole("alertdialog", {
      name: "Delete this event?",
    });
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(event).toBeVisible();
    await expect(event.getByRole("button", { name: "Delete" })).toBeFocused();

    await event.getByRole("button", { name: "Delete" }).click();
    await dialog.getByRole("button", { name: "Delete" }).dblclick();
    await expect(event).toHaveCount(0);
  });

  test("the question goes away when someone else deletes the row", async ({
    context,
    page,
  }) => {
    await page.goto(seeded().incident);
    const addButton = page.getByRole("button", { name: "Add event" });
    const addForm = page.locator("form").filter({ has: addButton });
    const body = addForm.getByLabel("What happened");
    await body.fill("Paged the database team.");
    await addButton.click();
    const other = await context.newPage();
    await other.goto(seeded().incident);
    const row = (where: typeof page) =>
      where
        .getByRole("listitem")
        .filter({ hasText: "Paged the database team." });
    await row(page).getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();

    await row(other).getByRole("button", { name: "Delete" }).click();
    await other
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete" })
      .click();
    await expect(page.getByRole("alertdialog")).toBeHidden();
    await expect(row(page)).toHaveCount(0);
    // Nothing is left blocking the page.
    await body.click();
  });

  test("saving an edit says so, although the form is rebuilt", async ({
    page,
  }) => {
    await page.goto(seeded().incident);
    const event = page
      .getByRole("listitem")
      .filter({ hasText: "Rolled back to v2.13." });
    await event.getByText("Edit", { exact: true }).click();
    await event.getByRole("textbox").last().fill("Rolled back to v2.13.1.");
    await event.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Saved.")).toBeVisible();
  });
});
