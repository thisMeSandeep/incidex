"use client";

import { ChevronDownIcon } from "lucide-react";
import { useState } from "react";
import { chip, chosenChip } from "@/components/chip";
import { Highlight } from "@/components/highlight";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { matches } from "@/lib/matches";

/** Shows solutions with any of the chosen tags. Stays open, so several can be picked. */
export function TagFilter({
  tags,
  chosen,
  onToggle,
}: {
  /** The most used first. */
  tags: { tag: string; count: number }[];
  chosen: string[];
  onToggle: (tag: string) => void;
}) {
  const [search, setSearch] = useState("");
  // One from an old link may no longer be in use; it must still be possible to take it out.
  const gone = chosen
    .filter((tag) => !tags.some((one) => one.tag === tag))
    .map((tag) => ({ tag, count: 0 }));
  const all = [...gone, ...tags];
  if (all.length === 0) return null;
  const found = all.filter(({ tag }) => matches(search, [tag]));
  return (
    <Popover onOpenChange={(open) => open && setSearch("")}>
      <PopoverTrigger
        aria-label={`Tags: ${chosen.join(", ") || "any"}`}
        className={`${chip} ${chosen.length > 0 ? chosenChip : ""}`}
      >
        <span className="max-w-48 truncate">
          {chosen.length === 0
            ? "Tags"
            : chosen.length === 1
              ? chosen[0]
              : `${chosen[0]} and ${chosen.length - 1} more`}
        </span>
        <ChevronDownIcon aria-hidden="true" className="size-4" />
      </PopoverTrigger>
      <PopoverContent align="start">
        <PopoverTitle className="mb-2 font-medium">With any of</PopoverTitle>
        <Command shouldFilter={false} label="Tags">
          <CommandInput
            value={search}
            onValueChange={setSearch}
            placeholder="Search tags"
          />
          <CommandList className="mt-2">
            <CommandEmpty>No such tag.</CommandEmpty>
            {found.map(({ tag, count }) => (
              <CommandItem
                key={tag}
                value={tag}
                data-checked={chosen.includes(tag)}
                onSelect={() => onToggle(tag)}
              >
                <span className="min-w-0 wrap-anywhere">
                  <Highlight text={tag} search={search} />
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {count}
                </span>
                {chosen.includes(tag) && (
                  <span className="sr-only">, chosen</span>
                )}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
