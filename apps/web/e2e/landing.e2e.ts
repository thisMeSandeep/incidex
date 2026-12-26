import { expect, type Locator, type Page, test } from "@playwright/test";
import { seeded, sessionFile } from "./seeded";

const sample = (page: Page) =>
  page.getByRole("figure", { name: /^A sample incident/ });

test("replay shows the incident as it happened, and stopping brings it all back", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto("/");
  const window = sample(page);
  const events = window.getByRole("listitem");
  const replay = window.getByRole("button", { name: "Replay" });
  await expect(events).toHaveCount(6);
  await expect(window.getByText("Mitigated")).toBeVisible();
  const height = (await window.boundingBox())?.height;
  // From here on, time passes only when the test says so.
  await page.clock.pauseAt(Date.now() + 60_000);
  const arrives = async (count: number) => {
    await page.clock.runFor(1_300);
    await expect(events).toHaveCount(count);
  };

  await replay.click();
  await expect(events).toHaveCount(1); // Hidden ones are not in the accessibility tree.
  await expect(window.getByText("Investigating")).toBeVisible();
  await arrives(2);
  await arrives(3);
  await expect(window.getByText("Identified")).toBeVisible();
  expect((await window.boundingBox())?.height).toBe(height);

  await window.getByRole("button", { name: "Stop" }).click();
  await arrives(6);
  await expect(replay).toBeVisible();

  await replay.click();
  await expect(events).toHaveCount(1);
  for (const count of [2, 3, 4, 5, 6]) await arrives(count);
  await expect(replay).toBeVisible();
});

test("a statement in the postmortem leads to its event, also with the keyboard", async ({
  page,
}) => {
  await page.goto("/");
  const draft = page.getByRole("figure", { name: /^A postmortem draft/ });
  // The page is ready, and the card waits to be reached.
  await expect(draft.getByRole("button", { name: /^Stop/ })).toBeVisible();
  // Pressed while the draft is still being written: that ends the writing.
  await draft.getByRole("link", { name: /^kept its database/ }).focus();
  await page.keyboard.press("Enter");
  await expect(draft.getByText("All 20 are held.")).toBeVisible();
  await expect(draft.getByRole("button", { name: /^Replay/ })).toBeVisible();
  await expect(page).toHaveURL("/");
});

test("the links in the header lead to parts that the header does not cover", async ({
  page,
}) => {
  await page.goto("/");
  const header = await page.getByRole("banner").boundingBox();
  for (const [link, heading] of [
    ["How it works", "The record is written while you work"],
    ["Agents", "Connect your agent with one command"],
    ["Questions", "Before you sign up"],
  ]) {
    await page
      .getByRole("navigation", { name: "Page", exact: true })
      .getByRole("link", { name: link })
      .click();
    const title = page.getByRole("heading", { name: heading });
    await expect(title).toBeInViewport();
    expect((await title.boundingBox())?.y).toBeGreaterThan(header?.height ?? 0);
  }
});

test("a light keeps going round the first card, unless less motion is wanted", async ({
  page,
}) => {
  await page.goto("/");
  const light = page.locator(".glint");
  const way = () =>
    light.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element, "::before").offsetDistance),
    );
  await expect(light).toBeVisible();
  const before = await way();
  await expect.poll(way).not.toBe(before);
  // It lies over the card, and must not catch the pointer.
  await expect(light).toHaveCSS("pointer-events", "none");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(light).toBeHidden();
});

test("the command to connect an agent can be copied as it is", async ({
  page,
}) => {
  await page.goto("/");
  const command = page.locator("code", { hasText: "claude mcp add" });
  // As on the screen, which is what a selection copies: CSS can lose the spaces.
  await expect(command).toHaveText(
    'claude mcp add --transport http incidex <address> --header "Authorization: Bearer <token>"',
    { useInnerText: true },
  );
});

