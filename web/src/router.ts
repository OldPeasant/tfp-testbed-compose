// Hash routes, so the static server needs no rewrites: `#/`, `#/?page=2`, `#/new`, `#/links/<slug>`.

export type Route =
  | { name: "list"; page: number }
  | { name: "create" }
  | { name: "stats"; slug: string }
  | { name: "not_found" };

export function parseRoute(hash: string): Route {
  const raw = hash.replace(/^#/, "");
  const [path = "", query = ""] = raw.split("?", 2);
  const clean = path === "" ? "/" : path;

  if (clean === "/") {
    const pageParam = new URLSearchParams(query).get("page");
    return { name: "list", page: parsePage(pageParam) };
  }
  if (clean === "/new") return { name: "create" };
  const match = /^\/links\/([^/]+)$/.exec(clean);
  if (match?.[1]) {
    try {
      return { name: "stats", slug: decodeURIComponent(match[1]) };
    } catch {
      return { name: "not_found" };
    }
  }
  return { name: "not_found" };
}

/** Page numbers start at 1; anything that is not a positive integer means page 1. */
export function parsePage(value: string | null): number {
  if (value === null || !/^\d+$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) && page >= 1 ? page : 1;
}

export function listHref(page = 1): string {
  return page <= 1 ? "#/" : `#/?page=${page}`;
}

export function createHref(): string {
  return "#/new";
}

export function statsHref(slug: string): string {
  return `#/links/${encodeURIComponent(slug)}`;
}
