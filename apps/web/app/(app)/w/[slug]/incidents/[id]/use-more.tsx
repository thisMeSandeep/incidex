"use client";

import { ChevronDownIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/** The first rows of a list that is usually short, and a button for the next ones. */
export function useMore<T>(rows: T[], step: number, what: string) {
  const [shown, setShown] = useState(step);
  const left = rows.length - shown;
  return {
    items: rows.slice(0, shown),
    more: rows.length > step && (
      <div className="border-t p-2">
        {/* At the end it stays, the other way round: the keyboard keeps its place. */}
        <Button
          variant="ghost"
          size="sm"
          className="w-full"
          onClick={() => setShown(left > 0 ? shown + step : step)}
        >
          <ChevronDownIcon
            aria-hidden="true"
            className={left > 0 ? undefined : "rotate-180"}
          />
          {left > 0 ? `Show ${Math.min(step, left)} more` : "Show fewer"}
          <span className="sr-only"> {what}</span>
        </Button>
      </div>
    ),
  };
}
