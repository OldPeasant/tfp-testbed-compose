// Edge cases of the views: error display, loading state after failures, double submits and
// answers arriving out of order.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiClient, ApiError } from "../src/api.js";
import { mount } from "../src/app.js";
import { createView, errorField } from "../src/views/create.js";
import { errorText } from "../src/views/common.js";
import { listView } from "../src/views/list.js";
import { statsView } from "../src/views/stats.js";
import { BASE, fakeApi, json, link, week } from "./helpers.js";

const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

const unreachable = () => Promise.reject(new TypeError("Failed to fetch"));

describe("error text", () => {
  it("shows the API's message, and a generic text for anything else", () => {
    expect(errorText(new ApiError(404, "not_found", "no link with slug x"))).toBe("no link with slug x");
    expect(errorText(new TypeError("x is undefined"))).toBe(
      "Something went wrong while showing this page. Reload to try again.",
    );
    expect(errorText("plain string")).toBe("Something went wrong while showing this page. Reload to try again.");
  });

  it("maps API error codes to the form fields", () => {
    expect(errorField(new ApiError(400, "invalid_url", "m"))).toBe("url");
    expect(errorField(new ApiError(400, "invalid_slug", "m"))).toBe("slug");
    expect(errorField(new ApiError(409, "slug_taken", "m"))).toBe("slug");
    expect(errorField(new ApiError(500, "injected_fault", "m"))).toBeNull();
    expect(errorField(new ApiError(0, "network_error", "m"))).toBeNull();
    expect(errorField(new Error("invalid_url"))).toBeNull();
  });
});

describe("list view edge cases", () => {
  it("says 1 link in the singular", async () => {
    const { api } = fakeApi(() => json(200, { items: [link(1)], total: 1, limit: 20, offset: 0 }));
    const view = listView(api, 1);
    await view.ready;
    expect(text(view.el.querySelector(".count"))).toBe("1 link");
    expect(text(view.el.querySelector(".pager-pos"))).toBe("Page 1 of 1");
    expect(view.el.querySelector('.pager [rel="prev"]')).toBeNull();
    expect(view.el.querySelector('.pager [rel="next"]')).toBeNull();
  });

  it("shows exactly 20 rows and no next page at the 20-link boundary", async () => {
    const items = Array.from({ length: 20 }, (_, i) => link(20 - i));
    const { api } = fakeApi(() => json(200, { items, total: 20, limit: 20, offset: 0 }));
    const view = listView(api, 1);
    await view.ready;
    expect(view.el.querySelectorAll("tbody tr")).toHaveLength(20);
    expect(view.el.querySelector('.pager [rel="next"]')).toBeNull();
  });

  it("shows the loading state until the answer arrives, then replaces it", async () => {
    const answer = deferred<Response>();
    const { api } = fakeApi(() => answer.promise);
    const view = listView(api, 1);
    expect(text(view.el.querySelector(".loading"))).toBe("Loading links…");
    answer.resolve(json(200, { items: [link(1)], total: 1, limit: 20, offset: 0 }));
    await view.ready;
    expect(view.el.querySelector(".loading")).toBeNull();
  });

  it("ends the loading state with a message when the API is unreachable", async () => {
    const view = listView(new ApiClient(BASE, unreachable), 1);
    await view.ready;
    expect(view.el.querySelector(".loading")).toBeNull();
    expect(text(view.el.querySelector('[role="alert"]'))).toBe(`Could not reach the API at ${BASE}.`);
  });

  it("offers the last page when an in-range page comes back empty", async () => {
    const { api } = fakeApi(() => json(200, { items: [], total: 21, limit: 20, offset: 20 }));
    const view = listView(api, 2);
    await view.ready;
    expect(view.el.querySelector("table")).toBeNull();
    expect(text(view.el.querySelector(".empty"))).toContain("There is no page 2.");
  });

  // TW-1: a 200 answer of the wrong shape must not leave the page loading forever.
  it("ends the loading state with an error when the answer has the wrong shape", async () => {
    const { api } = fakeApi(() => json(200, { total: 5 }));
    const view = listView(api, 1);
    await view.ready.catch(() => undefined);
    expect(view.el.querySelector(".loading")).toBeNull();
    expect(view.el.querySelector('[role="alert"]')).not.toBeNull();
  });

  it("resolves (no unhandled rejection) and shows the generic message for an answer of the wrong shape", async () => {
    const { api } = fakeApi(() => json(200, { total: 5 }));
    const view = listView(api, 1);
    await expect(view.ready).resolves.toBeUndefined();
    expect(text(view.el.querySelector("h1"))).toBe("Links");
    expect(text(view.el.querySelector('[role="alert"]'))).toBe(
      "Something went wrong while showing this page. Reload to try again.",
    );
  });
});

