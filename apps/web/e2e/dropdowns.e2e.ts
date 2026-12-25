// Dropdowns in forms (components/select-field.tsx) must do what a <select> did.
import { expect, test } from "@playwright/test";
import { loaded, pick, seeded, sessionFile } from "./seeded";

test.use({ storageState: sessionFile("hana") });

test("a refused form keeps the picked option, a saved one starts again", async ({
  page,
}) => {
  const { shared, worked } = seeded();
  await page.goto(`/w/${shared}/incidents/${worked}`);
  await loaded(page);
  const findings = page.getByRole("region", { name: "Findings" });
  await findings.getByRole("button", { name: "Add a finding" }).click();
  const confidence = findings.getByLabel("Confidence");
  await expect(confidence).toHaveText("medium confidence");
  await pick(confidence, "high confidence");
  await findings.getByRole("button", { name: "Add finding" }).click();
  await expect(findings.getByLabel("Finding", { exact: true })).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await expect(confidence).toHaveText("high confidence");

  await findings
    .getByLabel("Finding", { exact: true })
    .fill("Picked from a dropdown.");
  await findings.getByRole("button", { name: "Add finding" }).click();
  await expect(
    findings.getByRole("listitem").filter({ hasText: "Picked from" }),
  ).toContainText("high");
  await expect(confidence).toHaveText("medium confidence");
});

test("a role is saved only when picked from the open list", async ({
  page,
}) => {
  const { shared, jo } = seeded();
  await page.goto(`/w/${shared}/members`);
  const role = page
    .getByRole("listitem")
    .filter({ hasText: jo })
    .getByRole("combobox", { name: "Role" });
  await expect(role).toHaveText("viewer");
  let saves = 0;
  page.on("request", (request) => {
    if (request.method() === "POST") saves++;
  });
  // A letter on the closed dropdown, and leaving the open one, change nothing.
  await role.focus();
  await page.keyboard.press("r");
  await page.waitForTimeout(500);
  await role.press("Enter");
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toBeHidden();
  await expect(role).toHaveText("viewer");
  expect(saves).toBe(0);
});

test("a dropdown is named by its label and can choose nothing", async ({
  page,
}) => {
  const { shared, worked } = seeded();
  await page.goto(`/w/${shared}/solutions/new?incident=${worked}`);
  const incident = page.getByRole("combobox", { name: "Incident" });
  await expect(incident).not.toHaveText("No incident");
  await pick(incident, "No incident");
  await expect(incident).toHaveText("No incident");
  await expect(page.locator('input[name="incidentId"]')).toHaveValue("");
});
