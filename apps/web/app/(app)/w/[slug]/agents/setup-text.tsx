"use client";

import { useRef } from "react";
import { CopyButton } from "@/components/copy-button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { agentSetups } from "@/lib/agent-setup";

/** What to paste into the agent's settings, for each kind of client. */
export function SetupText({
  url,
  token,
  onCopied,
}: {
  url: string;
  token: string;
  onCopied?: () => void;
}) {
  return (
    <Tabs defaultValue="json">
      <TabsList aria-label="Setup for" className="mb-3">
        {agentSetups(url, token).map(({ id, label }) => (
          <TabsTrigger key={id} value={id}>
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
      {agentSetups(url, token).map((setup) => (
        <TabsContent key={setup.id} value={setup.id}>
          <Setup {...setup} onCopied={onCopied} />
        </TabsContent>
      ))}
    </Tabs>
  );
}

function Setup({
  label,
  where,
  text,
  onCopied,
}: {
  label: string;
  where: string;
  text: string;
  onCopied?: () => void;
}) {
  const shown = useRef<HTMLPreElement>(null);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] text-pretty text-muted-foreground">{where}</p>
      <pre
        ref={shown}
        onCopy={onCopied}
        className="rounded-md bg-secondary px-3 py-2.5 font-mono text-[13px] whitespace-pre-wrap wrap-anywhere"
      >
        {text}
      </pre>
      <CopyButton
        text={text}
        shown={shown}
        label="Copy setup"
        about={`for ${label}`}
        onCopied={onCopied}
      />
    </div>
  );
}
