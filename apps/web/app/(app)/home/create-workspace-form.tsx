"use client";

import { useActionState, useState } from "react";
import { createWorkspaceAction } from "@/actions/workspaces";
import {
  buttonClasses,
  FormMessage,
  inputClass,
} from "@/components/action-form";

/** Suggests a slug from the name until the user edits the slug themselves. */
function toSlug(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function CreateWorkspaceForm() {
  const [state, action, pending] = useActionState(createWorkspaceAction, {});
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const errors = state.fieldErrors ?? {};

  return (
    <form action={action} className="flex flex-col gap-3">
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
          className={inputClass}
        />
        {errors.name && (
          <span className="text-xs text-red-600">{errors.name}</span>
        )}
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        URL
        <span className="flex items-center gap-1 font-normal">
          <span className="text-zinc-500">/w/</span>
          <input
            name="slug"
            value={slug}
            onChange={(e) => {
              setSlug(e.target.value);
              setSlugEdited(true);
            }}
            aria-invalid={Boolean(errors.slug)}
            className={`${inputClass} flex-1`}
          />
        </span>
        {errors.slug && (
          <span className="text-xs text-red-600">{errors.slug}</span>
        )}
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Description{" "}
        <span className="font-normal text-zinc-500">(optional)</span>
        <textarea name="description" rows={2} className={inputClass} />
      </label>
      <button
        type="submit"
        disabled={pending}
        className={buttonClasses.primary}
      >
        {pending ? "Creating…" : "Create workspace"}
      </button>
      <FormMessage
        state={{ error: state.fieldErrors ? undefined : state.error }}
      />
    </form>
  );
}
