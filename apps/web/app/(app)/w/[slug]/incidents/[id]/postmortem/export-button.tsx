"use client";

// Saves the postmortem as a Markdown file (step 8.2). Made in the browser, from the shared
// document this page holds: the file has what is on the page, also the words typed a second ago
// or while offline.
import { POSTMORTEM_SECTIONS } from "@incidex/shared";
import {
  type PostmortemFacts,
  postmortemFileName,
  postmortemMarkdown,
} from "@incidex/shared/postmortem-markdown";
import { DownloadIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useLive } from "../live-connection";
import { useSectionStates } from "./section-states";

export function ExportButton({ facts }: { facts: PostmortemFacts }) {
  const { doc } = useLive();
  const { empty, drafting } = useSectionStates(doc);
  // Also while the text is still loading.
  const nothing = !doc || empty.length === POSTMORTEM_SECTIONS.length;

  function save() {
    if (!doc) return;
    if (drafting.length > 0) {
      toast.error(
        "AI is still writing. Export the postmortem when it is done.",
      );
      return;
    }
    const markdown = postmortemMarkdown(facts, (field) =>
      doc.getXmlFragment(field),
    );
    const url = URL.createObjectURL(
      new Blob([markdown], { type: "text/markdown;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = postmortemFileName(facts.title, facts.startedAt);
    link.click();
    // Later: Safari reads it after the click has returned.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  return (
    <Button variant="outline" size="sm" disabled={nothing} onClick={save}>
      <DownloadIcon aria-hidden="true" />
      Download .md
    </Button>
  );
}
