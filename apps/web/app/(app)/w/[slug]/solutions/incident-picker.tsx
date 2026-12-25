"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronDownIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Highlight } from "@/components/highlight";
import { StatusGlyph } from "@/components/incident-look";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { fieldClass } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { IncidentOption } from "@/lib/incident-choices";
import { STATUS_CONFIG } from "@/lib/incident-config";
import type { IncidentsWire } from "../incidents/(list)/incident-list";

const TYPING_MS = 250;

/**
 * Which incident a solution belongs to: any of the workspace, found with the incident list's own
 * search. Sent with the form as `incidentId`, "" for none.
 */
export function IncidentPicker({
  id,
  slug,
  initial,
  invalid,
  describedBy,
}: {
  id: string;
  slug: string;
  initial?: IncidentOption;
  invalid: boolean;
  describedBy?: string;
}) {
  const [chosen, setChosen] = useState(initial);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(text.trim()), TYPING_MS);
    return () => clearTimeout(timer);
  }, [text]);
  const { data, isError, refetch } = useQuery({
    queryKey: ["incident-options", slug, search],
    queryFn: async ({ signal }): Promise<IncidentsWire> => {
      const query = new URLSearchParams({ q: search, limit: "25" });
      const response = await fetch(`/api/w/${slug}/incidents?${query}`, {
        signal,
        cache: "no-store",
      });
      if (!response.ok) throw new Error(`incidents: ${response.status}`);
      return response.json();
    },
    enabled: open,
    staleTime: 10_000,
    retry: 1,
  });
  const choose = (incident: IncidentOption | undefined) => {
    setChosen(incident);
    setOpen(false);
  };
  const more = data ? data.total - data.items.length : 0;

  return (
    <>
      <input type="hidden" name="incidentId" value={chosen?.id ?? ""} />
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (next) setText("");
          setOpen(next);
        }}
      >
        <PopoverTrigger
          id={id}
          // A dropdown for a screen reader: its name is the label, its value the text in it.
          role="combobox"
          aria-expanded={open}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          className={`${fieldClass} flex min-h-9 w-full cursor-pointer items-center justify-between gap-2 py-1.5 text-left pointer-coarse:min-h-11`}
        >
          <span className="line-clamp-2 wrap-anywhere">
            {chosen?.title ?? "No incident"}
          </span>
          <ChevronDownIcon
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground"
          />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--anchor-width) min-w-72">
          <Command
            shouldFilter={false}
            label="Incidents"
            // Enter pressed at once changes nothing.
            defaultValue={chosen?.id ?? "none"}
          >
            <CommandInput
              value={text}
              onValueChange={setText}
              placeholder="Search incidents"
            />
            <CommandList className="mt-2">
              {!search && (
                <CommandItem
                  value="none"
                  data-checked={!chosen}
                  onSelect={() => choose(undefined)}
                >
                  No incident
                </CommandItem>
              )}
              {/* Older than the ones offered: still here, as the one that is chosen. */}
              {!search &&
                chosen &&
                data?.items.every((incident) => incident.id !== chosen.id) && (
                  <CommandItem
                    value={chosen.id}
                    data-checked
                    onSelect={() => choose(chosen)}
                  >
                    <span className="line-clamp-2 min-w-0 wrap-anywhere">
                      {chosen.title}
                    </span>
                  </CommandItem>
                )}
              {data?.items.map(({ id: incidentId, title, status }) => (
                <CommandItem
                  key={incidentId}
                  value={incidentId}
                  data-checked={incidentId === chosen?.id}
                  onSelect={() => choose({ id: incidentId, title })}
                >
                  <StatusGlyph status={status} />
                  <span className="sr-only">
                    {STATUS_CONFIG[status].label}:{" "}
                  </span>
                  <span className="line-clamp-2 min-w-0 wrap-anywhere">
                    <Highlight text={title} search={search} />
                  </span>
                </CommandItem>
              ))}
            </CommandList>
          </Command>
          <div role="status" className="text-[13px] text-muted-foreground">
            {isError ? (
              <div className="flex flex-wrap items-center gap-2 pt-2">
                The incidents could not be loaded.
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => refetch()}
                >
                  Try again
                </Button>
              </div>
            ) : !data ? (
              <p className="px-2 pt-2">Loading…</p>
            ) : data.total === 0 ? (
              <p className="px-2 pt-2">
                {search
                  ? "No incident matches."
                  : "There are no incidents yet."}
              </p>
            ) : (
              more > 0 && (
                <p className="px-2 pt-2">
                  {more} more. Search to find an older one.
                </p>
              )
            )}
          </div>
        </PopoverContent>
      </Popover>
    </>
  );
}