describe("create view edge cases", () => {
  const fill = (el: HTMLElement, url: string, slug: string) => {
    el.querySelector<HTMLInputElement>("#url")!.value = url;
    el.querySelector<HTMLInputElement>("#slug")!.value = slug;
    el.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
  };

  it("shows an invalid slug at the slug field and focuses it", async () => {
    const { api } = fakeApi(() => json(400, { error: "invalid_slug", message: "slug must be 3-32 of a-z, 0-9, -" }));
    const view = createView(api);
    document.body.append(view.el);
    try {
      fill(view.el, "https://example.com", "A!");
      await view.ready;
      const box = view.el.querySelector<HTMLElement>("#slug-error");
      expect(box?.hidden).toBe(false);
      expect(text(box)).toBe("slug must be 3-32 of a-z, 0-9, -");
      expect(view.el.querySelector("#slug")?.getAttribute("aria-errormessage")).toBe("slug-error");
      expect(view.el.querySelector("#slug")?.getAttribute("aria-describedby")).toBe("slug-help slug-error");
      expect(view.el.querySelector("#url")?.hasAttribute("aria-describedby")).toBe(false);
      expect(document.activeElement?.id).toBe("slug");
      expect(view.el.querySelector<HTMLElement>("#url-error")?.hidden).toBe(true);
      expect(view.el.querySelector<HTMLElement>(".create-form > [role='alert']")?.hidden).toBe(true);
    } finally {
      view.el.remove();
    }
  });

  it("links a field error through aria-describedby only while it is shown", async () => {
    let answer = json(400, { error: "invalid_url", message: "url must be an absolute http(s) URL" });
    const { api } = fakeApi(() => answer);
    const view = createView(api);
    const url = view.el.querySelector("#url")!;
    const slug = view.el.querySelector("#slug")!;

    fill(view.el, "nope", "");
    await view.ready;
    expect(url.getAttribute("aria-describedby")).toBe("url-error");
    expect(slug.getAttribute("aria-describedby")).toBe("slug-help");

    answer = json(409, { error: "slug_taken", message: "slug already exists" });
    fill(view.el, "https://example.com", "taken");
    await view.ready;
    expect(url.hasAttribute("aria-describedby")).toBe(false);
    expect(slug.getAttribute("aria-describedby")).toBe("slug-help slug-error");

    // The same error again does not add the id twice (a Response body can be read only once).
    answer = json(409, { error: "slug_taken", message: "slug already exists" });
    fill(view.el, "https://example.com", "taken");
    await view.ready;
    expect(slug.getAttribute("aria-describedby")).toBe("slug-help slug-error");

    answer = json(201, link(1));
    fill(view.el, "https://example.com", "");
    await view.ready;
    expect(url.hasAttribute("aria-describedby")).toBe(false);
    expect(slug.getAttribute("aria-describedby")).toBe("slug-help");
    expect(url.hasAttribute("aria-invalid")).toBe(false);
    expect(slug.hasAttribute("aria-invalid")).toBe(false);
  });

  it("shows an unreachable API above the button and keeps the input", async () => {
    const view = createView(new ApiClient(BASE, unreachable));
    fill(view.el, "https://example.com/keep", "keep-me");
    await view.ready;
    const alert = view.el.querySelector<HTMLElement>(".create-form > [role='alert']");
    expect(alert?.hidden).toBe(false);
    expect(text(alert)).toBe(`Could not reach the API at ${BASE}.`);
    expect(view.el.querySelector<HTMLInputElement>("#url")?.value).toBe("https://example.com/keep");
    expect(view.el.querySelector<HTMLInputElement>("#slug")?.value).toBe("keep-me");
    expect(view.el.querySelector("button")?.disabled).toBe(false);
  });

  it("sends one request when the form is submitted twice while pending", async () => {
    const answer = deferred<Response>();
    const { api, calls } = fakeApi(() => answer.promise);
    const view = createView(api);
    fill(view.el, "https://example.com/once", "once");
    fill(view.el, "https://example.com/once", "once");
    expect(calls).toHaveLength(1);
    expect(text(view.el.querySelector("button"))).toBe("Creating…");
    answer.resolve(json(201, { ...link(1), slug: "once" }));
    await view.ready;
    expect(text(view.el.querySelector("button"))).toBe("Create short link");
    expect(view.el.querySelector(".created-link")).not.toBeNull();
  });

  it("clears the previous result and form error when submitting again", async () => {
    let answer = json(201, link(1));
    const { api } = fakeApi(() => answer);
    const view = createView(api);
    fill(view.el, "https://example.com/a", "");
    await view.ready;
    expect(view.el.querySelector(".created-link")).not.toBeNull();

    answer = json(500, { error: "injected_fault", message: "injected fault" });
    fill(view.el, "https://example.com/b", "");
    await view.ready;
    expect(view.el.querySelector(".created-link")).toBeNull();
    expect(text(view.el.querySelector(".create-form > [role='alert']"))).toBe("injected fault");

    answer = json(201, link(2));
    fill(view.el, "https://example.com/c", "");
    await view.ready;
    expect(view.el.querySelector<HTMLElement>(".create-form > [role='alert']")?.hidden).toBe(true);
    expect(text(view.el.querySelector(".created-short"))).toBe(link(2).short_url);
  });

  it("shows the created link's data as text, not markup", async () => {
    const evil = { ...link(1), url: "https://example.com/<img src=x onerror=alert(1)>" };
    const { api } = fakeApi(() => json(201, evil));
    const view = createView(api);
    fill(view.el, evil.url, "");
    await view.ready;
    expect(view.el.querySelector(".created-link img")).toBeNull();
    expect(text(view.el.querySelector(".created-target span"))).toBe(evil.url);
  });
});

