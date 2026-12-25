// The solutions list's view lives in its URL, like the incident list's (incident-filters.ts).
import {
  SOLUTION_SORTS,
  SOLUTION_TAG_MAX,
  type SolutionSort,
  type SortOrder,
} from "@incidex/shared";
import { PAGE_SIZE, PAGE_SIZES, readPage } from "./incident-filters";
import { WRITERS, type Writer } from "./timeline-view";

export interface SolutionFilters {
  q: string;
  /** Any of these; none means any. */
  tags: string[];
  writers: Writer[];
  /** Not given: newest first. */
  sort?: { by: SolutionSort; order: SortOrder };
  /** Rows per page, when it is not the usual number. */
  limit?: number;
}

export const NO_FILTERS = { q: "", tags: [], writers: [] };

/** The order a column starts with: what people look for first. */
export const FIRST_ORDER: Record<SolutionSort, SortOrder> = {
  created: "desc",
  title: "asc",
  incident: "asc",
  used: "desc",
  author: "asc",
};

/** Anyone can edit a URL: what makes no sense is dropped. */
export function readSolutionFilters(params: URLSearchParams): SolutionFilters {
  const writers = params.getAll("by");
  const by = SOLUTION_SORTS.find((sort) => sort === params.get("sort"));
  const asked = params.get("order");
  const order =
    asked === "asc" || asked === "desc" ? asked : by && FIRST_ORDER[by];
  const limit = Number(params.get("limit"));
  const tags = params
    .getAll("tag")
    .map((tag) => tag.trim().toLowerCase())
    .filter((tag) => tag && tag.length <= SOLUTION_TAG_MAX && !/\0/.test(tag));
  return {
    q: (params.get("q") ?? "").replaceAll("\0", "").trim().slice(0, 200),
    tags: [...new Set(tags)].slice(0, 20),
    writers: WRITERS.filter((writer) => writers.includes(writer)),
    ...(by &&
      order &&
      !(by === "created" && order === "desc") && { sort: { by, order } }),
    ...(limit !== PAGE_SIZE && PAGE_SIZES.includes(limit) && { limit }),
  };
}

export function solutionsHref(
  base: string,
  { q, tags, writers, sort, limit }: SolutionFilters,
  page = 1,
): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  for (const tag of tags) params.append("tag", tag);
  for (const writer of writers) params.append("by", writer);
  if (sort) {
    params.set("sort", sort.by);
    params.set("order", sort.order);
  }
  if (limit && limit !== PAGE_SIZE) params.set("limit", String(limit));
  if (page > 1) params.set("page", String(page));
  return params.size > 0 ? `${base}?${params}` : base;
}

/** What core's listSolutionsPage takes, from the URL: the page and its GET route both use it. */
export function solutionListInput(params: URLSearchParams) {
  const { q, tags, writers, sort, limit } = readSolutionFilters(params);
  return {
    q,
    tags,
    writers,
    sort: sort?.by,
    order: sort?.order,
    page: readPage(params),
    limit: limit ?? PAGE_SIZE,
  };
}