test.describe("the drawings of the agent tools", () => {
  const playing = (tile: Locator) =>
    tile.evaluate(
      (element) =>
        element
          .getAnimations({ subtree: true })
          .filter(
            (one) =>
              one instanceof CSSAnimation &&
              one.animationName.startsWith("play-") &&
              one.playState === "running",
          ).length,
    );

  test("play when pointed at, to the end, and again", async ({ page }) => {
    await page.goto("/");
    const tiles = page.locator(".tile");
    await expect(tiles).toHaveCount(6);
    for (const tile of await tiles.all()) {
      await tile.scrollIntoViewIfNeeded();
      // Hovered until it answers: the page may not be ready for the first one.
      await expect(async () => {
        await page.mouse.move(0, 0);
        await tile.hover();
        expect(await playing(tile)).toBeGreaterThan(0);
      }).toPass();
      // The pointer leaves at once: it still ends by itself.
      await page.mouse.move(0, 0);
      expect(await playing(tile)).toBeGreaterThan(0);
      await expect.poll(() => playing(tile)).toBe(0);
      await expect(tile).not.toHaveAttribute("data-playing");
    }
    await tiles.last().hover();
    await expect.poll(() => playing(tiles.last())).toBeGreaterThan(0);
  });

  test("stay still with reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const tile = page.locator(".tile").first();
    await expect(async () => {
      await page.mouse.move(0, 0);
      await tile.hover();
      await expect(tile).toHaveAttribute("data-playing", { timeout: 500 });
    }).toPass();
    expect(await playing(tile)).toBe(0);
  });
});

test("every agent's logo loads, also for a visitor who is not logged in", async ({
  page,
}) => {
  const loaded = new Map<string, string | undefined>();
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (pathname.startsWith("/agents/"))
      loaded.set(pathname, response.headers()["content-type"]);
  });
  await page.goto("/", { waitUntil: "networkidle" });
  const logos = page
    .getByRole("region", { name: "Works with the agents you already use" })
    .getByRole("listitem");
  await expect(logos).toHaveCount(8);
  expect([...loaded.values()]).toEqual(Array(7).fill("image/svg+xml"));
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("the page is complete", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Root cause", { exact: true })).toBeVisible();
    await expect(sample(page).getByRole("listitem")).toHaveCount(6);
    await expect(
      page
        .getByRole("figure", { name: /^A postmortem draft/ })
        .getByText("Payments go through again."),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Create a workspace" }).first(),
    ).toHaveAttribute("href", "/sign-up");
  });
});

test.describe("logged in", () => {
  test.use({ storageState: sessionFile("ana") });
  test("the header and the footer lead to the workspace", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Log in" })).toHaveCount(0);
    await expect(
      page
        .getByRole("contentinfo")
        .getByRole("link", { name: "Open workspace" }),
    ).toHaveAttribute("href", "/home");
    await page
      .getByRole("banner")
      .getByRole("link", { name: "Open workspace" })
      .click();
    await expect(page).toHaveURL(`/w/${seeded().slug}`);
  });
});

test("nothing scrolls sideways, and the ring stays clear of text and buttons", async ({
  page,
}) => {
  // Everything in its final place: what still comes up as someone scrolls is not there yet.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const boxes = (inside: Locator) =>
    inside.locator("p, h1, h2, a, button, .bg-card").evaluateAll((all) =>
      all.map((one) => {
        const { left, top, right, bottom } = one.getBoundingClientRect();
        return { left, top, right, bottom, text: one.textContent ?? "" };
      }),
    );
  for (const width of [320, 390, 640, 768, 1023, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
      `sideways at ${width}`,
    ).toBe(0);
    for (const section of [
      page.locator("section").filter({ has: page.locator("h1") }),
      page.getByRole("region", { name: "Keep the next fix" }),
    ]) {
      const ring = await section
        .locator("svg[viewBox='0 0 32 32']")
        .evaluate((svg) => {
          const { left, top, width } = svg.getBoundingClientRect();
          return {
            x: left + width / 2,
            y: top + width / 2,
            unit: width / 32,
            half: getComputedStyle(svg).clipPath !== "none",
          };
        });
      for (const { left, top, right, bottom, text } of await boxes(section)) {
        // The sections clip, so what sticks out would not make the page scroll.
        expect(left, `"${text.slice(0, 40)}" at ${width}`).toBeGreaterThan(0);
        expect(right, `"${text.slice(0, 40)}" at ${width}`).toBeLessThan(width);
        // Points on the edge of the box, asked whether they are on the painted ring.
        const hit = [0, 0.25, 0.5, 0.75, 1].some((at) =>
          [top, (top + bottom) / 2, bottom].some((y) => {
            const x = left + (right - left) * at;
            const far = Math.hypot(x - ring.x, y - ring.y) / ring.unit;
            const gap = x > ring.x && y < ring.y;
            return far > 6.5 && far < 13 && !gap && !(ring.half && y < ring.y);
          }),
        );
        expect(hit, `"${text.slice(0, 40)}" on the ring at ${width}`).toBe(
          false,
        );
      }
    }
  }
});

