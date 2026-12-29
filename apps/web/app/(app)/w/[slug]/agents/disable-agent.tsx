"use client";

import { useActionState } from "react";
import { disableAgentAction, enableAgentAction } from "@/actions/agents";
import { FormMessage } from "@/components/action-form";
import { useConfirm } from "@/components/confirm";
import { Button } from "@/components/ui/button";
import { reachable } from "@/lib/reachable";

/** Stops all of an agent's tokens at once, or lets them work again. */
export function DisableAgent({
  slug,
  agentId,
  agentName,
  disabled,
}: {
  slug: string;
  agentId: string;
  agentName: string;
  disabled: boolean;
}) {
  const [state, action, pending] = useActionState(
    reachable(disabled ? enableAgentAction : disableAgentAction),
    {},
  );
  const { dialog, askBeforeSubmit } = useConfirm();
  return (
    <>
      <form
        action={action}
        className="flex flex-col gap-1"
        onSubmit={(event) => {
          if (disabled) return;
          askBeforeSubmit(event, {
            title: `Disable ${agentName}?`,
            description:
              "All its tokens stop working at once. What it wrote stays, and you can enable it again: its tokens then work as before. If a token leaked, revoke it instead.",
            action: "Disable",
          });
        }}
      >
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="agentId" value={agentId} />
        <Button
          type="submit"
          disabled={pending}
          variant={disabled ? "outline" : "ghost"}
          size="sm"
        >
          {disabled ? "Enable" : "Disable"}
          <span className="sr-only"> {agentName}</span>
        </Button>
        <FormMessage state={state} />
      </form>
      {dialog}
    </>
  );
}
