import type { MemberRole } from "@incidex/shared";

/** What each role may do, in one sentence (the rules are in core's actor.ts). */
export const ROLE_CONFIG: Record<MemberRole, { label: string; means: string }> =
  {
    admin: {
      label: "Admin",
      means:
        "Everything a responder can do. Also invites people, changes roles, manages agents and deletes incidents.",
    },
    responder: {
      label: "Responder",
      means:
        "Opens and leads incidents, and writes in them: timeline, findings, action items, solutions and postmortems.",
    },
    viewer: {
      label: "Viewer",
      means: "Reads everything and changes nothing. Can't be given work.",
    },
  };
