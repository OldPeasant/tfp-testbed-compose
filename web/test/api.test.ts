import { describe, expect, it } from "vitest";
import { ApiClient, ApiError } from "../src/api.js";
import { BASE, fakeApi, json, link } from "./helpers.js";

describe("ApiClient", () => {
  it("lists links with limit and offset", async () => {
    const page = { items: [link(1)], total: 50, limit: 20, offset: 40 };
    const { api, calls } = fakeApi(() => json(200, page));
    await expect(api.listLinks(20, 40)).resolves.toEqual(page);
    expect(calls[0]?.url).toBe(`${BASE}/api/links?limit=20&offset=40`);
    expect(calls[0]?.init?.method).toBeUndefined();
  });

  it("gets one link and its stats, escaping the slug", async () => {
    const { api, calls } = fakeApi(() => json(200, {}));
    await api.getLink("a/b");
    await api.linkStats("seed-001");
    expect(calls.map((c) => c.url)).toEqual([
      `${BASE}/api/links/a%2Fb`,
      `${BASE}/api/links/seed-001/stats`,
    ]);
  });

  it("posts a new link as JSON, with the slug only when given", async () => {
    const { api, calls } = fakeApi(() => json(201, link(1)));
    await api.createLink("https://example.com/x", "my-link");
    await api.createLink("https://example.com/y", "");
    await api.createLink("https://example.com/z");
    expect(calls.map((c) => c.init?.method)).toEqual(["POST", "POST", "POST"]);
    expect(calls.map((c) => JSON.parse(c.init?.body as string) as unknown)).toEqual([
      { url: "https://example.com/x", slug: "my-link" },
      { url: "https://example.com/y" },
      { url: "https://example.com/z" },
    ]);
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers.Accept).toBe("application/json");
  });

  it("turns an API error body into an ApiError with its code and message", async () => {
    const { api } = fakeApi(() => json(409, { error: "slug_taken", message: "slug is already taken" }));
    const err = await api.createLink("https://example.com", "taken").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, code: "slug_taken", message: "slug is already taken" });
  });

  it("falls back to the code when the error has no message", async () => {
    const { api } = fakeApi(() => json(404, { error: "not_found" }));
    await expect(api.getLink("nope")).rejects.toMatchObject({ code: "not_found", message: "not_found" });
  });

  it("reports a non-JSON error answer by its status", async () => {
    const { api } = fakeApi(() => new Response("<html>bad gateway</html>", { status: 502 }));
    await expect(api.getLink("x")).rejects.toMatchObject({
      status: 502,
      code: "http_error",
      message: "The API answered with status 502.",
    });
  });

  it("rejects a successful answer that is not JSON", async () => {
    const { api } = fakeApi(() => new Response("ok", { status: 200 }));
    await expect(api.getLink("x")).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("reports a JSON error body without an error code by its status", async () => {
    const { api } = fakeApi(() => json(500, { message: "boom", error: 42 }));
    await expect(api.getLink("x")).rejects.toMatchObject({
      status: 500,
      code: "http_error",
      message: "The API answered with status 500.",
    });
  });

  it("falls back to the code when the error message is empty", async () => {
    const { api } = fakeApi(() => json(400, { error: "invalid_paging", message: "" }));
    await expect(api.listLinks(20, 0)).rejects.toMatchObject({ code: "invalid_paging", message: "invalid_paging" });
  });

  it("escapes characters a slug must not use to leave its path segment", async () => {
    const { api, calls } = fakeApi(() => json(200, {}));
    await api.linkStats("../stats?x=1#y");
    expect(calls[0]?.url).toBe(`${BASE}/api/links/..%2Fstats%3Fx%3D1%23y/stats`);
  });

  it("keeps a path in the base URL", async () => {
    const calls: string[] = [];
    const api = new ApiClient("https://gateway.test/shortlinks", (input) => {
      calls.push(input);
      return Promise.resolve(json(200, { items: [], total: 0, limit: 20, offset: 0 }));
    });
    await api.listLinks(20, 0);
    expect(calls).toEqual(["https://gateway.test/shortlinks/api/links?limit=20&offset=0"]);
  });

  it("uses the global fetch when none is given", async () => {
    const seen: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = ((input: string) => {
      seen.push(input);
      return Promise.resolve(json(200, link(1)));
    }) as typeof fetch;
    try {
      await expect(new ApiClient(BASE).getLink("seed-001")).resolves.toEqual(link(1));
    } finally {
      globalThis.fetch = original;
    }
    expect(seen).toEqual([`${BASE}/api/links/seed-001`]);
  });

  it("reports an unreachable API as a network error naming the base URL", async () => {
    const api = new ApiClient(BASE, () => Promise.reject(new TypeError("Failed to fetch")));
    await expect(api.listLinks(20, 0)).rejects.toMatchObject({
      status: 0,
      code: "network_error",
      message: `Could not reach the API at ${BASE}.`,
    });
  });
});
