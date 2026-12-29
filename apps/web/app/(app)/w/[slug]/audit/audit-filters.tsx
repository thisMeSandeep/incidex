"use client";

import { AUDIT_OUTCOMES } from "@incidex/shared";
import { ChevronDownIcon, XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { chip, chosenChip } from "@/components/chip";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  type AuditFilters,
  auditHref,
  OUTCOME_CONFIG,
} from "@/lib/audit-filters";

/** One value each. A change starts at the newest entry again. */
export function Filters({
  base,
  filters,
  agents,
  names,
}: {
  base: string;
  filters: AuditFilters;
  agents: { id: string; name: string }[];
  names: string[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (next: AuditFilters) =>
    start(() => router.replace(auditHref(base, next), { scroll: false }));
  const any = filters.agentId || filters.name || filters.outcome;
  return (
    <div
      aria-busy={pending}
      className="flex flex-wrap items-center gap-2 aria-busy:opacity-60"
    >
      <Choice
        label="Agent"
        value={filters.agentId}
        options={agents.map(({ id, name }) => ({ value: id, text: name }))}
        onChange={(agentId) => go({ ...filters, agentId })}
      />
      <Choice
        label="Call"
        value={filters.name}
        options={names.map((name) => ({ value: name, text: name }))}
        onChange={(name) => go({ ...filters, name })}
      />
      <Choice
        label="Result"
        value={filters.outcome}
        options={AUDIT_OUTCOMES.map((outcome) => ({
          value: outcome,
          text: OUTCOME_CONFIG[outcome].label,
        }))}
        onChange={(outcome) => go({ ...filters, outcome })}
      />
      {any && (
        <Button variant="ghost" size="sm" onClick={() => go({})}>
          <XIcon aria-hidden="true" />
          Clear
        </Button>
      )}
    </div>
  );
}

const ANY = "";

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value?: T;
  options: { value: T; text: string }[];
  onChange: (value: T | undefined) => void;
}) {
  const chosen =
    value && (options.find((o) => o.value === value)?.text ?? value);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${label}: ${chosen || "any"}`}
        className={`${chip} ${chosen ? chosenChip : ""}`}
      >
        <span className="max-w-48 truncate">{chosen || label}</span>
        <ChevronDownIcon aria-hidden="true" className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup
          value={value ?? ANY}
          onValueChange={(next: T | typeof ANY) => onChange(next || undefined)}
        >
          <DropdownMenuRadioItem value={ANY} closeOnClick>
            Any
          </DropdownMenuRadioItem>
          {options.map((option) => (
            <DropdownMenuRadioItem
              key={option.value}
              value={option.value}
              closeOnClick
            >
              <span className="min-w-0 truncate">{option.text}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
