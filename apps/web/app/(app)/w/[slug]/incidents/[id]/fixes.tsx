"use client";

// The Fixes tab: what solved this incident, and apart from it what solved others like it.
import { useCallback, useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAddressState } from "@/lib/use-address-state";
import { LiveSolutions, type SolutionRow } from "./live-solutions";
import { SimilarIncidents, type SuggestionsWire } from "./similar-incidents";

const PARTS = {
  solution: "Solution",
  similar: "Similar incidents and fixes",
};
type Part = keyof typeof PARTS;

const read = (params: URLSearchParams): { part: Part } => ({
  part: params.get("fixes") === "similar" ? "similar" : "solution",
});
function write(search: string, { part }: { part: Part }) {
  const params = new URLSearchParams(search);
  if (part === "similar") params.set("fixes", part);
  else params.delete("fixes");
  return params.size > 0 ? `?${params}` : "";
}

export function Fixes({
  slug,
  incidentId,
  solutions,
  suggestions,
  canRecord,
  now,
}: {
  slug: string;
  incidentId: string;
  solutions: SolutionRow[];
  suggestions: SuggestionsWire;
  canRecord: boolean;
  /** The time as the server rendered the page. */
  now: number;
}) {
  const [{ part }, change] = useAddressState(read, write);
  const [counts, setCounts] = useState<Record<Part, number>>({
    solution: solutions.length,
    similar: suggestions.fixes.length + suggestions.incidents.length,
  });
  const count = useCallback(
    (which: Part, rows: number) =>
      setCounts((all) =>
        all[which] === rows ? all : { ...all, [which]: rows },
      ),
    [],
  );
  const onSolutions = useCallback((n: number) => count("solution", n), [count]);
  const onSimilar = useCallback((n: number) => count("similar", n), [count]);
  const ids = { slug, incidentId };
  return (
    <Tabs value={part} onValueChange={(next: Part) => change({ part: next })}>
      <TabsList aria-label="Fixes" className="mb-3">
        {(Object.keys(PARTS) as Part[]).map((name) => (
          <TabsTrigger key={name} value={name}>
            {PARTS[name]}
            {counts[name] > 0 && (
              <span className="text-[13px] font-normal text-muted-foreground tabular-nums">
                {counts[name]}
              </span>
            )}
          </TabsTrigger>
        ))}
      </TabsList>
      {/* Both stay mounted: each is live, and counts for its tab. */}
      <TabsContent value="solution" keepMounted>
        <LiveSolutions
          {...ids}
          initial={solutions}
          canRecord={canRecord}
          onCount={onSolutions}
          hint={
            counts.similar > 0 && (
              <>
                {" "}
                <button
                  type="button"
                  onClick={() => change({ part: "similar" })}
                  className="cursor-pointer text-link underline underline-offset-2"
                >
                  See what fixed similar ones
                </button>
              </>
            )
          }
        />
      </TabsContent>
      <TabsContent value="similar" keepMounted>
        <SimilarIncidents
          {...ids}
          initial={suggestions}
          canMark={canRecord}
          now={now}
          onCount={onSimilar}
        />
      </TabsContent>
    </Tabs>
  );
}
