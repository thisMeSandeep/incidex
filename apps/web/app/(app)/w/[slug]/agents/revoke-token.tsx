"use client";

import { useActionState } from "react";
import { revokeAgentTokenAction } from "@/actions/agents";
import { FormMessage } from "@/components/action-form";
import { type Question, useConfirm } from "@/components/confirm";
import { Button } from "@/components/ui/button";
import { reachable } from "@/lib/reachable";

export function RevokeToken({
  slug,
  tokenId,
  agentName,
  label,
  createdAt,
  lastUsedAt,
}: {
  slug: string;
  tokenId: string;
  agentName: string;
  label: string | null;
  createdAt: string;
  lastUsedAt?: string;
}) {
  const [state, action, pending] = useActionState(
    reachable(revokeAgentTokenAction),
    {},
  );
  const { dialog, askBeforeSubmit } = useConfirm();
  // Built on the click, in the browser: only it knows the person's time zone.
  const question = (): Question => {
    const at = (iso: string) => new Date(iso).toLocaleString();
    return {
      title: label
        ? `Revoke the token "${label}" of ${agentName}?`
        : `Revoke this token of ${agentName}?`,
      description: `It was created ${at(createdAt)} and ${
        lastUsedAt ? `last used ${at(lastUsedAt)}` : "never used"
      }. Whatever uses it stops working at once. This can't be undone.`,
      action: "Revoke",
    };
  };
  return (
    <>
      <form
        action={action}
        className="flex flex-col gap-1"
        onSubmit={(event) => {
          askBeforeSubmit(event, question());
        }}
      >
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="tokenId" value={tokenId} />
        <Button
          type="submit"
          disabled={pending}
          variant="destructive"
          size="sm"
        >
          {pending ? "Revoking…" : "Revoke"}
          <span className="sr-only">
            {label ? ` the token "${label}"` : " this token"} of {agentName}
          </span>
        </Button>
        <FormMessage state={state} />
      </form>
      {dialog}
    </>
  );
}
