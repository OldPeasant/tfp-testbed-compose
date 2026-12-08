// List view: all links, newest first, 20 per page.

import type { ApiClient, LinkPage } from "../api.js";
import { h } from "../dom.js";
import { formatCount, formatDate } from "../format.js";
import { PAGE_SIZE, offsetForPage, pager } from "../paging.js";
import { createHref, listHref, statsHref } from "../router.js";
import { errorBox, loading, type View } from "./common.js";

export function listView(api: ApiClient, page: number): View {
  const el = h("section", { class: "view view-list", "aria-labelledby": "view-title" });
  el.append(h("h1", { id: "view-title" }, "Links"), loading("Loading links…"));
  // `.catch` after `.then`: a render failure (an answer of the wrong shape) also ends in the error box.
  const ready = api
    .listLinks(PAGE_SIZE, offsetForPage(page))
    .then((result) => {
      el.replaceChildren(...renderList(result, page));
    })
    .catch((err: unknown) => {
      el.replaceChildren(h("h1", { id: "view-title" }, "Links"), errorBox(err));
    });
  return { el, ready };
}

function renderList(result: LinkPage, page: number): Node[] {
  const state = pager(page, result.total);
  const heading = h(
    "div",
    { class: "view-head" },
    h("h1", { id: "view-title" }, "Links"),
    h("p", { class: "count" }, `${formatCount(result.total)} ${result.total === 1 ? "link" : "links"}`),
  );

  if (result.total === 0) {
    return [
      heading,
      h(
        "p",
        { class: "empty" },
        "No links yet. ",
        h("a", { href: createHref() }, "Create the first one"),
        ".",
      ),
    ];
  }
  if (state.outOfRange || result.items.length === 0) {
    return [
      heading,
      h(
        "p",
        { class: "empty" },
        `There is no page ${page}. `,
        h("a", { href: listHref(state.pages) }, `Go to the last page (${state.pages})`),
        ".",
      ),
    ];
  }

  const rows = result.items.map((link) =>
    h(
      "tr",
      {},
      h("td", { class: "slug" }, h("a", { href: statsHref(link.slug) }, link.slug)),
      h("td", { class: "target" }, h("span", { title: link.url }, link.url)),
      h("td", { class: "num" }, formatCount(link.hits)),
      h("td", { class: "created" }, formatDate(link.created_at)),
    ),
  );
  const table = h(
    "table",
    { class: "links" },
    h("caption", { class: "visually-hidden" }, `Links, page ${state.page} of ${state.pages}`),
    h(
      "thead",
      {},
      h(
        "tr",
        {},
        h("th", { scope: "col" }, "Short link"),
        h("th", { scope: "col" }, "Goes to"),
        h("th", { scope: "col", class: "num" }, "Hits"),
        h("th", { scope: "col", class: "created" }, "Created"),
      ),
    ),
    h("tbody", {}, rows),
  );
  return [heading, h("div", { class: "table-wrap" }, table), pagerNav(state.page, state.pages, state.previous, state.next)];
}

function pagerNav(page: number, pages: number, previous: number | null, next: number | null): HTMLElement {
  const step = (target: number | null, label: string, rel: string) =>
    target === null
      ? h("span", { class: "pager-step", "aria-disabled": "true" }, label)
      : h("a", { class: "pager-step", href: listHref(target), rel }, label);
  return h(
    "nav",
    { class: "pager", "aria-label": "Pages" },
    step(previous, "Newer", "prev"),
    h("span", { class: "pager-pos", "aria-current": "page" }, `Page ${page} of ${pages}`),
    step(next, "Older", "next"),
  );
}
