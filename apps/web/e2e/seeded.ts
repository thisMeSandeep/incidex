import { readFileSync } from "node:fs";

/** What e2e/seed.ts made. */
export interface Seed {
  slug: string;
  incidentId: string;
  password: string;
  ana: string;
  bo: string;
  /** An open invite: the address, and the path of its link. */
  invited: string;
  invite: string;
}

export const SEED_FILE = "test-results/seed.json";
export const sessionFile = (who: "ana" | "bo") =>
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
