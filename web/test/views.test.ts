import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "../src/app.js";
import { createView } from "../src/views/create.js";
import { listView } from "../src/views/list.js";
import { statsView } from "../src/views/stats.js";
import { BASE, fakeApi, json, link, week } from "./helpers.js";

const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("list view", () => {
  const fiftyLinks = (url: URL) => {
    const limit = Number(url.searchParams.get("limit"));
    const offset = Number(url.searchParams.get("offset"));
    const items = Array.from({ length: 50 }, (_, i) => link(50 - i)).slice(offset, offset + limit);
    return json(200, { items, total: 50, limit, offset });
  };

  it("shows the first 20 links with a pager", async () => {
    const { api, calls } = fakeApi(fiftyLinks);
    const view = listView(api, 1);
    await view.ready;
    expect(calls[0]?.url).toBe(`${BASE}/api/links?limit=20&offset=0`);
    const rows = view.el.querySelectorAll("tbody tr");
    expect(rows).toHaveLength(20);
    expect(text(rows[0]?.querySelector(".slug"))).toBe("seed-050");
    expect(rows[0]?.querySelector("a")?.getAttribute("href")).toBe("#/links/seed-050");
    expect(text(view.el.querySelector(".count"))).toBe("50 links");
    expect(text(view.el.querySelector(".pager-pos"))).toBe("Page 1 of 3");
    expect(view.el.querySelector('.pager [rel="prev"]')).toBeNull();
    expect(view.el.querySelector('.pager [rel="next"]')?.getAttribute("href")).toBe("#/?page=2");
  });

  it("asks for the right offset on the last page", async () => {
    const { api, calls } = fakeApi(fiftyLinks);
    const view = listView(api, 3);
    await view.ready;
    expect(calls[0]?.url).toBe(`${BASE}/api/links?limit=20&offset=40`);
    expect(view.el.querySelectorAll("tbody tr")).toHaveLength(10);
    expect(view.el.querySelector('.pager [rel="prev"]')?.getAttribute("href")).toBe("#/?page=2");
    expect(view.el.querySelector('.pager [rel="next"]')).toBeNull();
  });

  it("offers the last page when the page does not exist", async () => {
    const { api } = fakeApi(fiftyLinks);
    const view = listView(api, 9);
    await view.ready;
    expect(view.el.querySelector("table")).toBeNull();
    expect(text(view.el.querySelector(".empty"))).toContain("There is no page 9.");
    expect(view.el.querySelector(".empty a")?.getAttribute("href")).toBe("#/?page=3");
  });

  it("invites to create a link when there are none", async () => {
    const { api } = fakeApi(() => json(200, { items: [], total: 0, limit: 20, offset: 0 }));
    const view = listView(api, 1);
    await view.ready;
    expect(text(view.el.querySelector(".empty"))).toBe("No links yet. Create the first one.");
    expect(view.el.querySelector(".empty a")?.getAttribute("href")).toBe("#/new");
  });

  it("shows the API's error message", async () => {
    const { api } = fakeApi(() => json(400, { error: "invalid_paging", message: "limit must be 1-100" }));
    const view = listView(api, 1);
    await view.ready;
    expect(text(view.el.querySelector('[role="alert"]'))).toBe("limit must be 1-100");
  });

  it("puts link data in as text, not markup", async () => {
    const evil = { ...link(1), url: '<img src=x onerror="alert(1)">' };
    const { api } = fakeApi(() => json(200, { items: [evil], total: 1, limit: 20, offset: 0 }));
    const view = listView(api, 1);
    await view.ready;
    expect(view.el.querySelector("img")).toBeNull();
    expect(text(view.el.querySelector(".target"))).toBe(evil.url);
  });
});

describe("create view", () => {
  const fill = (el: HTMLElement, url: string, slug: string) => {
    el.querySelector<HTMLInputElement>("#url")!.value = url;
    el.querySelector<HTMLInputElement>("#slug")!.value = slug;
    el.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
  };

  it("creates the link and shows the new short link", async () => {
    const created = { ...link(1), slug: "my-link", short_url: `${BASE}/r/my-link`, url: "https://example.com/long" };
    const { api, calls } = fakeApi(() => json(201, created));
    const view = createView(api);
    fill(view.el, " https://example.com/long ", "my-link");
    expect(view.el.querySelector("button")?.disabled).toBe(true);
    await view.ready;
    expect(JSON.parse(calls[0]?.init?.body as string)).toEqual({ url: "https://example.com/long", slug: "my-link" });
    const short = view.el.querySelector<HTMLAnchorElement>(".created-short a");
    expect(short?.getAttribute("href")).toBe(`${BASE}/r/my-link`);
    expect(text(short)).toBe(`${BASE}/r/my-link`);
    expect(view.el.querySelector('.created-link a[href="#/links/my-link"]')).not.toBeNull();
    expect(view.el.querySelector<HTMLInputElement>("#url")?.value).toBe("");
    expect(view.el.querySelector("button")?.disabled).toBe(false);
  });

  it("leaves the slug out when it is empty", async () => {
    const { api, calls } = fakeApi(() => json(201, link(1)));
    const view = createView(api);
    fill(view.el, "https://example.com/long", "  ");
    await view.ready;
    expect(JSON.parse(calls[0]?.init?.body as string)).toEqual({ url: "https://example.com/long" });
  });

  it("shows an invalid URL error at the URL field", async () => {
    const { api } = fakeApi(() => json(400, { error: "invalid_url", message: "url must be an absolute http or https URL" }));
    const view = createView(api);
    fill(view.el, "ftp://x", "");
    await view.ready;
    const box = view.el.querySelector<HTMLElement>("#url-error");
    expect(box?.hidden).toBe(false);
    expect(text(box)).toBe("url must be an absolute http or https URL");
    expect(view.el.querySelector("#url")?.getAttribute("aria-invalid")).toBe("true");
    expect(view.el.querySelector(".created-link")).toBeNull();
    expect(view.el.querySelector<HTMLInputElement>("#url")?.value).toBe("ftp://x");
  });

  it("shows slug errors at the slug field and clears them on the next try", async () => {
    let answer = json(409, { error: "slug_taken", message: "slug is already taken" });
    const { api } = fakeApi(() => answer);
    const view = createView(api);
    fill(view.el, "https://example.com", "taken");
    await view.ready;
    expect(text(view.el.querySelector("#slug-error"))).toBe("slug is already taken");
    expect(view.el.querySelector("#slug")?.getAttribute("aria-invalid")).toBe("true");

    answer = json(201, link(2));
    fill(view.el, "https://example.com", "free-one");
    await view.ready;
    expect(view.el.querySelector<HTMLElement>("#slug-error")?.hidden).toBe(true);
    expect(view.el.querySelector("#slug")?.hasAttribute("aria-invalid")).toBe(false);
    expect(view.el.querySelector(".created-link")).not.toBeNull();
  });

  it("shows other errors above the button", async () => {
    const { api } = fakeApi(() => json(500, { error: "injected_fault" }));
    const view = createView(api);
    fill(view.el, "https://example.com", "");
    await view.ready;
    const alert = view.el.querySelector<HTMLElement>(".create-form > [role='alert']");
    expect(alert?.hidden).toBe(false);
    expect(text(alert)).toBe("injected_fault");
  });
});