describe("stats view edge cases", () => {
  const stats = (hits: number[]) => ({
    slug: "seed-001",
    hits: hits.reduce((a, b) => a + b, 0),
    last_hit_at: "2026-12-08T10:00:00.000Z",
    hits_by_day: week(hits),
  });

  it("says 1 hit in the singular", async () => {
    const { api } = fakeApi((url) => (url.pathname.endsWith("/stats") ? json(200, stats([0, 0, 0, 0, 0, 0, 1])) : json(200, link(1))));
    const view = statsView(api, "seed-001");
    await view.ready;
    expect(text(view.el.querySelector("figcaption"))).toBe("Last 7 days (UTC): 1 hit");
    expect(view.el.querySelector(".bar-today")?.getAttribute("style")).toBe("--h: 100%");
  });

  it("shows the error when the link lookup fails even though the stats answered", async () => {
    const { api } = fakeApi((url) =>
      url.pathname.endsWith("/stats") ? json(200, stats([1, 1, 1, 1, 1, 1, 1])) : json(500, { error: "injected_fault", message: "injected fault" }),
    );
    const view = statsView(api, "seed-001");
    await view.ready;
    expect(view.el.querySelector(".loading")).toBeNull();
    expect(view.el.querySelector(".bars")).toBeNull();
    expect(text(view.el.querySelector('[role="alert"]'))).toBe("injected fault");
    expect(view.el.querySelector('a[href="#/"]')).not.toBeNull();
  });

  it("shows the slug as text in the title while loading and on error", async () => {
    const slug = "<script>x</script>";
    const { api } = fakeApi(() => json(404, { error: "not_found", message: "no such link" }));
    const view = statsView(api, slug);
    expect(text(view.el.querySelector("h1"))).toBe(slug);
    await view.ready;
    expect(view.el.querySelector("script")).toBeNull();
    expect(text(view.el.querySelector("h1"))).toBe(slug);
  });

  // TW-1: a 200 answer of the wrong shape must not leave the page loading forever.
  it("ends the loading state with an error when the stats answer has the wrong shape", async () => {
    const { api } = fakeApi((url) => (url.pathname.endsWith("/stats") ? json(200, { slug: "seed-001" }) : json(200, link(1))));
    const view = statsView(api, "seed-001");
    await view.ready.catch(() => undefined);
    expect(view.el.querySelector(".loading")).toBeNull();
    expect(view.el.querySelector('[role="alert"]')).not.toBeNull();
  });

  it("resolves and shows the generic message and a way back for a stats answer of the wrong shape", async () => {
    const { api } = fakeApi((url) => (url.pathname.endsWith("/stats") ? json(200, { slug: "seed-001" }) : json(200, link(1))));
    const view = statsView(api, "seed-001");
    await expect(view.ready).resolves.toBeUndefined();
    expect(view.el.querySelector(".bars")).toBeNull();
    expect(text(view.el.querySelector("h1"))).toBe("seed-001");
    expect(text(view.el.querySelector('[role="alert"]'))).toBe(
      "Something went wrong while showing this page. Reload to try again.",
    );
    expect(view.el.querySelector('a[href="#/"]')).not.toBeNull();
  });
});

