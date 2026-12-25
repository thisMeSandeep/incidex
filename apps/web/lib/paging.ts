// Pages of a list the browser holds whole, like the incident page's: which rows are on screen,
// and how that lives in the URL. Each list has its own names there ("events-page").
import { PAGE_SIZES } from "./incident-filters";

export interface Paging {
  page: number;
  /** Rows per page. */
  rows: number;
}

/** Anyone can edit a URL: what makes no sense is dropped. */
export function readPaging(
  params: URLSearchParams,
  list: string,
  usual: number,
): Paging {
  const page = Number(params.get(`${list}-page`));
  const rows = Number(params.get(`${list}-rows`));
  return {
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    rows: PAGE_SIZES.includes(rows) ? rows : usual,
  };
}

/** `search` with this page in it. What else it holds is kept. */
export function writePaging(
  search: string,
  list: string,
  { page, rows }: Paging,
  usual: number,
): string {
  const params = new URLSearchParams(search);
  params.delete(`${list}-page`);
  params.delete(`${list}-rows`);
  if (page > 1) params.set(`${list}-page`, String(page));
  if (rows !== usual) params.set(`${list}-rows`, String(rows));
  return params.size > 0 ? `?${params}` : "";
}

/**
 * The rows of one page. Past the end is the last page: rows get deleted, and links get old.
 * `stays` are rows shown on whatever page: one with an open edit form must not go away, with what
 * was typed in it, because new rows pushed it to the next page.
 */
export function pageOf<T extends { id: string }>(
  all: T[],
  { page: asked, rows }: Paging,
  stays?: ReadonlySet<string>,
) {
  const pages = Math.max(1, Math.ceil(all.length / rows));
  const page = Math.min(asked, pages);
  const from = (page - 1) * rows;
  return {
    page,
    pages,
    items: all.filter(
      (row, i) => (i >= from && i < from + rows) || stays?.has(row.id),
    ),
  };
}
