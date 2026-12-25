"use client";

// What is left to do, kept live (step U.5).
import { byCreatedAt, type SortOrder } from "@incidex/shared";
import { ChevronDownIcon, XIcon } from "lucide-react";
import { type ReactNode, useOptimistic, useRef, useTransition } from "react";
import { toast } from "sonner";
import {
  deleteActionItemAction,
  setActionItemDoneAction,
  updateActionItemAction,
} from "@/actions/action-items";
import { Avatar } from "@/components/avatar";
import { Card, NoMatch, Nothing } from "@/components/card";
import { Chip, ChipGroup, chip, chosenChip } from "@/components/chip";
import { EditForm, useRowEditing } from "@/components/edit-form";
import { Highlight } from "@/components/highlight";
import { LocalTime } from "@/components/local-time";
import { SearchField } from "@/components/search-field";
import { type SortColumn, SortHead, SortMenu } from "@/components/sorting";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ALL_ITEMS,
  ITEM_STATES,
  type ItemSort,
  type ItemState,
  type ItemsView,
  inItemsView,
  isOverdue,
  itemsNarrowed,
  NO_OWNER,
  readItemsView,
  sortItems,
  writeItemsView,
} from "@/lib/action-items-view";
import { toggled } from "@/lib/matches";
import { sendAction } from "@/lib/send-action";
import { useAddressState } from "@/lib/use-address-state";
import { useArrivals } from "@/lib/use-arrivals";
import { Due, useToday } from "../../due";
import {
  ActionItemFields,
  AddActionItem,
  type Owner,
} from "./action-item-forms";
import { ListProblem } from "./live-incident";
import { useTabMark, useTabRows } from "./panels";
import { RowTools } from "./row-tools";
import { useLiveRows } from "./use-live-rows";
import { usePages, useStaying } from "./use-pages";

