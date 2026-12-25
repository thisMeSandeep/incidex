"use client";

import { MEMBER_ROLES, type MemberRole } from "@incidex/shared";
import { useRef, useState } from "react";
import { leaveWorkspaceAction, removeMemberAction } from "@/actions/members";
import { ActionForm } from "@/components/action-form";
import { Avatar } from "@/components/avatar";
import { NoMatch } from "@/components/card";
import { Chip, ChipGroup } from "@/components/chip";
import { Highlight } from "@/components/highlight";
import { SearchField } from "@/components/search-field";
import { toggled } from "@/lib/matches";
import {
  ALL_MEMBERS,
  inMembersView,
  type MembersView,
  readMembersView,
  writeMembersView,
} from "@/lib/members-view";
import { ROLE_CONFIG } from "@/lib/roles";
import { useAddressState } from "@/lib/use-address-state";
import { RoleSelect } from "./role-select";

export interface Member {
  userId: string;
  name: string;
  email: string;
  role: MemberRole;
}

export function MemberList({
  slug,
  meId,
  isAdmin,
  members,
}: {
  slug: string;
  meId: string;
  isAdmin: boolean;
  members: Member[];
}) {
  const [view, setView] = useAddressState(readMembersView, writeMembersView);
  // Someone given another role stays in sight, though the filter would now hide them.
  const [staying, setStaying] = useState<string[]>([]);
  const search = useRef<HTMLInputElement>(null);
  const change = (next: Partial<MembersView>) => {
    setStaying([]);
    setView(next);
  };
  const shown = members.filter(
    (member) => inMembersView(member, view) || staying.includes(member.userId),
  );
  const count = (role: MemberRole) =>
    members.filter((member) => member.role === role).length;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-60 flex-1">
          <SearchField
            ref={search}
            label="Search members"
            placeholder="Search by name or email"
            value={view.q}
            onChange={(q) => change({ q })}
          />
        </div>
        <ChipGroup label="Role">
          {MEMBER_ROLES.map((role) => (
            <Chip
              key={role}
              pressed={view.roles.includes(role)}
              onClick={() => change({ roles: toggled(view.roles, role) })}
            >
              {ROLE_CONFIG[role].label}
              <span className="font-normal tabular-nums">{count(role)}</span>
            </Chip>
          ))}
        </ChipGroup>
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">
        {shown.length === 0 ? (
          <div className="-mt-px">
            <NoMatch
              what="members"
              onClear={() => {
                change(ALL_MEMBERS);
                search.current?.focus();
              }}
            />
          </div>
        ) : (
          <ul aria-label="Members" className="divide-y divide-border">
            {shown.map((member) => {
              const isMe = member.userId === meId;
              return (
                <li
                  key={member.userId}
                  className="flex flex-wrap items-center gap-x-3 gap-y-2.5 px-4 py-3 text-sm"
                >
                  <div className="flex min-w-0 flex-[1_1_16rem] items-center gap-3">
                    <Avatar id={member.userId} name={member.name} />
                    <div className="min-w-0">
                      <p className="font-medium wrap-anywhere">
                        <Highlight text={member.name} search={view.q} />
                        {isMe && (
                          <span className="font-normal text-muted-foreground">
                            {" "}
                            (you)
                          </span>
                        )}
                      </p>
                      <p className="text-[13px] wrap-anywhere text-muted-foreground">
                        <Highlight text={member.email} search={view.q} />
                      </p>
                    </div>
                  </div>
                  {isAdmin ? (
                    <RoleSelect
                      slug={slug}
                      member={member}
                      isMe={isMe}
                      onChanged={() =>
                        setStaying((all) => [...all, member.userId])
                      }
                    />
                  ) : (
                    <span>{ROLE_CONFIG[member.role].label}</span>
                  )}
                  {isAdmin && !isMe && (
                    <ActionForm
                      action={removeMemberAction}
                      hidden={{ slug, userId: member.userId }}
                      label="Remove"
                      about={member.name}
                      variant="danger"
                      confirm={{
                        title: `Remove ${member.name} from this workspace?`,
                        description:
                          "They lose access to its incidents at once, and what they lead or have to do is no longer assigned. You can invite them again.",
                      }}
                    />
                  )}
                  {isMe && (
                    <ActionForm
                      action={leaveWorkspaceAction}
                      hidden={{ slug }}
                      label="Leave"
                      about="this workspace"
                      variant="secondary"
                      confirm={{
                        title: "Leave this workspace?",
                        description:
                          "You lose access to its incidents, and what you lead or have to do is no longer assigned. An admin can invite you again.",
                      }}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