describe("stats view", () => {
  const answer = (stats: object) => (url: URL) =>
    url.pathname.endsWith("/stats") ? json(200, stats) : json(200, link(5));

  it("shows total, last hit and seven bars, today last", async () => {
    const { api, calls } = fakeApi(
      answer({ slug: "seed-005", hits: 50, last_hit_at: "2026-01-01T05:49:00.000Z", hits_by_day: week([0, 2, 4, 0, 0, 1, 3]) }),
    );
    const view = statsView(api, "seed-005");
    await view.ready;
    expect(calls.map((c) => c.url).sort()).toEqual([`${BASE}/api/links/seed-005`, `${BASE}/api/links/seed-005/stats`]);
    expect(text(view.el.querySelector(".total-hits"))).toBe("50");
    expect(text(view.el.querySelector(".last-hit"))).toBe("1 Jan 2026, 05:49 UTC");
    const bars = [...view.el.querySelectorAll<HTMLElement>(".bar")];
    expect(bars).toHaveLength(7);
    expect(bars.map((b) => b.dataset.hits)).toEqual(["0", "2", "4", "0", "0", "1", "3"]);
    expect(bars[2]?.getAttribute("style")).toBe("--h: 100%");
    expect(bars[6]?.classList.contains("bar-today")).toBe(true);
    expect(text(bars[6]?.querySelector(".bar-weekday"))).toBe("Today");
    expect(text(view.el.querySelector("figcaption"))).toBe("Last 7 days (UTC): 10 hits");
    expect(view.el.querySelector(".stats-target a")?.getAttribute("href")).toBe(`${BASE}/r/seed-005`);
  });

  it("shows Never for a link without hits", async () => {
    const { api } = fakeApi(answer({ slug: "seed-005", hits: 0, last_hit_at: null, hits_by_day: week([0, 0, 0, 0, 0, 0, 0]) }));
    const view = statsView(api, "seed-005");
    await view.ready;
    expect(text(view.el.querySelector(".last-hit"))).toBe("Never");
    expect(text(view.el.querySelector("figcaption"))).toBe("Last 7 days (UTC): 0 hits");
  });

  it("shows the API's not found message", async () => {
    const { api } = fakeApi(() => json(404, { error: "not_found", message: "no link with slug nope" }));
    const view = statsView(api, "nope");
    await view.ready;
    expect(text(view.el.querySelector('[role="alert"]'))).toBe("no link with slug nope");
  });
});

describe("app shell", () => {
  // The shell uses the global fetch; keep the tests off the network (and the hash reset quiet).
  beforeEach(() => {
    vi.stubGlobal("fetch", () => Promise.resolve(json(200, { items: [], total: 0, limit: 20, offset: 0 })));
  });
  afterEach(() => {
    window.location.hash = "";
    vi.unstubAllGlobals();
  });

  it("explains a missing configuration instead of calling the API", () => {
    const root = document.createElement("div");
    mount(root, undefined);
    expect(text(root.querySelector('[role="alert"]'))).toContain("API_BASE_URL is not set");
  });

  it("renders the view of the current hash and marks the nav", async () => {
    window.location.hash = "#/new";
    const root = document.createElement("div");
    const app = mount(root, { API_BASE_URL: BASE });
    await app.render();
    expect(text(root.querySelector("h1"))).toBe("New short link");
    expect(root.querySelector('[data-route="create"]')?.getAttribute("aria-current")).toBe("page");
    expect(root.querySelector('[data-route="list"]')?.hasAttribute("aria-current")).toBe(false);
    expect(document.title).toBe("New short link | shortlinks");

    window.location.hash = "#/nowhere";
    await app.render();
    expect(text(root.querySelector("h1"))).toBe("Page not found");
    app.unmount();
  });
});
