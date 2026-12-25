// Which members are shown: a search and the roles, and how they live in the URL.
import { MEMBER_ROLES, type MemberRole } from "@incidex/shared";
import { matches } from "./matches";

export interface MembersView {
  q: string;
  /** None chosen means any. */
  roles: MemberRole[];
}
export const ALL_MEMBERS: MembersView = { q: "", roles: [] };

export function readMembersView(params: URLSearchParams): MembersView {
  const roles = params.getAll("role");
  return {
    q: (params.get("q") ?? "").slice(0, 200),
    roles: MEMBER_ROLES.filter((role) => roles.includes(role)),
  };
}

export function writeMembersView(search: string, view: MembersView): string {
  const params = new URLSearchParams(search);
  for (const name of ["q", "role"]) params.delete(name);
  const q = view.q.trim();
  if (q) params.set("q", q);
  for (const role of view.roles) params.append("role", role);
  return params.size > 0 ? `?${params}` : "";
}

export const inMembersView = (
  member: { name: string; email: string; role: MemberRole },
  { q, roles }: MembersView,
) =>
  (roles.length === 0 || roles.includes(member.role)) &&
  matches(q, [member.name, member.email]);
