// App shell: header with navigation and the current view, chosen from the URL hash.

import { ApiClient } from "./api.js";
import { readConfig } from "./config.js";
import { h } from "./dom.js";
import { createHref, listHref, parseRoute, type Route } from "./router.js";
import { createView } from "./views/create.js";
import { listView } from "./views/list.js";
import { statsView } from "./views/stats.js";
import type { View } from "./views/common.js";

export function viewFor(route: Route, api: ApiClient): View {
  switch (route.name) {
    case "list":
      return listView(api, route.page);
    case "create":
      return createView(api);
    case "stats":
      return statsView(api, route.slug);
    case "not_found":
      return {
        el: h(
          "section",
          { class: "view" },
          h("h1", { id: "view-title" }, "Page not found"),
          h("p", {}, "This address does not match a page. ", h("a", { href: listHref() }, "Show all links"), "."),
        ),
        ready: Promise.resolve(),
      };
  }
}

const TITLES: Record<Route["name"], string> = {
  list: "Links",
  create: "New short link",
  stats: "Hits",
  not_found: "Page not found",
};

export interface Mounted {
  /** Renders the view for the current hash; resolves when it is filled. */
  render(): Promise<void>;
  /** Stops following hash changes. */
  unmount(): void;
}

/** Mounts the app into `root`. `config` is what `/config.js` set (`window.__APP_CONFIG__`). */
export function mount(root: HTMLElement, config: unknown, win: Window = window): Mounted {
  const nav = h(
    "nav",
    { class: "site-nav", "aria-label": "Main" },
    h("a", { href: listHref(), "data-route": "list" }, "Links"),
    h("a", { href: createHref(), "data-route": "create" }, "New short link"),
  );
  const header = h(
    "header",
    { class: "site-header" },
    h("a", { class: "wordmark", href: listHref() }, "shortlinks"),
    nav,
  );
  const main = h("main", { id: "content", tabindex: "-1" });
  root.replaceChildren(header, main);

  let api: ApiClient;
  try {
    api = new ApiClient(readConfig(config).apiBaseUrl);
  } catch (err) {
    main.replaceChildren(
      h(
        "section",
        { class: "view" },
        h("h1", {}, "Not configured"),
        h("p", { class: "notice notice-error", role: "alert" }, err instanceof Error ? err.message : String(err)),
      ),
    );
    return { render: () => Promise.resolve(), unmount: () => undefined };
  }

  const render = (): Promise<void> => {
    const route = parseRoute(win.location.hash);
    for (const link of nav.querySelectorAll<HTMLAnchorElement>("a[data-route]")) {
      if (link.dataset.route === route.name) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    win.document.title = `${TITLES[route.name]} | shortlinks`;
    const view = viewFor(route, api);
    main.replaceChildren(view.el);
    return view.ready;
  };

  // On navigation (not the first render), move focus to the new content so keyboard and
  // screen-reader users notice the page change; the initial page load keeps the browser's focus.
  const onHashChange = () => {
    void render();
    main.focus();
  };
  win.addEventListener("hashchange", onHashChange);
  void render();
  return { render, unmount: () => win.removeEventListener("hashchange", onHashChange) };
}
