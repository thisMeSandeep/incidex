import { readFileSync } from "node:fs";
import { expect, type Locator, type Page } from "@playwright/test";

/** What e2e/seed.ts made. */
export interface Seed {
  slug: string;
  incidentId: string;
  password: string;
  ana: string;
  bo: string;
  /** In two workspaces: admin of the first, viewer of the second. */
  dee: string;
  deesWorkspaces: { slug: string; name: string }[];
  /** In no workspace, with an invite to the main one. */
  cleo: string;
  /** Admin and responder in the busy workspace (`busy` is its slug). */
  fay: string;
  gus: string;
  busy: string;
  /** Admin, responder and viewer in the workspace `shared`. */
  hana: string;
  ivo: string;
  jo: string;
  shared: string;
  /** Admin of a workspace with 62 incidents. */
  kim: string;
  long: string;
  /** Its incidents: one with everything on it, one with nothing. */
  worked: string;
  fresh: string;
  /** Resolved, with a postmortem: one with events and a suggestion, one without events. */
  written: string;
  bare: string;
  /** One for a test to delete. */
  doomed: string;
  /** Two that an agent asks to resolve (step 7.1). */
  asked: string[];
  /** A solution in the same workspace, recorded on no incident. */
  poolFix: string;
  /** Admin and viewer in the workspace `crew`: solutions, members and agents (step U.8). */
  lea: string;
  oz: string;
  crew: string;
  /** Its solution for a test to edit, and one to delete. */
  edited: string;
  removed: string;
  /** An open invite: the address, and the path of its link. */
  invited: string;
  invite: string;
}

export const SEED_FILE = "test-results/seed.json";
export const PEOPLE = [
  "ana",
  "bo",
  "dee",
  "cleo",
  "fay",
  "gus",
  "hana",
  "ivo",
  "jo",
  "kim",
  "lea",
  "oz",
] as const;
export const sessionFile = (who: (typeof PEOPLE)[number]) =>
  `test-results/session-${who}.json`;

export function seeded() {
  const seed: Seed = JSON.parse(readFileSync(SEED_FILE, "utf8"));
  const workspace = `/w/${seed.slug}`;
  return {
    ...seed,
    members: `${workspace}/members`,
    incident: `${workspace}/incidents/${seed.incidentId}`,
  };
}

/** Past the skeleton: a page is only itself once its data is there. */
export const loaded = (page: Page) =>
  expect(page.getByText("Loading…")).toHaveCount(0);

/** Opens a dropdown (components/select-field.tsx) and picks an option by its text. */
export async function pick(dropdown: Locator, option: string) {
  await dropdown.click();
  await dropdown
    .page()
    .getByRole("option", { name: option, exact: true })
    .click();
}

/** A part of the incident page. Its name can go on: "Timeline 30, an event is not sent yet". */
export const incidentTab = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Parts of the incident" })
    .getByRole("link", { name: new RegExp(`^${name}`) });

/** An open modal, by its title. */
export const modal = (page: Page, title: string | RegExp) =>
  page.getByRole("dialog", { name: title });

/** Adds a timeline event through its modal. */
export async function addEvent(page: Page, text: string) {
  await page.getByRole("button", { name: "Add event" }).click();
  const form = modal(page, "Add an event");
  await form.getByLabel("What happened").fill(text);
  await form.getByRole("button", { name: "Add event" }).click();
  await expect(form).toBeHidden();
}
