"use client";

// Publishing the postmortem (step 8.2): the button, and the line that says what is published. The
// server publishes the saved document, and only if it reads like the one on this page, so right
// after typing the button waits for the save by itself.
import type { PublishedPostmortem } from "@incidex/core";
import { POSTMORTEM_SECTIONS } from "@incidex/shared";
import { postmortemBody } from "@incidex/shared/postmortem-markdown";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type * as Y from "yjs";
import {
  publishPostmortemAction,
  unpublishPostmortemAction,
} from "@/actions/postmortem";
import { useConfirm } from "@/components/confirm";
import { LocalTime } from "@/components/local-time";
import { Button } from "@/components/ui/button";
import type { PublishState } from "@/lib/action-state";
import { sendAction } from "@/lib/send-action";
import { useLive } from "../live-connection";
import { useSectionStates } from "./section-states";

/** A save comes 2 s after the last change, and at the latest every 10 s. */
const TRIES = 8;
const TRY_AGAIN_MS = 2_000;

const bodyOf = (doc: Y.Doc) =>
  postmortemBody((field) => doc.getXmlFragment(field));

/** Whether the page shows something else than was published. A moment after the typing stops. */
function useChanged(published: PublishedPostmortem | null) {
  const {
    doc,
    state: { synced },
  } = useLive();
  const [changed, setChanged] = useState(false);
  const body = published?.body;
  useEffect(() => {
    // Until the text has arrived, every document looks changed.
    if (!doc || !synced || body === undefined) return;
    const compare = () => setChanged(bodyOf(doc) !== body);
    let timer: ReturnType<typeof setTimeout>;
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(compare, 400);
    };
    compare();
    doc.on("update", later);
    return () => {
      doc.off("update", later);
      clearTimeout(timer);
    };
  }, [doc, synced, body]);
  return published !== null && changed;
}

export function PublishButton({
  slug,
  incidentId,
  published,
}: {
  slug: string;
  incidentId: string;
  published: PublishedPostmortem | null;
}) {
  const { doc, state } = useLive();
  const { empty, drafting, unchecked } = useSectionStates(doc);
  const changed = useChanged(published);
  const [busy, setBusy] = useState(false);
  const { dialog, ask } = useConfirm();
  // Viewers, and a reopened incident.
  if (state.readOnly) return null;
  const nothing = !doc || empty.length === POSTMORTEM_SECTIONS.length;

  async function publish() {
    if (!doc) return;
    if (drafting.length > 0) {
      toast.error(
        "AI is still writing. Publish the postmortem when it is done.",
      );
      return;
    }
    const titles = POSTMORTEM_SECTIONS.filter(({ field }) =>
      unchecked.includes(field),
    ).map(({ title }) => title);
    const yes = await ask({
      title: published ? "Publish the changes?" : "Publish this postmortem?",
      description: `${
        titles.length > 0
          ? `Nobody has checked the AI text in: ${titles.join(", ")}. `
          : ""
      }People and agents in this workspace will find the incident by what its postmortem says. Later changes stay out of search until you publish again.`,
      action: "Publish",
      harmless: true,
    });
    if (!yes) return;
    setBusy(true);
    try {
      for (let tries = 1; ; tries++) {
        const { ok, error, notSavedYet }: PublishState = await sendAction(
          publishPostmortemAction,
          {
            slug,
            incidentId,
            version: String(published?.version ?? 0),
            // As it is now: someone may have gone on typing.
            body: bodyOf(doc),
          },
        );
        if (ok) toast.success(ok);
        else if (notSavedYet && tries < TRIES) {
          await new Promise((resolve) => setTimeout(resolve, TRY_AGAIN_MS));
          continue;
        } else toast.error(error);
        return;
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        size="sm"
        disabled={nothing || busy || (published !== null && !changed)}
        onClick={publish}
      >
        {busy
          ? "Publishing…"
          : published
            ? changed
              ? "Publish changes"
              : "Published"
            : "Publish"}
      </Button>
      {dialog}
    </>
  );
}

/** What is published, since when, and the way back. */
export function PublishedNote({
  slug,
  incidentId,
  published,
  reopened,
}: {
  slug: string;
  incidentId: string;
  published: PublishedPostmortem;
  /** The incident is open again, so what was published may no longer be how it ended. */
  reopened: boolean;
}) {
  const { state } = useLive();
  const changed = useChanged(published);
  const [busy, setBusy] = useState(false);
  const { dialog, ask } = useConfirm();

  async function unpublish() {
    const yes = await ask({
      title: "Unpublish this postmortem?",
      description:
        "Search no longer finds the incident by its postmortem. The postmortem itself stays, and you can publish it again.",
      action: "Unpublish",
    });
    if (!yes) return;
    setBusy(true);
    const { ok, error } = await sendAction(unpublishPostmortemAction, {
      slug,
      incidentId,
      version: String(published.version),
    });
    setBusy(false);
    if (ok) toast.success(ok);
    else toast.error(error);
  }

  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
      <span>
        Published <LocalTime value={published.publishedAt} /> by{" "}
        {published.publishedByName}
        {reopened ? ", before the incident was reopened" : ""}.
        {changed && " Later changes are not published."}
      </span>
      {!state.readOnly && (
        <button
          type="button"
          disabled={busy}
          onClick={unpublish}
          className="cursor-pointer underline decoration-input underline-offset-2 transition-colors duration-150 ease-quiet hover:text-foreground disabled:opacity-45 pointer-coarse:py-2"
        >
          Unpublish
        </button>
      )}
      {dialog}
    </p>
  );
}
