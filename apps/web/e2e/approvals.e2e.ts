// The approval queue (step 7.1). Hana and Ivo can decide, Jo is a viewer.
import { type Browser, expect, test } from "@playwright/test";
import { loaded, modal, seeded, sessionFile } from "./seeded";

async function openAs(
  browser: Browser,
  who: "hana" | "ivo" | "jo",
  path: string,
) {
  const context = await browser.newContext({ storageState: sessionFile(who) });
  const page = await context.newPage();
  await page.goto(`/w/${seeded().shared}${path}`);
  await loaded(page);
  return page;
}
const REQUEST = /^Claude Code asks to resolve/;

test("approving on the incident resolves it, live for everyone", async ({
  browser,
}) => {
  const path = `/incidents/${seeded().asked[0]}`;
  const hana = await openAs(browser, "hana", path);
  const jo = await openAs(browser, "jo", path);
  const card = hana.getByRole("article", { name: REQUEST });
  await expect(card).toContainText("The fix is live since 14:10");
  // Both are connected, so what Jo sees next came as a live message.
  for (const page of [hana, jo]) {
    await expect(
      page.getByRole("button", { name: /^Here now: .*Hana/ }),
    ).toBeVisible();
  }

  // A viewer sees the request, and who decides.
  const seen = jo.getByRole("article", { name: REQUEST });
  await expect(seen).toContainText("An admin or a responder decides.");
  await expect(seen.getByRole("button", { name: "Reject" })).toHaveCount(0);

  await card.getByRole("button", { name: "Resolve incident" }).click();
  for (const page of [hana, jo]) {
    await expect(page.getByRole("article", { name: REQUEST })).toHaveCount(0);
    await expect(
      page.getByText(
        "Status changed from investigating to resolved, as Claude Code asked.",
      ),
    ).toBeVisible();
  }
});

test("rejecting on the approvals page, with a reason; another open page follows", async ({
  browser,
}) => {
  const hana = await openAs(browser, "hana", "/approvals");
  const ivo = await openAs(browser, "ivo", "/approvals");
  const request = { name: /asks to resolve: Image uploads fail/ };
  await expect(ivo.getByRole("article", request)).toBeVisible();
  await hana
    .getByRole("article", request)
    .getByRole("button", { name: "Reject" })
    .click();
  const form = modal(hana, /resolve it/);
  await form.getByLabel("Why not?").fill("Try a 12 MB file first.");
  await form.getByRole("button", { name: "Reject request" }).click();
  for (const page of [hana, ivo]) {
    await expect(page.getByRole("article", request)).toHaveCount(0, {
      timeout: 10_000,
    });
    const decided = page
      .getByRole("listitem")
      .filter({ hasText: "Try a 12 MB file first." });
    await expect(decided).toContainText("Rejected");
    await expect(decided).toContainText("By Hana");
  }
});
