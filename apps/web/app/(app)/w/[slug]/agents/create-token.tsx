"use client";

import {
  AGENT_TOKEN_LABEL_MAX,
  AGENT_TOKEN_SCOPES,
  type AgentTokenScope,
} from "@incidex/shared";
import { PlusIcon } from "lucide-react";
import { useActionState, useEffect, useRef, useState } from "react";
import { createAgentTokenAction } from "@/actions/agents";
import { FormMessage } from "@/components/action-form";
import { useConfirm } from "@/components/confirm";
import { CopyButton } from "@/components/copy-button";
import { Field, helpId } from "@/components/field";
import { Modal } from "@/components/modal";
import { SelectField } from "@/components/select-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AgentTokenState } from "@/lib/action-state";
import { SCOPES } from "@/lib/agent-scopes";
import { EXPIRY_CHOICES } from "@/lib/agent-tokens";
import { reachable } from "@/lib/reachable";
import { SetupText } from "./setup-text";

/** Creates a token and shows it, once. Closing before it was copied asks first. */
export function CreateToken({
  slug,
  agentId,
  agentName,
  url,
}: {
  slug: string;
  agentId: string;
  agentName: string;
  url: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<AgentTokenState, FormData>(
    reachable(createAgentTokenAction),
    {},
  );
  const [hiddenId, setHiddenId] = useState<string>();
  const [copiedId, setCopiedId] = useState<string>();
  const { dialog, ask } = useConfirm();
  const created =
    state.created && state.created.id !== hiddenId ? state.created : undefined;

  // Leaving the page hides it for good: Next.js keeps the state of pages you navigate away
  // from, and Back would show it again.
  const createdId = state.created?.id;
  useEffect(() => {
    if (createdId) return () => setHiddenId(createdId);
  }, [createdId]);

  function close() {
    setHiddenId(createdId);
    setOpen(false);
  }
  async function change(next: boolean) {
    if (next || !created || copiedId === created.id) {
      if (next) setOpen(true);
      else close();
      return;
    }
    const sure = await ask({
      title: "Close without copying the token?",
      description:
        "It is not stored, so it can't be shown again. You would have to revoke it and create another.",
      action: "Close anyway",
    });
    if (sure) close();
  }

  return (
    <Modal
      open={open}
      // Not while it is being created: the answer brings the token.
      onOpenChange={(next) => !pending && change(next)}
      wide={created !== undefined}
      title={
        created ? `Token for ${agentName}` : `Create a token for ${agentName}`
      }
      description={
        created
          ? undefined
          : "What it may do can't be changed later: for other access, create another token and revoke this one."
      }
      trigger={
        <Button variant="outline" size="sm">
          <PlusIcon aria-hidden="true" />
          Create token
          <span className="sr-only"> for {agentName}</span>
        </Button>
      }
    >
      {created ? (
        <NewToken
          token={created.token}
          scope={created.scope}
          expiresAt={created.expiresAt}
          url={url}
          onCopied={() => setCopiedId(created.id)}
          onDone={close}
        />
      ) : (
        <form action={action} className="flex flex-col gap-4">
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="agentId" value={agentId} />
          {/* Nothing is preselected: access can't be changed later, so it is chosen each time. */}
          <fieldset className="flex flex-col gap-2 text-sm">
            <legend className="mb-2 text-[13px] font-medium">
              What it may do
            </legend>
            {AGENT_TOKEN_SCOPES.map((scope) => (
              <label
                key={scope}
                className="flex cursor-pointer items-start gap-3 rounded-lg border border-input px-3.5 py-3 transition-colors duration-150 ease-quiet hover:bg-secondary has-checked:border-link has-checked:bg-link-tint"
              >
                <input
                  type="radio"
                  name="scope"
                  value={scope}
                  defaultChecked={state.values?.scope === scope}
                  required
                  className="mt-0.5 size-4 accent-link"
                />
                <span>
                  <span className="block font-medium">
                    {SCOPES[scope].label}
                  </span>
                  <span className="block text-muted-foreground first-letter:uppercase">
                    {SCOPES[scope].means}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          {state.fieldErrors?.scope && (
            <p className="text-xs text-destructive-foreground">Choose one.</p>
          )}
          <Field
            label="Label (optional)"
            help="Where it is used, to tell its tokens apart."
            error={state.fieldErrors?.label}
          >
            {(id) => (
              <Input
                id={id}
                name="label"
                placeholder="laptop"
                maxLength={AGENT_TOKEN_LABEL_MAX}
                autoComplete="off"
                defaultValue={state.values?.label}
                aria-invalid={Boolean(state.fieldErrors?.label)}
                aria-describedby={helpId(id)}
              />
            )}
          </Field>
          <Field
            label="Expires"
            help="After that the agent can't connect until it gets a new token."
            error={state.fieldErrors?.expiresInDays}
          >
            {(id) => (
              <SelectField
                id={id}
                name="expiresInDays"
                options={EXPIRY_CHOICES}
                defaultValue={state.values?.expiresInDays}
                describedBy={helpId(id)}
              />
            )}
          </Field>
          <div className="flex flex-wrap items-center justify-end gap-3">
            <FormMessage
              state={{ error: state.fieldErrors ? undefined : state.error }}
            />
            <Button type="submit" disabled={pending}>
              {pending ? "Creating…" : "Create token"}
            </Button>
          </div>
        </form>
      )}
      {dialog}
    </Modal>
  );
}

function NewToken({
  token,
  scope,
  expiresAt,
  url,
  onCopied,
  onDone,
}: {
  token: string;
  scope: AgentTokenScope;
  expiresAt: Date | null;
  url: string;
  onCopied: () => void;
  onDone: () => void;
}) {
  const shown = useRef<HTMLElement>(null);
  const top = useRef<HTMLDivElement>(null);
  // The button that had the focus is gone.
  useEffect(() => top.current?.focus(), []);
  // Closing or reloading the tab would lose it: let the browser ask first.
  useEffect(() => {
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, []);
  return (
    <div className="flex flex-col gap-5 text-sm">
      <div
        ref={top}
        tabIndex={-1}
        className="flex flex-col gap-2 rounded-lg bg-warning-tint p-3.5 outline-hidden"
      >
        <p className="font-medium text-warning-foreground">
          Copy it now: this is the only time it is shown.
        </p>
        <code
          ref={shown}
          onCopy={onCopied}
          className="rounded-md bg-card px-3 py-2 font-mono text-[13px] break-all select-all"
        >
          {token}
        </code>
        <CopyButton
          text={token}
          shown={shown}
          label="Copy token"
          about=""
          variant="default"
          onCopied={onCopied}
        />
        <p className="text-[13px] text-pretty text-warning-foreground">
          {SCOPES[scope].label}: {SCOPES[scope].means}.{" "}
          {expiresAt &&
            `It works until ${expiresAt.toLocaleDateString(undefined, { dateStyle: "medium" })}. `}
          Keep it like a password. If you lose it, revoke it and create another.
        </p>
      </div>
      <div>
        <h3 className="mb-2 font-medium">Or copy the setup with it</h3>
        <SetupText url={url} token={token} onCopied={onCopied} />
      </div>
      <Button type="button" variant="outline" onClick={onDone}>
        I have saved it
      </Button>
    </div>
  );
}