test.describe("scrolling", () => {
  const opacity = (locator: Locator) =>
    locator.evaluate((element) => {
      let seen = 1;
      for (let at: Element | null = element; at; at = at.parentElement)
        seen *= Number(getComputedStyle(at).opacity);
      return seen;
    });

  for (const [width, height] of [
    [1440, 900],
    [1280, 640],
    [390, 844],
  ] as const) {
    test(`each moment can be read while its card is on screen, ${width}x${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      const moments = page.locator(".moment");
      await expect(moments).toHaveCount(4);
      for (const moment of await moments.all()) {
        const card = moment.getByRole("figure");
        const heading = moment.getByRole("heading", { level: 3 });
        const centre = (part: Locator) =>
          part.evaluate((element) =>
            element.scrollIntoView({ block: "center", behavior: "instant" }),
          );
        await centre(card);
        await expect.poll(() => opacity(card)).toBe(1);
        // On a phone the text is above the card, so it is looked at by itself.
        if (width < 1024) await centre(heading);
        await expect(heading).toBeInViewport({ ratio: 1 });
        await expect.poll(() => opacity(heading)).toBe(1);
      }
    });
  }

  test("nothing moves or fades with reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const parts = await page
      .locator(".rise, .moment-text, .turn, .drift")
      .all();
    expect(parts.length).toBeGreaterThan(10);
    for (const part of parts) expect(await opacity(part)).toBe(1);
    expect(
      await page.evaluate(
        () =>
          document
            .getAnimations()
            .filter(({ timeline }) => !(timeline instanceof DocumentTimeline))
            .length,
      ),
    ).toBe(0);
  });

  test("the page after this one does not scroll smoothly", async ({ page }) => {
    const behavior = () =>
      page.evaluate(
        () => getComputedStyle(document.documentElement).scrollBehavior,
      );
    await page.goto("/");
    expect(await behavior()).toBe("smooth");
    await page.getByRole("link", { name: "Log in" }).first().click();
    await page.waitForURL("**/sign-in");
    await expect.poll(behavior).toBe("auto");
  });
});

test.describe("the cards", () => {
  const CARDS = [
    /^Log lines/,
    /^Shared notes/,
    /^A postmortem draft/,
    /^An agent finds/,
  ];
  // Text that waits is there, but not to be seen: opacity, which Playwright calls visible.
  const unseen = (card: Locator) =>
    card.evaluate(
      (figure) =>
        [...figure.querySelectorAll("*")].filter(
          (one) =>
            one.textContent !== "" && getComputedStyle(one).opacity === "0",
        ).length,
    );

  test("play once when someone gets to them, without changing height", async ({
    page,
  }) => {
    await page.clock.install();
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/");
      for (const name of CARDS) {
        const card = page.getByRole("figure", { name });
        const height = async () => (await card.boundingBox())?.height ?? 0;
        const before = await height();
        // A card that the last scroll already reached may be playing, or done.
        if (name === CARDS[0]) {
          await expect.poll(() => unseen(card)).toBeGreaterThan(0);
        }
        await card.evaluate((figure) => figure.scrollIntoView());
        let change = 0;
        await expect
          .poll(
            async () => {
              await page.clock.runFor(100);
              change = Math.max(change, Math.abs((await height()) - before));
              return unseen(card);
            },
            { intervals: [0], timeout: 10_000 },
          )
          .toBe(0);
        // Not exactly 0: a card on its way up is measured with rounding errors.
        expect(change, `${name} at ${width}`).toBeLessThan(0.1);
      }
      // Seen once, a card stays complete.
      const first = page.getByRole("figure", { name: CARDS[0] });
      await first.evaluate((figure) => figure.scrollIntoView());
      await page.clock.runFor(500);
      expect(await unseen(first)).toBe(0);
    }
  });

  test("are complete from the start with reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await page.waitForTimeout(500);
    for (const name of CARDS) {
      expect(await unseen(page.getByRole("figure", { name }))).toBe(0);
    }
  });

  test("log: each event can be accepted, rejected and undone from the keyboard", async ({
    page,
  }) => {
    await page.goto("/");
    const card = page.getByRole("figure", { name: CARDS[0] });
    const status = card.getByRole("status");
    await expect(status).toHaveText("Reading the log");
    // Pressed before the card has played: that ends the reading.
    await card.getByRole("button", { name: /^Accept Deploy/ }).press("Enter");
    await expect(status).toHaveText("1 added to the timeline, 2 to decide");
    await expect(
      card.getByRole("button", { name: /^Undo Deploy/ }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(status).toHaveText("3 to decide");
    await expect(
      card.getByRole("button", { name: /^Accept Deploy/ }),
    ).toBeFocused();
    for (const about of ["Deploy", "Card payments", "No database"]) {
      await card
        .getByRole("button", { name: new RegExp(`^Reject ${about}`) })
        .click();
    }
    await expect(status).toHaveText("None kept");
    await card.getByRole("button", { name: /^Replay/ }).click();
    await expect(status).toHaveText("3 to decide");
  });

  test("notes: what someone types stays while the others type", async ({
    page,
  }) => {
    await page.goto("/");
    const card = page.getByRole("figure", { name: CARDS[1] });
    const mine = card.getByRole("textbox", { name: "Your line in the notes" });
    await expect(card.getByRole("button", { name: /^Stop/ })).toBeVisible();
    await mine.fill("Staging ");
    // Getting to the field plays the card; once it has, play it again.
    const replay = card.getByRole("button", { name: /^Replay/ });
    await replay.click();
    await expect(card.getByText("Hypothesis")).toBeVisible();
    await mine.focus();
    await page.keyboard.press("End");
    await page.keyboard.type("has the same pool", { delay: 30 });
    await expect(card.getByText("Root cause")).toBeVisible();
    await expect(mine).toHaveValue("Staging has the same pool");
    await expect(mine).toBeFocused();
  });

  test("draft: marking it as checked takes the AI label off, and back", async ({
    page,
  }) => {
    await page.goto("/");
    const card = page.getByRole("figure", { name: CARDS[2] });
    await expect(card.getByRole("status")).toHaveText("AI text to check");
    await card.getByRole("button", { name: "Mark as checked" }).press("Enter");
    await expect(card.getByRole("status")).toHaveText("Checked");
    await expect(card.locator(".ai-generated")).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect(card.getByRole("status")).toHaveText("AI text to check");
  });

  test("fix: found by other words too, and using it makes the test pass", async ({
    page,
  }) => {
    await page.goto("/");
    const card = page.getByRole("figure", { name: CARDS[3] });
    await card.getByRole("button", { name: "The error's words" }).click();
    await expect(card.getByText("Matches the words")).toBeVisible();
    await expect(card.locator("mark").first()).toBeVisible();
    // Changed twice in a row: the last one counts.
    await card.getByRole("button", { name: "Other words" }).click();
    await card.getByRole("button", { name: "The error's words" }).click();
    await card.getByRole("button", { name: "Other words" }).click();
    await expect(card.getByText("Similar in meaning")).toBeVisible();
    await expect(card.locator("mark")).toHaveCount(0);

    const use = card.getByRole("button", { name: "Used this fix" });
    await use.click();
    await expect(card.getByText("refunds.test.ts passes")).toBeVisible();
    await expect(card.getByText("Used on 2 incidents")).toBeVisible();
    await card.getByRole("button", { name: "Start again" }).click();
    await expect(card.getByText("refunds.test.ts still fails")).toBeVisible();
    // A test that is running when the search changes does not pass afterwards.
    await use.click();
    await card.getByRole("button", { name: "The error's words" }).click();
    await page.waitForTimeout(1_300);
    await expect(card.getByText("refunds.test.ts still fails")).toBeVisible();
  });
});
