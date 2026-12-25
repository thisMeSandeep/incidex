// The incident list's filters live in its URL, so they survive a refresh and can be shared.
import {
  INCIDENT_SORTS,
  INCIDENT_STATUSES,
  type IncidentSort,
  type IncidentStatus,
  NO_COMMANDER,
  SEVERITIES,
  type Severity,
  type SortOrder,
} from "@incidex/shared";

export interface IncidentFilters {
  statuses: IncidentStatus[];
  severities: Severity[];
  q: string;
  /** A user id, or NO_COMMANDER. */
  commander?: string;
  /** Not given: newest first. */
  sort?: { by: IncidentSort; order: SortOrder };
  /** Rows per page, when it is not the usual number. */
  limit?: number;
}

export const PAGE_SIZES = [10, 25, 50, 100];
export const PAGE_SIZE = 25;

/** The order a column starts with: what people look for first. */
export const FIRST_ORDER: Record<IncidentSort, SortOrder> = {
  started: "desc",
  title: "asc",
  severity: "asc",
  status: "asc",
  commander: "asc",
  duration: "desc",
};
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** What the URL asks for, for the controls. Anyone can edit a URL: unknown values are dropped. */
export function readFilters(params: URLSearchParams): IncidentFilters {
  const status = params.getAll("status");
  const severity = params.getAll("severity");
  const commander = params.get("commander") ?? "";
  const by = INCIDENT_SORTS.find((sort) => sort === params.get("sort"));
  const asked = params.get("order");
  const order =
    asked === "asc" || asked === "desc" ? asked : by && FIRST_ORDER[by];
  const limit = Number(params.get("limit"));
  return {
    statuses: INCIDENT_STATUSES.filter((s) => status.includes(s)),
    severities: SEVERITIES.filter((s) => severity.includes(s)),
    q: (params.get("q") ?? "").replaceAll("\0", "").trim().slice(0, 200),
    ...((commander === NO_COMMANDER || UUID.test(commander)) && { commander }),
    ...(by &&
      order &&
      !(by === "started" && order === "desc") && { sort: { by, order } }),
    ...(limit !== PAGE_SIZE && PAGE_SIZES.includes(limit) && { limit }),
  };
}

/** The page number the URL asks for; anything that is not one is the first. */
export function readPage(params: URLSearchParams): number {
  const page = Number(params.get("page"));
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

/**
 * The page numbers to offer: the first, the last and those around this one. null is a gap. As
 * many entries on every page, so the buttons do not move while someone clicks through.
 */
export function pageNumbers(page: number, pages: number): (number | null)[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  if (page <= 4) return [1, 2, 3, 4, 5, null, pages];
  if (page >= pages - 3) {
    return [1, null, pages - 4, pages - 3, pages - 2, pages - 1, pages];
  }
  return [1, null, page - 1, page, page + 1, null, pages];
}

/** The list's URL with these filters. Other filters start at the first page, so none is given. */
export function filtersHref(
  base: string,
  { statuses, severities, q, commander, sort, limit }: IncidentFilters,
  page = 1,
) {
  const params = new URLSearchParams();
  for (const status of statuses) params.append("status", status);
  for (const severity of severities) params.append("severity", severity);
  if (q) params.set("q", q);
  if (commander) params.set("commander", commander);
  if (sort) {
    params.set("sort", sort.by);
    params.set("order", sort.order);
  }
  if (limit && limit !== PAGE_SIZE) params.set("limit", String(limit));
  if (page > 1) params.set("page", String(page));
  return params.size > 0 ? `${base}?${params}` : base;
}

/** What core's listIncidentsPage takes, from the URL: the page and its GET route both use it. */
export function listInput(params: URLSearchParams) {
  const { statuses, severities, q, commander, sort, limit } =
    readFilters(params);
  return {
    status: statuses,
    severity: severities,
    q,
    commander,
    sort: sort?.by,
    order: sort?.order,
    page: readPage(params),
    limit: limit ?? PAGE_SIZE,
  };
}
