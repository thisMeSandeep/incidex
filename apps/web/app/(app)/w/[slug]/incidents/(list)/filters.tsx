"use client";

import { INCIDENT_STATUSES, NO_COMMANDER, SEVERITIES } from "@incidex/shared";
import { ChevronDownIcon, SearchIcon, XIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/avatar";
import { SeverityDot, StatusGlyph } from "@/components/incident-look";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { STATUS_CONFIG } from "@/lib/incident-config";
import type { IncidentFilters } from "@/lib/incident-filters";
import { useView } from "./use-view";

/** Long enough to finish a word, short enough to feel immediate. */
const TYPING_MS = 250;
const ANYONE = "";

/** Several values per filter; none chosen means any. Everything applies at once. */
export function Filters({
  people,
}: {
  people: { userId: string; name: string }[];
}) {
  const { filters, change, current } = useView();
  const [text, setText] = useState(filters.q);
  const sent = useRef(filters.q);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const search = useRef<HTMLInputElement>(null);

  // The words changed elsewhere (Back, the sidebar's search). Compared with the address bar: an
  // earlier value of our own can still arrive here while someone types on.
  // biome-ignore lint/correctness/useExhaustiveDependencies: when the words in the URL change
  useEffect(() => {
    const { q } = current();
    if (q === sent.current) return;
    sent.current = q;
    setText(q);
  }, [filters.q]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const go = (next: Partial<IncidentFilters>) => {
    clearTimeout(timer.current);
    // Words typed a moment ago count too.
    const q = next.q ?? text.trim();
    sent.current = q;
    change({ ...next, q });
  };
  const toggle = <T,>(values: T[], value: T) =>
    values.includes(value)
      ? values.filter((v) => v !== value)
      : [...values, value];

  const commander = people.find((p) => p.userId === filters.commander);
  const commanderText =
    filters.commander === NO_COMMANDER ? "Nobody" : commander?.name;
  const any =
    filters.statuses.length > 0 ||
    filters.severities.length > 0 ||
    filters.commander ||
    text;

  return (
    <div className="flex flex-col gap-3">
      <search>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            go({});
          }}
          className="relative"
        >
          <SearchIcon
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            ref={search}
            type="search"
            placeholder="Search by title, description or commander"
            value={text}
            onChange={(event) => {
              const typed = event.target.value;
              setText(typed);
              clearTimeout(timer.current);
              timer.current = setTimeout(
                () => go({ q: typed.trim() }),
                TYPING_MS,
              );
            }}
            aria-label="Search incidents by title, description or commander"
            maxLength={200}
            className="w-full pl-9"
          />
        </form>
      </search>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Group label="Status">
          {INCIDENT_STATUSES.map((status) => (
            <Chip
              key={status}
              pressed={filters.statuses.includes(status)}
              onClick={() =>
                go({ statuses: toggle(current().statuses, status) })
              }
            >
              <StatusGlyph status={status} />
              {STATUS_CONFIG[status].label}
            </Chip>
          ))}
        </Group>
        <Group label="Severity">
          {SEVERITIES.map((severity) => (
            <Chip
              key={severity}
              pressed={filters.severities.includes(severity)}
              onClick={() =>
                go({ severities: toggle(current().severities, severity) })
              }
            >
              <SeverityDot severity={severity} />
              {severity}
            </Chip>
          ))}
        </Group>
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`Commander: ${commanderText ?? "anyone"}`}
            className={`${chip} ${filters.commander ? chosen : ""}`}
          >
            <span className="max-w-40 truncate">
              {commanderText ?? "Commander"}
            </span>
            <ChevronDownIcon aria-hidden="true" className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuRadioGroup
              value={filters.commander ?? ANYONE}
              onValueChange={(value: string) =>
                go({ commander: value || undefined })
              }
            >
              <DropdownMenuRadioItem value={ANYONE} closeOnClick>
                Anyone
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value={NO_COMMANDER} closeOnClick>
                <Avatar id={null} name={null} />
                Nobody
              </DropdownMenuRadioItem>
              {people.map(({ userId, name }) => (
                <DropdownMenuRadioItem key={userId} value={userId} closeOnClick>
                  <Avatar id={userId} name={name} />
                  <span className="min-w-0 truncate">{name}</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        {any && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setText("");
              go({ statuses: [], severities: [], commander: undefined, q: "" });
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

const chip =
  "flex h-7.5 cursor-pointer items-center gap-1.5 rounded-full border border-input bg-card px-3 text-[13px] text-muted-foreground transition-colors duration-150 ease-quiet select-none hover:bg-secondary aria-pressed:border-link aria-pressed:bg-link-tint aria-pressed:font-medium aria-pressed:text-link pointer-coarse:h-11";
const chosen =
  "border-link bg-link-tint font-medium text-link hover:bg-link-tint";

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for form fields; these are buttons
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {children}
    </div>
  );
}

function Chip({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={chip}
    >
      {children}
    </button>
  );
}
