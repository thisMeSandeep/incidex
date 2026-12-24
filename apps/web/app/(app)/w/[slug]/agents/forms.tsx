"use client";

import {
  AGENT_NAME_MAX,
  AGENT_TOKEN_SCOPES,
  type AgentTokenScope,
} from "@incidex/shared";
import { useActionState, useEffect, useState } from "react";
import {
  createAgentAction,
  createAgentTokenAction,
  revokeAgentTokenAction,
} from "@/actions/agents";
import { FormMessage } from "@/components/action-form";
import { type Question, useConfirm } from "@/components/confirm";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";
import { SCOPES } from "@/lib/agent-scopes";

export function CreateAgentForm({ slug }: { slug: string }) {
  const [state, action, pending] = useActionState(createAgentAction, {});
  const error = state.fieldErrors?.name;
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="slug" value={slug} />
      <div className="flex flex-wrap items-start gap-2">
        <input
          name="name"
          placeholder="Codex"
          aria-label="Name"
          aria-invalid={Boolean(error)}
          maxLength={AGENT_NAME_MAX}
          autoComplete="off"
          defaultValue={state.values?.name}
          className={`${fieldClass} min-w-56 flex-1`}
        />
        <Button type="submit" disabled={pending}>
          {pending ? "Adding…" : "Add agent"}
        </Button>
      </div>
      {error && (
        <span className="text-xs text-destructive-foreground">{error}</span>
      )}
      <FormMessage
        state={{ ...state, error: state.fieldErrors ? undefined : state.error }}
      />
    </form>
  );
}

/** Creates a token and shows it, once. While one is shown, another can't be created over it. */
export function CreateTokenForm({
  slug,
  agentId,
}: {
  slug: string;
  agentId: string;
}) {
  const [state, action, pending] = useActionState(createAgentTokenAction, {});
  const [hiddenId, setHiddenId] = useState<string>();
  const { created } = state;

  // Leaving the page hides it for good: Next.js keeps the state of pages you navigate away
  // from, and Back would show it again.
  const createdId = created?.id;
  useEffect(() => {
    if (createdId) return () => setHiddenId(createdId);
  }, [createdId]);

  if (created && created.id !== hiddenId) {
    return (
      <NewToken
        token={created.token}
        scope={created.scope}
        onDone={() => setHiddenId(created.id)}
      />
    );
  }
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="agentId" value={agentId} />
      {/* Nothing is preselected: access can't be changed later, so it is chosen each time. */}
      <fieldset className="flex flex-col gap-1 text-sm">
        <legend className="mb-1 font-medium">New token</legend>
        {AGENT_TOKEN_SCOPES.map((scope) => (
          <label key={scope} className="flex items-baseline gap-2">
            <input type="radio" name="scope" value={scope} required />
            <span>
              {SCOPES[scope].label}
              <span className="text-muted-foreground">
                {" "}
                · {SCOPES[scope].means}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      {state.fieldErrors?.scope && (
        <span className="text-xs text-destructive-foreground">Choose one.</span>
      )}
      <Button type="submit" disabled={pending} variant="outline" size="sm">
        {pending ? "Creating…" : "Create token"}
      </Button>
      <FormMessage
        state={{ ...state, error: state.fieldErrors ? undefined : state.error }}
      />
    </form>
  );
}

function NewToken({
  token,
  scope,
  onDone,
}: {
  token: string;
  scope: AgentTokenScope;
  onDone: () => void;
}) {
  const [copied, setCopied] = useState<"yes" | "failed">();

  // Closing or reloading the tab would lose it: let the browser ask first.
  useEffect(() => {
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(token);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  }

  return (
    <div
      role="status"
      className="flex flex-col gap-2 rounded-md border border-warning/40 bg-warning-tint p-3 text-sm"
    >
      <p className="font-medium">
        {SCOPES[scope].label}: {SCOPES[scope].means}
      </p>
      <p>
        Copy this token now and keep it like a password. It is not stored, so it
        can't be shown again. If you lose it, create another and revoke this
        one.
      </p>
      <code className="rounded bg-card px-2 py-1 break-all select-all">
        {token}
      </code>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={copy}>
          Copy
        </Button>
        <Button type="button" onClick={onDone} variant="outline" size="sm">
          I have saved it
        </Button>
        {copied === "yes" && <span>Copied.</span>}
        {copied === "failed" && (
          <span className="text-destructive-foreground">
            Couldn't copy. Click the token to select it, then copy it.
          </span>
        )}
      </div>
    </div>
  );
}

export function RevokeToken({
  slug,
  tokenId,
  agentName,
  createdAt,
  lastUsedAt,
}: {
  slug: string;
  tokenId: string;
  agentName: string;
  createdAt: string;
  lastUsedAt?: string;
}) {
  const [state, action, pending] = useActionState(revokeAgentTokenAction, {});
  const { dialog, askBeforeSubmit } = useConfirm();
  // Built on the click, in the browser: only it knows the person's time zone.
  const question = (): Question => {
    const at = (iso: string) => new Date(iso).toLocaleString();
    return {
      title: `Revoke this token of ${agentName}?`,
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
        </Button>
        <FormMessage state={state} />
      </form>
      {dialog}
    </>
  );
}
