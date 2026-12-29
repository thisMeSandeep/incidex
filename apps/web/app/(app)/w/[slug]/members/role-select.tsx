"use client";

import { MEMBER_ROLES, type MemberRole } from "@incidex/shared";
import { startTransition, useActionState, useState } from "react";
import { toast } from "sonner";
import { changeMemberRoleAction } from "@/actions/members";
import { useConfirm } from "@/components/confirm";
import { SelectField } from "@/components/select-field";
import { reachable } from "@/lib/reachable";
import { ROLE_CONFIG } from "@/lib/roles";
import type { Member } from "./member-list";

const ROLES = MEMBER_ROLES.map((role) => ({
  value: role,
  label: ROLE_CONFIG[role].label,
}));

/** A role dropdown that saves as soon as another role is picked. */
export function RoleSelect({
  slug,
  member: { userId, name, role },
  isMe,
  onChanged,
}: {
  slug: string;
  member: Member;
  isMe: boolean;
  /** Before it is saved. */
  onChanged: () => void;
}) {
  // While it is being saved. Afterwards the saved role shows again: the new one, or the old one
  // after a refusal (the last admin).
  const [picked, setPicked] = useState<MemberRole>();
  const { dialog, ask } = useConfirm();
  const [state, send, pending] = useActionState(
    reachable(async (previous, data) => {
      const { ok, ...rest } = await changeMemberRoleAction(previous, data);
      if (ok) {
        const label = ROLE_CONFIG[data.get("role") as MemberRole].label;
        toast.success(`${isMe ? "You are" : `${name} is`} now: ${label}.`, {
          description:
            label === ROLE_CONFIG.viewer.label
              ? "Incidents they led and their action items are no longer assigned."
              : undefined,
        });
      }
      return rest;
    }),
    {},
  );

  async function pick(next: MemberRole) {
    if (next === role) return;
    if (
      isMe &&
      role === "admin" &&
      !(await ask({
        title: `Make yourself a ${next}?`,
        description: `You can no longer ${
          next === "viewer"
            ? "invite people, change roles, manage agents or work on incidents"
            : "invite people, change roles or delete incidents"
        }. Only another admin can make you an admin again.`,
        action: `Become a ${next}`,
      }))
    ) {
      return;
    }
    const data = new FormData();
    data.set("slug", slug);
    data.set("userId", userId);
    data.set("role", next);
    setPicked(next);
    onChanged();
    startTransition(() => send(data));
  }

  return (
    <div className="flex flex-col gap-1">
      <SelectField
        label="Role"
        value={pending && picked ? picked : role}
        disabled={pending}
        className="w-33"
        onlyPicked
        onValueChange={pick}
        options={ROLES}
      />
      {state.error && !pending && (
        <p
          role="alert"
          className="max-w-56 text-xs text-destructive-foreground"
        >
          {state.error}
        </p>
      )}
      {dialog}
    </div>
  );
}
