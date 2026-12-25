// Someone loses the right to write while typing in the shared notes. Only a browser found this
// broken in step 4.3: the editor stayed editable and swallowed what was typed.
import { expect, test } from "@playwright/test";
import { pick, seeded, sessionFile } from "./seeded";

test("a responder made a viewer can no longer type in the open notes", async ({
  browser,
}) => {
  const { incident, members, bo } = seeded();
  const anaPage = await (
    await browser.newContext({ storageState: sessionFile("ana") })
  ).newPage();
  const boPage = await (
    await browser.newContext({ storageState: sessionFile("bo") })
  ).newPage();

  await boPage.goto(`${incident}?tab=notes`);
  const notes = boPage.getByRole("textbox", { name: "Shared notes" });
  await expect(notes).toHaveAttribute("contenteditable", "true");
  await notes.click();
  await boPage.keyboard.type("Pool exhausted.");

  await anaPage.goto(`${incident}?tab=notes`);
  const anasNotes = anaPage.getByRole("textbox", { name: "Shared notes" });
  await expect(anasNotes).toContainText("Pool exhausted.");

  await anaPage.goto(members);
  const row = anaPage.getByRole("listitem").filter({ hasText: bo });
  await pick(row.getByRole("combobox", { name: "Role" }), "Viewer");

  // Without a reload, and saying why.
  await expect(notes).toHaveAttribute("contenteditable", "false");
  await expect(
    boPage.getByText("viewers cannot change the notes"),
  ).toBeVisible();
  await notes.click();
  await boPage.keyboard.type(" Typed as a viewer.");
  await expect(notes).not.toContainText("Typed as a viewer.");

  await anaPage.goto(`${incident}?tab=notes`);
  await expect(anasNotes).toContainText("Pool exhausted.");
  await expect(anasNotes).not.toContainText("Typed as a viewer.");
});
