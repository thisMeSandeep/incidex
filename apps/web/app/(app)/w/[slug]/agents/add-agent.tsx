"use client";

import { AGENT_NAME_MAX } from "@incidex/shared";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { createAgentAction } from "@/actions/agents";
import { FormMessage } from "@/components/action-form";
import { Field, helpId } from "@/components/field";
import { Modal } from "@/components/modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAddForm } from "@/lib/use-add-form";

export function AddAgent({ slug }: { slug: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useAddForm(createAgentAction, () =>
    setOpen(false),
  );
  const error = state.fieldErrors?.name;
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="Add an agent"
      description="Next, you create a token for it."
      trigger={
        <Button>
          <PlusIcon aria-hidden="true" />
          Add agent
        </Button>
      }
    >
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="slug" value={slug} />
        <Field
          label="Name"
          help="Shown on everything it writes. The agent can't choose or change it."
          error={error}
        >
          {(id) => (
            <Input
              id={id}
              name="name"
              placeholder="Codex"
              maxLength={AGENT_NAME_MAX}
              autoComplete="off"
              defaultValue={state.values?.name}
              aria-invalid={Boolean(error)}
              aria-describedby={helpId(id)}
            />
          )}
        </Field>
        <div className="flex flex-wrap items-center justify-end gap-3">
          <FormMessage
            state={{ error: state.fieldErrors ? undefined : state.error }}
          />
          <Button type="submit" disabled={pending}>
            {pending ? "Adding…" : "Add agent"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
