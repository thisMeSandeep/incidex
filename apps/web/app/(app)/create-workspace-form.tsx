"use client";

import { useActionState, useState } from "react";
import { createWorkspaceAction } from "@/actions/workspaces";
import { FormMessage } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";
import { reachable } from "@/lib/reachable";

/** Suggests a slug from the name until the user edits the slug themselves. */
function toSlug(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/** `second`: beside an invite, where joining is the main action. */
export function CreateWorkspaceForm({ second = false }: { second?: boolean }) {
  const [state, action, pending] = useActionState(
    reachable(createWorkspaceAction),
    {},
  );
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const errors = state.fieldErrors ?? {};

  return (
    <form action={action} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm font-medium">
        Workspace name
        <input
          name="name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (!slugEdited) setSlug(toSlug(e.target.value));
          }}
          aria-invalid={Boolean(errors.name)}
          className={fieldClass}
        />
        {errors.name && (
          <span className="text-xs text-destructive-foreground">
            {errors.name}
          </span>
        )}
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        URL
        <span className="flex items-center gap-1 font-normal">
          <span className="text-muted-foreground">/w/</span>
          <input
            name="slug"
            value={slug}
            onChange={(e) => {
              setSlug(e.target.value);
              setSlugEdited(true);
            }}
            aria-invalid={Boolean(errors.slug)}
            className={`${fieldClass} flex-1`}
          />
        </span>
        {errors.slug && (
          <span className="text-xs text-destructive-foreground">
            {errors.slug}
          </span>
        )}
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        <span>
          Description{" "}
          <span className="font-normal text-muted-foreground">(optional)</span>
        </span>
        <textarea
          name="description"
          rows={2}
          defaultValue={state.values?.description}
          className={fieldClass}
        />
      </label>
      <Button
        type="submit"
        disabled={pending}
        variant={second ? "outline" : "default"}
        className="mt-1 w-full"
      >
        {pending ? "Creating…" : "Create workspace"}
      </Button>
      <FormMessage
        state={{ error: state.fieldErrors ? undefined : state.error }}
      />
    </form>
  );
}
