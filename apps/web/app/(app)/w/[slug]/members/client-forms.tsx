"use client";

import { MEMBER_ROLES, type MemberRole } from "@incidex/shared";
import { useActionState, useEffect, useRef } from "react";
import { inviteMemberAction } from "@/actions/invitations";
import { changeMemberRoleAction } from "@/actions/members";
import {
  buttonClasses,
  FormMessage,
  inputClass,
} from "@/components/action-form";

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
          className={`${inputClass} min-w-56 flex-1`}
        />
        <select
          name="role"
          defaultValue="responder"
          aria-label="Role"
          className={inputClass}
        >
          {MEMBER_ROLES.map((role) => (
            <option key={role} value={role}>
              {role}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={pending}
          className={buttonClasses.primary}
        >
          {pending ? "Sending…" : "Send invite"}
        </button>
      </div>
      {errors.email && (
        <span className="text-xs text-red-600">{errors.email}</span>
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
  // A refused change (e.g. last admin) puts the dropdown back to the saved role.
  useEffect(() => {
    if (state.error) form.current?.reset();
  }, [state]);
  return (
    <form ref={form} action={action} className="flex flex-col gap-1">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="userId" value={userId} />
      <select
        name="role"
        defaultValue={role}
        disabled={pending}
        aria-label="Role"
        onChange={() => form.current?.requestSubmit()}
        className={inputClass}
      >
        {MEMBER_ROLES.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
      </select>
      {state.error && (
        <span className="max-w-56 text-xs text-red-600">{state.error}</span>
      )}
    </form>
  );
}
