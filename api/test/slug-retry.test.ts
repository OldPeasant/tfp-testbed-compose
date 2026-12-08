// Generated slugs are "retried on collision" (testbed-spec section 2). Only the random generator is
// replaced, so collisions can be forced; the database and the app are real.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestApp, type TestApp } from "./helpers.js";

const slugs = vi.hoisted(() => ({ queue: [] as string[] }));

vi.mock("../src/links.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/links.js")>();
  return {
    ...actual,
    generateSlug: () => slugs.queue.shift() ?? actual.generateSlug(),
  };
});

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.pool.query("TRUNCATE hits, links RESTART IDENTITY");
  slugs.queue = [];
});

describe("generated slug collisions", () => {
  it("retries with a new slug when the generated one is taken", async () => {
    await t.pool.query("INSERT INTO links (slug, url) VALUES ('taken01', 'https://first.example')");
    slugs.queue = ["taken01", "taken01", "fresh02"];
    const res = await t.app.inject({ method: "POST", url: "/api/links", payload: { url: "https://second.example" } });
    expect(res.statusCode).toBe(201);
    expect(res.json<{ slug: string }>().slug).toBe("fresh02");
    const { rows } = await t.pool.query("SELECT slug, url FROM links ORDER BY slug");
    expect(rows).toEqual([
      { slug: "fresh02", url: "https://second.example" },
      { slug: "taken01", url: "https://first.example" },
    ]);
  });

  it("gives up with 500 internal_error when every attempt collides, storing nothing", async () => {
    await t.pool.query("INSERT INTO links (slug, url) VALUES ('always1', 'https://first.example')");
    slugs.queue = Array.from({ length: 50 }, () => "always1");
    const res = await t.app.inject({ method: "POST", url: "/api/links", payload: { url: "https://second.example" } });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "internal_error", message: expect.any(String) as unknown });
    const { rows } = await t.pool.query("SELECT count(*)::int AS n FROM links");
    expect(rows).toEqual([{ n: 1 }]);
  });
});
