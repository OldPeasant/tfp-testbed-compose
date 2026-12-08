// Paging of the link list: 20 links per page (testbed-spec section 2, frontend).

export const PAGE_SIZE = 20;

export function offsetForPage(page: number): number {
  return (Math.max(1, page) - 1) * PAGE_SIZE;
}

export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / PAGE_SIZE));
}

export interface Pager {
  page: number;
  pages: number;
  previous: number | null;
  next: number | null;
  /** True when the requested page is past the last one (e.g. a stale `?page=9`). */
  outOfRange: boolean;
}

export function pager(page: number, total: number): Pager {
  const pages = pageCount(total);
  return {
    page,
    pages,
    previous: page > 1 ? Math.min(page - 1, pages) : null,
    next: page < pages ? page + 1 : null,
    outOfRange: page > pages,
  };
}
