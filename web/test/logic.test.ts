import { describe, expect, it } from "vitest";
import { readConfig } from "../src/config.js";
import { h } from "../src/dom.js";
import { barHeights, formatCount, formatDate, formatDateTime, formatDay } from "../src/format.js";
import { PAGE_SIZE, offsetForPage, pageCount, pager } from "../src/paging.js";
import { listHref, parsePage, parseRoute, statsHref } from "../src/router.js";
import { week } from "./helpers.js";

describe("paging", () => {
  it("uses 20 links per page", () => {
    expect(PAGE_SIZE).toBe(20);
    expect(offsetForPage(1)).toBe(0);
    expect(offsetForPage(3)).toBe(40);
    expect(offsetForPage(0)).toBe(0);
  });

  it("counts pages, at least one", () => {
    expect(pageCount(0)).toBe(1);
    expect(pageCount(20)).toBe(1);
    expect(pageCount(21)).toBe(2);
    expect(pageCount(50)).toBe(3);
  });

  it("links to the neighbouring pages that exist", () => {
    expect(pager(1, 50)).toEqual({ page: 1, pages: 3, previous: null, next: 2, outOfRange: false });
    expect(pager(2, 50)).toEqual({ page: 2, pages: 3, previous: 1, next: 3, outOfRange: false });
    expect(pager(3, 50)).toEqual({ page: 3, pages: 3, previous: 2, next: null, outOfRange: false });
    expect(pager(1, 0)).toMatchObject({ previous: null, next: null, outOfRange: false });
  });

  it("flags a page past the last one", () => {
    expect(pager(9, 50)).toMatchObject({ pages: 3, previous: 3, next: null, outOfRange: true });
  });
});

describe("router", () => {
  it("parses the list with its page", () => {
    expect(parseRoute("")).toEqual({ name: "list", page: 1 });
    expect(parseRoute("#/")).toEqual({ name: "list", page: 1 });
    expect(parseRoute("#/?page=3")).toEqual({ name: "list", page: 3 });
  });

  it("treats a bad page number as page 1", () => {
    for (const value of ["0", "-1", "abc", "1.5", "", "99999999999999999999"]) {
      expect(parsePage(value)).toBe(1);
    }
    expect(parsePage(null)).toBe(1);
  });

  it("parses the create and stats views", () => {
    expect(parseRoute("#/new")).toEqual({ name: "create" });
    expect(parseRoute("#/links/seed-001")).toEqual({ name: "stats", slug: "seed-001" });
    expect(parseRoute(statsHref("a b"))).toEqual({ name: "stats", slug: "a b" });
  });

  it("reports unknown and malformed routes as not found", () => {
    expect(parseRoute("#/nope")).toEqual({ name: "not_found" });
    expect(parseRoute("#/links/")).toEqual({ name: "not_found" });
    expect(parseRoute("#/links/%E0%A4%A")).toEqual({ name: "not_found" });
  });

  it("builds list links that round-trip", () => {
    expect(listHref()).toBe("#/");
    expect(listHref(1)).toBe("#/");
    expect(parseRoute(listHref(2))).toEqual({ name: "list", page: 2 });
  });
});

describe("readConfig", () => {
  it("reads API_BASE_URL and drops a trailing slash", () => {
    expect(readConfig({ API_BASE_URL: "http://localhost:8181" })).toEqual({ apiBaseUrl: "http://localhost:8181" });
    expect(readConfig({ API_BASE_URL: " http://localhost:8181/ " })).toEqual({ apiBaseUrl: "http://localhost:8181" });
    expect(readConfig({ API_BASE_URL: "https://x.test/api/" })).toEqual({ apiBaseUrl: "https://x.test/api" });
  });

  it("refuses a missing, empty or invalid setting", () => {
    expect(() => readConfig(undefined)).toThrow(/API_BASE_URL is not set/);
    expect(() => readConfig({})).toThrow(/API_BASE_URL is not set/);
    expect(() => readConfig({ API_BASE_URL: "" })).toThrow(/API_BASE_URL is not set/);
    expect(() => readConfig({ API_BASE_URL: "not a url" })).toThrow(/not a valid URL/);
    expect(() => readConfig({ API_BASE_URL: "javascript:alert(1)" })).toThrow(/http or https/);
  });

  it("refuses whitespace, a non-string value and a non-object config", () => {
    expect(() => readConfig({ API_BASE_URL: "   " })).toThrow(/API_BASE_URL is not set/);
    expect(() => readConfig({ API_BASE_URL: 8080 })).toThrow(/API_BASE_URL is not set/);
    expect(() => readConfig(null)).toThrow(/API_BASE_URL is not set/);
    expect(() => readConfig("http://localhost:8080")).toThrow(/API_BASE_URL is not set/);
    expect(() => readConfig({ API_BASE_URL: "ftp://files.test" })).toThrow(/http or https/);
  });
});

describe("dom builder", () => {
  it("skips null, undefined and false attributes and children, and renders true as empty", () => {
    const el = h("input", { required: true, hidden: false, title: null, name: undefined, maxlength: 32 });
    expect(el.hasAttribute("required")).toBe(true);
    expect(el.getAttribute("required")).toBe("");
    expect(el.hasAttribute("hidden")).toBe(false);
    expect(el.hasAttribute("title")).toBe(false);
    expect(el.hasAttribute("name")).toBe(false);
    expect(el.getAttribute("maxlength")).toBe("32");
    const p = h("p", {}, "a", null, undefined, false, 0, ["b", null]);
    expect(p.textContent).toBe("a0b");
  });

  it("inserts strings as text, never as markup", () => {
    const p = h("p", {}, "<b>bold</b>");
    expect(p.querySelector("b")).toBeNull();
    expect(p.textContent).toBe("<b>bold</b>");
  });
});

describe("format", () => {
  it("shows times in UTC, and Never for no hit", () => {
    expect(formatDateTime("2026-01-01T01:09:00.000Z")).toBe("1 Jan 2026, 01:09 UTC");
    expect(formatDateTime(null)).toBe("Never");
  });

  it("labels a day of the week", () => {
    expect(formatDay("2026-12-08")).toEqual({ weekday: "Tue", day: "8 Dec" });
  });

  it("shows an unparseable timestamp as it came", () => {
    expect(formatDateTime("not-a-date")).toBe("not-a-date");
    expect(formatDate("not-a-date")).toBe("not-a-date");
    expect(formatDay("2026-13-45")).toEqual({ weekday: "", day: "2026-13-45" });
  });

  it("shows a creation date without the time, in UTC", () => {
    expect(formatDate("2026-01-01T23:59:59.999Z")).toBe("1 Jan 2026");
    expect(formatDate("2025-12-31T23:59:59.999Z")).toBe("31 Dec 2025");
  });

  it("groups large counts", () => {
    expect(formatCount(0)).toBe("0");
    expect(formatCount(12750)).toBe("12,750");
  });

  it("scales bars to the busiest day", () => {
    expect(barHeights(week([0, 5, 10, 0, 0, 0, 1]))).toEqual([0, 50, 100, 0, 0, 0, 10]);
    expect(barHeights(week([0, 0, 0, 0, 0, 0, 0]))).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });
});
