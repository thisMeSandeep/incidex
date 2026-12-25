"use client";

import { TIMELINE_EVENT_TYPES } from "@incidex/shared";
import { ArrowDownIcon, ArrowUpIcon, XIcon } from "lucide-react";
import { useRef } from "react";
import { Chip, ChipGroup } from "@/components/chip";
import { SearchField } from "@/components/search-field";
import { Button } from "@/components/ui/button";
import { EVENT_TYPE_CONFIG, WRITER_CONFIG } from "@/lib/incident-config";
import { toggled } from "@/lib/matches";
import {
  EVERYTHING,
  isNarrowed,
  readTimelineView,
  type TimelineView,
  WRITERS,
  writeTimelineView,
} from "@/lib/timeline-view";
import { useAddressState } from "@/lib/use-address-state";

/** What of the timeline is shown, kept in the URL. */
export const useTimelineView = () =>
  useAddressState(readTimelineView, writeTimelineView);

export function TimelineToolbar({
  view,
  onChange,
}: {
  view: TimelineView;
  onChange: (next: Partial<TimelineView>) => void;
}) {
  const search = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-2.5 border-t px-4 py-3">
      <div className="flex items-center gap-2">
        <SearchField
          ref={search}
          label="Search the timeline by text or name"
          placeholder="Search text or name"
          value={view.q}
          onChange={(q) => onChange({ q })}
        />
        <Button
          variant="outline"
          aria-label={`Order: ${view.oldestFirst ? "oldest" : "newest"} first`}
          onClick={() => onChange({ oldestFirst: !view.oldestFirst })}
        >
          {view.oldestFirst ? (
            <ArrowUpIcon aria-hidden="true" />
          ) : (
            <ArrowDownIcon aria-hidden="true" />
          )}
          {view.oldestFirst ? "Oldest" : "Newest"}
          <span className="-ml-0.5 hidden @xl:inline">first</span>
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <ChipGroup label="Written by">
          {WRITERS.map((writer) => {
            const { label, icon: Icon, colour } = WRITER_CONFIG[writer];
            return (
              <Chip
                key={writer}
                pressed={view.writers.includes(writer)}
                onClick={() =>
                  onChange({ writers: toggled(view.writers, writer) })
                }
              >
                <Icon aria-hidden="true" className={`size-3.5 ${colour}`} />
                {label}
              </Chip>
            );
          })}
        </ChipGroup>
        <ChipGroup label="Type">
          {TIMELINE_EVENT_TYPES.map((type) => {
            const { label, icon: Icon, colour } = EVENT_TYPE_CONFIG[type];
            return (
              <Chip
                key={type}
                pressed={view.types.includes(type)}
                onClick={() => onChange({ types: toggled(view.types, type) })}
              >
                <Icon aria-hidden="true" className={`size-3.5 ${colour}`} />
                {label}
              </Chip>
            );
          })}
        </ChipGroup>
        {isNarrowed(view) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onChange(EVERYTHING);
              search.current?.focus();
            }}
          >
            <XIcon aria-hidden="true" />
            Clear
          </Button>
        )}
      </div>
    </div>
  );
}
