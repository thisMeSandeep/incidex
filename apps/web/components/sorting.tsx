"use client";

import type { SortOrder } from "@incidex/shared";
import { ArrowDownIcon, ArrowUpIcon, ChevronsUpDownIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TableHead } from "@/components/ui/table";

/** A column to sort by, and what each order means in words. */
export interface SortColumn<K extends string> {
  by: K;
  title: string;
  asc: string;
  desc: string;
  /** The order it starts with: what people look for first. */
  first: SortOrder;
}
interface Sorting<K extends string> {
  sort: { by: K; order: SortOrder };
  onSort: (by: K, order: SortOrder) => void;
}
const other = (order: SortOrder): SortOrder =>
  order === "asc" ? "desc" : "asc";

/** A table heading that sorts by its column, and the other way on the next press. */
export function SortHead<K extends string>({
  column,
  sort,
  onSort,
  className,
}: Sorting<K> & { column: SortColumn<K>; className?: string }) {
  const { by, title, first } = column;
  const order = sort.by === by ? sort.order : undefined;
  const next = order ? other(order) : first;
  const Arrow = !order
    ? ChevronsUpDownIcon
    : order === "asc"
      ? ArrowUpIcon
      : ArrowDownIcon;
  return (
    <TableHead
      aria-sort={order && (order === "asc" ? "ascending" : "descending")}
      className={className}
    >
      <button
        type="button"
        title={`Sort: ${column[next]}`}
        onClick={() => onSort(by, next)}
        className={`-mx-2 flex h-8 cursor-pointer items-center gap-1 rounded-md px-2 transition-colors duration-150 ease-quiet hover:bg-secondary ${order ? "text-link" : ""}`}
      >
        {title}
        <Arrow
          aria-hidden="true"
          className={`size-3.5 ${order ? "" : "text-faint"}`}
        />
      </button>
    </TableHead>
  );
}

/** The same choices as a menu, for a narrow page without headings to press. */
export function SortMenu<K extends string>({
  columns,
  sort,
  onSort,
}: Sorting<K> & { columns: SortColumn<K>[] }) {
  const choices = columns.flatMap(({ by, title, first, ...words }) =>
    [first, other(first)].map((order) => ({
      value: `${by} ${order}`,
      text: `${title}: ${words[order]}`,
      choose: () => onSort(by, order),
    })),
  );
  const value = `${sort.by} ${sort.order}`;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
        <ChevronsUpDownIcon aria-hidden="true" />
        {choices.find((choice) => choice.value === value)?.text}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(chosen: string) =>
            choices.find((choice) => choice.value === chosen)?.choose()
          }
        >
          {choices.map((choice) => (
            <DropdownMenuRadioItem
              key={choice.value}
              value={choice.value}
              closeOnClick
            >
              {choice.text}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
