"use client";

import { INCIDENT_STATUSES, SEVERITIES } from "@incidex/shared";
import { SearchIcon, XIcon } from "lucide-react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useOptimistic, useRef, useTransition } from "react";
import { STATUS_LABELS, StatusGlyph } from "@/components/incident-look";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  filtersHref,
  type IncidentFilters,
  readFilters,
} from "@/lib/incident-filters";

/** Several values per filter; none chosen means any. The URL holds them. */
export function Filters() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const inUrl = readFilters(useSearchParams());
  // Shown as pressed at once, and what the next press builds on: the URL follows only when the
  // server has answered, so a quick second press would otherwise drop the first.
  const [filters, show] = useOptimistic(inUrl);
  const [, start] = useTransition();
  const search = useRef<HTMLInputElement>(null);

  const go = (change: Partial<IncidentFilters>) => {
    // Words typed but not sent yet count too.
    const q = search.current?.value.trim() ?? "";
    const next = { ...filters, q, ...change };
    start(() => {
      show(next);
      // Replace: Back leaves the list, instead of undoing the filters one by one.
      router.replace(filtersHref(`/w/${slug}/incidents`, next), {
        scroll: false,
      });
    });
  };
  const toggle = <T,>(values: T[], value: T) =>
    values.includes(value)
      ? values.filter((v) => v !== value)
      : [...values, value];
  const any =
    filters.statuses.length > 0 || filters.severities.length > 0 || filters.q;

  return (
    <div className="flex flex-col gap-3">
      <search>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            go({});
          }}
        >
          <div className="relative flex-1">
            <SearchIcon
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            {/* A new key when the words in the URL change (Back, the sidebar's search). */}
            <Input
              key={inUrl.q}
              ref={search}
              type="search"
              placeholder="Search title and description"
              defaultValue={inUrl.q}
              aria-label="Search title and description"
              maxLength={200}
              className="w-full pl-9"
            />
          </div>
          <Button type="submit" variant="outline">
            Search
          </Button>
        </form>
      </search>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Group label="Status">
          {INCIDENT_STATUSES.map((status) => (
            <Chip
              key={status}
              pressed={filters.statuses.includes(status)}
              onClick={() => go({ statuses: toggle(filters.statuses, status) })}
            >
              <StatusGlyph status={status} />
              {STATUS_LABELS[status]}
            </Chip>
          ))}
        </Group>
        <Group label="Severity">
          {SEVERITIES.map((severity) => (
            <Chip
              key={severity}
              pressed={filters.severities.includes(severity)}
              onClick={() =>
                go({ severities: toggle(filters.severities, severity) })
              }
            >
              {severity}
            </Chip>
          ))}
        </Group>
        {any && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (search.current) search.current.value = "";
              go({ statuses: [], severities: [], q: "" });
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
      className="flex h-7.5 cursor-pointer items-center gap-1.5 rounded-full border border-input bg-card px-3 text-[13px] text-muted-foreground transition-colors duration-150 ease-quiet select-none hover:bg-secondary aria-pressed:border-muted-foreground aria-pressed:bg-secondary-hover aria-pressed:font-medium aria-pressed:text-foreground pointer-coarse:h-11"
    >
      {children}
    </button>
  );
}
