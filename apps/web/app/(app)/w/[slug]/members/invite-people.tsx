"use client";

import { MEMBER_ROLES, type MemberRole } from "@incidex/shared";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { inviteMemberAction } from "@/actions/invitations";
import { FormMessage } from "@/components/action-form";
import { Field, helpId } from "@/components/field";
import { Modal } from "@/components/modal";
import { SelectField } from "@/components/select-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ROLE_CONFIG } from "@/lib/roles";
import { useAddForm } from "@/lib/use-add-form";

const ROLES = MEMBER_ROLES.map((role) => ({
  value: role,
  label: ROLE_CONFIG[role].label,
}));

export function InvitePeople({
  slug,
  workspace,
}: {
  slug: string;
  workspace: string;
}) {
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<MemberRole>("responder");
  const [state, action, pending] = useAddForm(inviteMemberAction, () =>
    setOpen(false),
  );
  const error = state.fieldErrors?.email;
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="Invite someone"
      description={`They get an email with a link to join ${workspace}. It works for 7 days.`}
      trigger={
        <Button>
          <PlusIcon aria-hidden="true" />
          Invite someone
        </Button>
      }
    >
      {/* noValidate: the message of the browser covers what was typed, ours is under it. */}
      <form action={action} noValidate className="flex flex-col gap-4">
        <input type="hidden" name="slug" value={slug} />
        <Field label="Email" error={error}>
          {(id) => (
            <Input
              id={id}
              name="email"
              type="email"
              autoComplete="off"
              placeholder="name@company.com"
              defaultValue={state.values?.email}
              aria-invalid={Boolean(error)}
            />
          )}
        </Field>
        <Field label="Role" help={ROLE_CONFIG[role].means}>
          {(id) => (
            <SelectField
              id={id}
              name="role"
              value={role}
              onValueChange={setRole}
              options={ROLES}
              describedBy={helpId(id)}
            />
          )}
        </Field>
        <div className="flex flex-wrap items-center justify-end gap-3">
          <FormMessage
            state={{ error: state.fieldErrors ? undefined : state.error }}
          />
          <Button type="submit" disabled={pending}>
            {pending ? "Sending…" : "Send invite"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
