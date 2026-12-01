import { ValidationFailed } from "@incidex/core";

// About 10,000 tokens. Coding agents cut off or refuse longer tool results.
const PART_CHARACTERS = 40_000;

interface Entries {
  timeline: unknown[];
  findings: unknown[];
  actionItems: unknown[];
}

/**
 * One incident as get_incident returns it, in parts if it is long. Whole entries only: an
 * entry is never cut, so one longer than a part gets a part of its own.
 *
 * Findings and action items come first, then the timeline from the newest event back, so
 * part 1 holds what matters most. Within a part every list is oldest first.
 *
 * Parts are cut from the current state on each call: an entry added in between can make a
 * later part repeat one, which is better than missing one.
 */
export function incidentPart(
  incident: { id: string; title: string; status: string },
  { timeline, findings, actionItems }: Entries,
  part: number,
) {
  const entries: [keyof Entries, unknown][] = [
    ...findings
      .toReversed()
      .map((e) => ["findings", e] as [keyof Entries, unknown]),
    ...actionItems
      .toReversed()
      .map((e) => ["actionItems", e] as [keyof Entries, unknown]),
    ...timeline
      .toReversed()
      .map((e) => ["timeline", e] as [keyof Entries, unknown]),
  ];

  const parts: [keyof Entries, unknown][][] = [[]];
  let room = PART_CHARACTERS - JSON.stringify(incident).length;
  for (const entry of entries) {
    const length = JSON.stringify(entry[1]).length;
    // Part 1 already holds the incident; a later part must get at least one entry.
    const hasSomething = parts.length === 1 || parts.at(-1)?.length;
    if (length > room && hasSomething) {
      parts.push([]);
      room = PART_CHARACTERS;
    }
    parts.at(-1)?.push(entry);
    room -= length;
  }

  const chosen = parts[part - 1];
  if (!chosen) {
    throw new ValidationFailed({
      part: `This incident has ${parts.length} part${parts.length === 1 ? "" : "s"}.`,
    });
  }
  const of = (name: keyof Entries) =>
    chosen
      .filter(([n]) => n === name)
      .map(([, e]) => e)
      .reverse();
  const { id, title, status } = incident;
  return {
    part,
    parts: parts.length,
    // In full once; later parts only say which incident they belong to.
    incident: part === 1 ? incident : { id, title, status },
    findings: of("findings"),
    actionItems: of("actionItems"),
    timeline: of("timeline"),
  };
}
