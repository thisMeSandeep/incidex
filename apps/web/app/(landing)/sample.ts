// The made-up incident that the whole landing page follows: the hero shows it live, and every
// part below shows a later moment of the same one. Keep the facts in step when you change one.
import type { IncidentStatus, TimelineEventType } from "@incidex/shared";

export interface Writer {
  /** Picks the colour of a person's avatar, as a user id does in the app. */
  id: string;
  name: string;
  type: "human" | "agent";
}

export const MAYA: Writer = { id: "maya", name: "Maya Okafor", type: "human" };
export const TOMAS: Writer = { id: "tomas", name: "Tomas Lind", type: "human" };
export const AGENT: Writer = {
  id: "agent",
  name: "Claude Code",
  type: "agent",
};

export interface SampleEvent {
  id: string;
  time: string;
  writer: Writer;
  type: TimelineEventType;
  body: string;
  /** The incident's status from this event on. */
  status: IncidentStatus;
}

export const INCIDENT = "Card payments time out at checkout";

export const EVENTS = [
  {
    id: "alert",
    time: "14:02",
    writer: MAYA,
    type: "detection",
    body: "One in five card payments times out. Started a few minutes ago.",
    status: "investigating",
  },
  {
    id: "deploy",
    time: "14:06",
    writer: AGENT,
    type: "finding",
    body: "Timeouts begin right after deploy 4f2c1e. All of them wait for a database connection.",
    status: "investigating",
  },
  {
    id: "cause",
    time: "14:14",
    writer: AGENT,
    type: "finding",
    body: "The new retry keeps its connection while it waits. All 20 are held.",
    status: "identified",
  },
  {
    id: "rollback",
    time: "14:19",
    writer: TOMAS,
    type: "action",
    body: "Rolled back 4f2c1e on every server. Payments go through again.",
    status: "mitigated",
  },
  {
    id: "told",
    time: "14:23",
    writer: MAYA,
    type: "communication",
    body: "Support and the status page know that payments are back.",
    status: "mitigated",
  },
  {
    id: "repair",
    time: "14:31",
    writer: AGENT,
    type: "action",
    body: "Pull request 812 is up: the retry gives its connection back first.",
    status: "mitigated",
  },
] as const satisfies readonly SampleEvent[];

export type SampleEventId = (typeof EVENTS)[number]["id"];