describe("app shell routing", () => {
  // Every fetch waits on its own deferred answer, so a test decides the order of the answers.
  let answers: Deferred<Response>[];
  let requested: string[];
  let apps: { unmount(): void }[];

  // happy-dom fires `hashchange` asynchronously: set the hash and let the event pass.
  const go = async (hash: string) => {
    window.location.hash = hash;
    await flush();
  };
  const start = (config: unknown) => {
    const root = document.createElement("div");
    const app = mount(root, config);
    apps.push(app);
    return { root, app };
  };

  beforeEach(async () => {
    answers = [];
    requested = [];
    apps = [];
    vi.stubGlobal("fetch", (input: string) => {
      requested.push(input);
      const d = deferred<Response>();
      answers.push(d);
      return d.promise;
    });
    await go("");
  });
  afterEach(async () => {
    for (const app of apps) app.unmount();
    await go("");
    vi.unstubAllGlobals();
  });

  const page = (n: number) => `${BASE}/api/links?limit=20&offset=${(n - 1) * 20}`;
  const pageBody = (n: number) => json(200, { items: [link(n)], total: 60, limit: 20, offset: (n - 1) * 20 });

  it("follows hash changes and stops after unmount", async () => {
    const { root, app } = start({ API_BASE_URL: BASE });
    expect(requested).toEqual([page(1)]);
    expect(root.querySelector('[data-route="list"]')?.getAttribute("aria-current")).toBe("page");
    expect(document.title).toBe("Links | shortlinks");

    await go("#/links/seed-001");
    expect(requested).toContain(`${BASE}/api/links/seed-001/stats`);
    expect(document.title).toBe("Hits | shortlinks");
    expect(root.querySelector("[aria-current]")).toBeNull();

    app.unmount();
    const before = requested.length;
    await go("#/?page=2");
    expect(requested).toHaveLength(before);
  });

  it("moves focus to the content on navigation but not on the first render", async () => {
    const before = document.createElement("button");
    document.body.append(before);
    const root = document.createElement("div");
    document.body.append(root);
    try {
      before.focus();
      apps.push(mount(root, { API_BASE_URL: BASE }));
      expect(document.activeElement).toBe(before);

      await go("#/new");
      expect(document.activeElement).toBe(root.querySelector("main"));
      expect(root.querySelector("main h1")?.textContent).toBe("New short link");
    } finally {
      root.remove();
      before.remove();
    }
  });

  it("does not move focus on an explicit render or on navigation after unmount", async () => {
    const before = document.createElement("button");
    document.body.append(before);
    const root = document.createElement("div");
    document.body.append(root);
    try {
      const app = mount(root, { API_BASE_URL: BASE });
      apps.push(app);
      before.focus();
      void app.render();
      expect(document.activeElement).toBe(before);

      app.unmount();
      await go("#/new");
      expect(document.activeElement).toBe(before);
      expect(root.querySelector("main h1")?.textContent).not.toBe("New short link");
    } finally {
      root.remove();
      before.remove();
    }
  });

  it("keeps the newest page when an older answer arrives last", async () => {
    await go("#/?page=2");
    const { root } = start({ API_BASE_URL: BASE });
    await go("#/?page=3");
    expect(requested).toEqual([page(2), page(3)]);

    answers[1]!.resolve(pageBody(3));
    await flush();
    answers[0]!.resolve(pageBody(2));
    await flush();

    expect(text(root.querySelector(".pager-pos"))).toBe("Page 3 of 3");
    expect(text(root.querySelector("tbody .slug"))).toBe("seed-003");
  });

  it("keeps the newest page when an older request fails last", async () => {
    await go("#/?page=2");
    const { root } = start({ API_BASE_URL: BASE });
    await go("#/?page=3");
    expect(requested).toEqual([page(2), page(3)]);

    answers[1]!.resolve(pageBody(3));
    await flush();
    answers[0]!.resolve(json(500, { error: "injected_fault", message: "injected fault" }));
    await flush();

    expect(root.querySelector('[role="alert"]')).toBeNull();
    expect(text(root.querySelector(".pager-pos"))).toBe("Page 3 of 3");
  });

  it("explains an invalid configuration without calling the API", () => {
    const { root } = start({ API_BASE_URL: "javascript:alert(1)" });
    expect(text(root.querySelector('[role="alert"]'))).toContain("http or https");
    expect(requested).toEqual([]);
  });
});
