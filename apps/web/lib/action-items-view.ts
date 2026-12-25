// Which action items are shown and in what order, and how that lives in the URL.
import type { SortOrder } from "@incidex/shared";
import { matches } from "./matches";

export const ITEM_STATES = { open: "Open", overdue: "Overdue", done: "Done" };
export type ItemState = keyof typeof ITEM_STATES;
const STATES = Object.keys(ITEM_STATES) as ItemState[];

const SORTS = ["title", "owner", "due", "added"] as const;
export type ItemSort = (typeof SORTS)[number];

/** The owner filter's value for items nobody owns. Not an id anyone can have. */
export const NO_OWNER = "nobody";

export interface ItemsView {
  q: string;
  /** None chosen means any. An overdue item is an open one too. */
  states: ItemState[];
  /** A user id, NO_OWNER, or "" for anyone. */
  owner: string;
  by: ItemSort;
  order: SortOrder;
}
export const ALL_ITEMS = { q: "", states: [] as ItemState[], owner: "" };

/** Anyone can edit a URL: unknown values are dropped. */
export function readItemsView(params: URLSearchParams): ItemsView {
  const states = params.getAll("items-state");
  const [by, order] = (params.get("items-sort") ?? "").split(".");
  const known = SORTS.find((sort) => sort === by);
  return {
    q: (params.get("items-q") ?? "").slice(0, 200),
    states: STATES.filter((state) => states.includes(state)),
    owner: params.get("items-owner") ?? "",
    by: known ?? "due",
    order: known && order === "desc" ? "desc" : "asc",
  };
}

/** `search` with this view in it. What else it holds is kept. */
export function writeItemsView(search: string, view: ItemsView): string {
  const params = new URLSearchParams(search);
  for (const name of ["q", "state", "owner", "sort"]) {
    params.delete(`items-${name}`);
  }
  const q = view.q.trim();
  if (q) params.set("items-q", q);
  for (const state of view.states) params.append("items-state", state);
  if (view.owner) params.set("items-owner", view.owner);
  if (view.by !== "due" || view.order !== "asc") {
    params.set("items-sort", `${view.by}.${view.order}`);
  }
  return params.size > 0 ? `?${params}` : "";
}

export const itemsNarrowed = ({ q, states, owner }: ItemsView) =>
  q.trim() !== "" || states.length > 0 || owner !== "";

interface Item {
  id: string;
  title: string;
  ownerId: string | null;
  ownerName: string | null;
  dueDate: string | null;
  doneAt: string | null;
  createdAt: string;
}

/** `today` as "2026-12-24"; unknown on the server. Days in this form sort as text. */
export const isOverdue = (item: Item, today: string | undefined) =>
  !item.doneAt && !!item.dueDate && !!today && item.dueDate < today;

export function inItemsView(
  item: Item,
  { q, states, owner }: ItemsView,
  today: string | undefined,
): boolean {
  if (owner && (item.ownerId ?? NO_OWNER) !== owner) return false;
  const is: Record<ItemState, boolean> = {
    open: !item.doneAt,
    overdue: isOverdue(item, today),
    done: Boolean(item.doneAt),
  };
  if (states.length > 0 && !states.some((state) => is[state])) return false;
  return matches(q, [item.title, item.ownerName]);
}

/** In the order asked for. Items without a day or an owner come last either way. */
export function sortItems<T extends Item>(
  items: T[],
  { by, order }: Pick<ItemsView, "by" | "order">,
): T[] {
  const key = (item: Item) =>
    ({
      title: item.title,
      owner: item.ownerName,
      due: item.dueDate,
      added: item.createdAt,
    })[by];
  const sign = order === "asc" ? 1 : -1;
  return [...items].sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    if (x === null || y === null) {
      if (x !== y) return x === null ? 1 : -1;
    } else {
      const compared = x.localeCompare(y, "en", {
        numeric: true,
        sensitivity: "base",
      });
      if (compared !== 0) return compared * sign;
    }
    // Equal ones as they were added; ids sort by creation.
    return a.id < b.id ? -1 : 1;
  });
}
