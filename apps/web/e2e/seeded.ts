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