/** An action item as JSON carries it: times as ISO strings, the due day as "2026-12-24". */
export interface ActionItemRow {
  id: string;
  title: string;
  ownerId: string | null;
  ownerName: string | null;
  dueDate: string | null;
  doneAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const readItems = (body: unknown) => (body as { items: ActionItemRow[] }).items;
const HEADING = "action-items-heading";
const PAGE_ROWS = 10;
const COLUMNS: SortColumn<ItemSort>[] = [
  {
    by: "title",
    title: "Action item",
    asc: "A to Z",
    desc: "Z to A",
    first: "asc",
  },
  { by: "owner", title: "Owner", asc: "A to Z", desc: "Z to A", first: "asc" },
  {
    by: "due",
    title: "Due",
    asc: "soonest first",
    desc: "latest first",
    first: "asc",
  },
  {
    by: "added",
    title: "Added",
    asc: "oldest first",
    desc: "newest first",
    first: "desc",
  },
];

export function LiveActionItems({
  slug,
  incidentId,
  initial,
  canEdit,
  owners,
  myUserId,
}: {
  slug: string;
  incidentId: string;
  initial: ActionItemRow[];
  canEdit: boolean;
  owners: Owner[];
  myUserId: string;
}) {
  const live = useLiveRows({
    entity: "actionItem",
    incidentId,
    url: `/api/w/${encodeURIComponent(slug)}/incidents/${encodeURIComponent(incidentId)}/action-items`,
    read: readItems,
    initial,
    order: byCreatedAt,
  });
  const list = useRef<HTMLTableSectionElement>(null);
  useArrivals(list, live.rows);
  const today = useToday();
  const items = live.rows;
  const done = items.filter((item) => item.doneAt).length;
  const overdue = items.filter((item) => isOverdue(item, today)).length;
  useTabRows("actions", items, items.length - done);
  useTabMark(
    "actions",
    overdue > 0 ? `, ${overdue} overdue` : undefined,
    "destructive",
  );

  const [view, change] = useAddressState(readItemsView, writeItemsView);
  const staying = useStaying();
  const narrowed = itemsNarrowed(view);
  const shown = sortItems(
    items.filter(
      (item) => staying.has(item.id) || inItemsView(item, view, today),
    ),
    view,
  );
  const pages = usePages(shown, {
    list: "items",
    what: "action items",
    usual: PAGE_ROWS,
    editing: staying.editing,
    headingId: HEADING,
  });
  const changeView = (next: Partial<ItemsView>) => {
    if (!("by" in next)) staying.forget();
    pages.toFirst();
    change(next);
  };
  const sort = { by: view.by, order: view.order };
  const sortBy = (by: ItemSort, order: SortOrder) => changeView({ by, order });

  return (
    <Card
      id={HEADING}
      title="Action items"
      about={
        items.length > 0 && (
          <>
            {done} of {items.length} done
            {overdue > 0 && (
              <span className="text-destructive-foreground">
                , {overdue} overdue
              </span>
            )}
          </>
        )
      }
      action={
        canEdit && (
          <AddActionItem
            slug={slug}
            incidentId={incidentId}
            owners={owners}
            onAdded={(id) => {
              if (!id) return;
              staying.keep(id);
              pages.reveal(id);
            }}
          />
        )
      }
    >
      <ListProblem live={live} what="the action items" />
      {items.length === 0 ? (
        <Nothing>
          Nothing to do yet. Work that should happen after the fix goes here,
          with an owner and a day.
        </Nothing>
      ) : (
        <>
          <Filters
            view={view}
            narrowed={narrowed}
            items={items}
            myUserId={myUserId}
            sort={<SortMenu columns={COLUMNS} sort={sort} onSort={sortBy} />}
            onChange={changeView}
          />
          {shown.length === 0 ? (
            <NoMatch
              what="action items"
              onClear={() => changeView(ALL_ITEMS)}
            />
          ) : (
            <div className="border-t">
              <Table aria-label="Action items">
                <TableHeader className="hidden @3xl:table-header-group">
                  <TableRow>
                    <TableHead className="w-0 pr-0">
                      <span className="sr-only">Done</span>
                    </TableHead>
                    {COLUMNS.map((column) => (
                      <SortHead
                        key={column.by}
                        column={column}
                        sort={sort}
                        onSort={sortBy}
                      />
                    ))}
                    {canEdit && (
                      <TableHead className="w-0">
                        <span className="sr-only">Edit or delete</span>
                      </TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody ref={list}>
                  {pages.items.map((item) => (
                    <Item
                      key={item.id}
                      slug={slug}
                      item={item}
                      search={view.q}
                      canEdit={canEdit}
                      owners={owners}
                      onKeep={staying.keep}
                      onEditing={staying.onEditing}
                      onDeleted={() => live.remove(item.id)}
                    />
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          {pages.pager}
        </>
      )}
    </Card>
  );
}

function Filters({
  view,
  narrowed,
  items,
  myUserId,
  sort,
  onChange,
}: {
  view: ItemsView;
  narrowed: boolean;
  /** All of them: whose items there are to choose from. */
  items: ActionItemRow[];
  myUserId: string;
  sort: ReactNode;
  onChange: (next: Partial<ItemsView>) => void;
}) {
  const search = useRef<HTMLInputElement>(null);
  const names = new Map<string, string>();
  for (const { ownerId, ownerName } of items) {
    if (ownerId && ownerName) names.set(ownerId, ownerName);
  }
  const people = [...names]
    .map(([id, name]) => ({
      id,
      name,
      text: id === myUserId ? `${name} (you)` : name,
    }))
    // This person first, then by name.
    .sort(
      (a, b) =>
        Number(b.id === myUserId) - Number(a.id === myUserId) ||
        a.name.localeCompare(b.name),
    );
  const owner =
    view.owner === NO_OWNER
      ? "No owner"
      : people.find(({ id }) => id === view.owner)?.text;
  return (
    <div className="flex flex-col gap-2.5 border-t px-4 py-3">
      <SearchField
        ref={search}
        label="Search the action items by title or owner"
        placeholder="Search title or owner"
        value={view.q}
        onChange={(q) => onChange({ q })}
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <ChipGroup label="State">
          {(Object.keys(ITEM_STATES) as ItemState[]).map((state) => (
            <Chip
              key={state}
              pressed={view.states.includes(state)}
              onClick={() => onChange({ states: toggled(view.states, state) })}
            >
              {ITEM_STATES[state]}
            </Chip>
          ))}
        </ChipGroup>
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`Owner: ${owner ?? (view.owner ? "someone else" : "anyone")}`}
            className={`${chip} ${view.owner ? chosenChip : ""}`}
          >
            <span className="max-w-40 truncate">{owner ?? "Owner"}</span>
            <ChevronDownIcon aria-hidden="true" className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuRadioGroup
              value={view.owner}
              onValueChange={(chosen: string) => onChange({ owner: chosen })}
            >
              <DropdownMenuRadioItem value="" closeOnClick>
                Anyone
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value={NO_OWNER} closeOnClick>
                <Avatar id={null} name={null} />
                No owner
              </DropdownMenuRadioItem>
              {people.map(({ id, name, text }) => (
                <DropdownMenuRadioItem key={id} value={id} closeOnClick>
                  <Avatar id={id} name={name} />
                  <span className="min-w-0 truncate">{text}</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        {/* On a wide page the table's headings sort. */}
        <div className="@3xl:hidden">{sort}</div>
        {narrowed && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onChange(ALL_ITEMS);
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

/** One row. On a narrow page the owner and the day are a line under the title. */
function Item({
  slug,
  item,
  search,
  canEdit,
  owners,
  onKeep,
  onEditing,
  onDeleted,
}: {
  slug: string;
  item: ActionItemRow;
  search: string;
  canEdit: boolean;
  owners: Owner[];
  onKeep: (id: string) => void;
  onEditing: (id: string, open: boolean) => void;
  onDeleted: () => void;
}) {
  const { editing, button, open, close } = useRowEditing(item.id, onEditing);
  // Checked at once, and back again if it is refused.
  const [done, setDone] = useOptimistic(item.doneAt !== null);
  const [, start] = useTransition();
  const wide = "hidden align-top @3xl:table-cell";
  if (editing) {
    return (
      <TableRow data-row={item.id}>
        <TableCell colSpan={COLUMNS.length + 2} className="whitespace-normal">
          <EditForm
            action={updateActionItemAction}
            hidden={{ slug, actionItemId: item.id }}
            values={{
              title: item.title,
              ownerId: item.ownerId ?? "",
              dueDate: item.dueDate ?? "",
            }}
            names={{
              title: "the title",
              ownerId: "the owner",
              dueDate: "the due date",
            }}
            onClose={close}
          >
            {(state, loaded) => (
              <ActionItemFields
                state={state}
                owners={owners}
                defaults={loaded}
              />
            )}
          </EditForm>
        </TableCell>
      </TableRow>
    );
  }
  return (
    <TableRow data-row={item.id}>
      <TableCell className="w-0 pr-0 align-top">
        <input
          type="checkbox"
          aria-label={`Done: ${item.title}`}
          checked={done}
          disabled={!canEdit}
          onChange={(event) => {
            // Says which, never "the other one": a second press cannot undo a teammate's.
            const next = event.target.checked;
            // It may not fit the filter any more, but does not vanish from under the pointer.
            onKeep(item.id);
            start(async () => {
              setDone(next);
              const { error } = await sendAction(setActionItemDoneAction, {
                slug,
                actionItemId: item.id,
                done: String(next),
              });
              if (error) toast.error(error, { description: item.title });
            });
          }}
          className="mt-0.5 block size-4 shrink-0 cursor-pointer accent-primary disabled:cursor-default pointer-coarse:size-5"
        />
      </TableCell>
      <TableCell className="w-full whitespace-normal align-top">
        <p
          className={`wrap-anywhere ${done ? "text-muted-foreground line-through" : "font-medium"}`}
        >
          <Highlight text={item.title} search={search} />
        </p>
        <p className="mt-0.5 flex flex-wrap gap-x-1.5 text-[13px] text-muted-foreground @3xl:hidden">
          <span className="wrap-anywhere">
            <Highlight
              text={item.ownerName ?? "No owner"}
              search={item.ownerName ? search : ""}
            />
          </span>
          {item.dueDate && (
            <>
              <span aria-hidden="true">·</span>
              <Due date={item.dueDate} done={done} />
            </>
          )}
        </p>
      </TableCell>
      <TableCell className={wide}>
        <span className="-my-0.5 flex items-center gap-2">
          <Avatar id={item.ownerId} name={item.ownerName} />
          <span
            className={`max-w-40 truncate ${item.ownerName ? "" : "text-muted-foreground"}`}
          >
            <Highlight
              text={item.ownerName ?? "No owner"}
              search={item.ownerName ? search : ""}
            />
          </span>
        </span>
      </TableCell>
      <TableCell className={wide}>
        {item.dueDate ? (
          <Due date={item.dueDate} done={done} />
        ) : (
          <span className="text-muted-foreground">No date</span>
        )}
      </TableCell>
      <TableCell className={`text-muted-foreground ${wide}`}>
        <LocalTime value={item.createdAt} />
      </TableCell>
      {canEdit && (
        <TableCell className="w-0 align-top">
          <RowTools
            about={item.title}
            editButton={button}
            onEdit={open}
            remove={{
              question: `Delete "${item.title}"?`,
              action: deleteActionItemAction,
              fields: { slug, actionItemId: item.id },
              onDone: onDeleted,
              focusId: HEADING,
            }}
          />
        </TableCell>
      )}
    </TableRow>
  );
}
