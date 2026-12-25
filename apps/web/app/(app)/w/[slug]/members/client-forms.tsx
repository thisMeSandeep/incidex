"use client";

import { MEMBER_ROLES, type MemberRole } from "@incidex/shared";
import { startTransition, useActionState, useEffect, useRef } from "react";
import { inviteMemberAction } from "@/actions/invitations";
import { changeMemberRoleAction } from "@/actions/members";
import { FormMessage } from "@/components/action-form";
import { SelectField } from "@/components/select-field";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";

const ROLES = MEMBER_ROLES.map((role) => ({ value: role, label: role }));

export function InviteForm({ slug }: { slug: string }) {
  const [state, action, pending] = useActionState(inviteMemberAction, {});
  const errors = state.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="slug" value={slug} />
      <div className="flex flex-wrap items-start gap-2">
        <input
          name="email"
          type="email"
          placeholder="name@company.com"
          aria-label="Email"
          aria-invalid={Boolean(errors.email)}
          className={`${fieldClass} min-w-56 flex-1`}
        />
        <SelectField
          name="role"
          label="Role"
          defaultValue="responder"
          options={ROLES}
        />
        <Button type="submit" disabled={pending}>
          {pending ? "Sending…" : "Send invite"}
        </Button>
      </div>
      {errors.email && (
        <span className="text-xs text-destructive-foreground">
          {errors.email}
        </span>
      )}
      <FormMessage
        state={{ ...state, error: state.fieldErrors ? undefined : state.error }}
      />
    </form>
  );
}

/** A role dropdown that saves as soon as it changes. */
export function RoleSelect({
  slug,
  userId,
  role,
}: {
  slug: string;
  userId: string;
  role: MemberRole;
}) {
  const [state, action, pending] = useActionState(changeMemberRoleAction, {});
  const form = useRef<HTMLFormElement>(null);
  // Once answered, show the saved role again: the new one, or the old one after a refusal
  // (e.g. the last admin).
  // biome-ignore lint/correctness/useExhaustiveDependencies: when an answer arrives
  useEffect(() => form.current?.reset(), [state]);
  return (
    <form ref={form} action={action} className="flex flex-col gap-1">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="userId" value={userId} />
      <SelectField
        name="role"
        label="Role"
        defaultValue={role}
        disabled={pending}
        onlyPicked
        onValueChange={(next) => {
          if (!form.current || next === role) return;
          // Not requestSubmit(): the form's own field has the new role only after a render.
          const data = new FormData(form.current);
          data.set("role", next);
          startTransition(() => action(data));
        }}
        options={ROLES}
      />
      {state.error && (
        <span className="max-w-56 text-xs text-destructive-foreground">
          {state.error}
        </span>
      )}
    </form>
  );
}
