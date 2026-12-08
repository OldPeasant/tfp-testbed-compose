// HTTP API of testbed-spec section 2 against a real (disposable) Postgres.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db.js";
import { BASE_URL, createTestApp, type TestApp } from "./helpers.js";
import { createTestDatabase } from "./db.js";

const ISO_MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp({ CORS_ORIGINS: "http://web.test, http://other.test", APP_ENV: "dev" });
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.pool.query("TRUNCATE hits, links RESTART IDENTITY");
});

async function create(body: unknown) {
  return t.app.inject({ method: "POST", url: "/api/links", payload: body as object });
}

async function insertAt(slug: string, createdAt: string, hits = 0): Promise<void> {
  await t.pool.query("INSERT INTO links (slug, url, created_at, hits) VALUES ($1, $2, $3, $4)", [
    slug,
    `https://example.com/${slug}`,
    createdAt,
    hits,
  ]);
}

function expectError(res: { statusCode: number; json(): unknown; headers: Record<string, unknown> }, status: number, code: string) {
  expect(res.statusCode).toBe(status);
  expect(res.headers["content-type"]).toBe("application/json; charset=utf-8");
  const body = res.json() as { error: string; message: string };
  expect(body.error).toBe(code);
  expect(typeof body.message).toBe("string");
  expect(Object.keys(body).sort()).toEqual(["error", "message"]);
}

describe("POST /api/links", () => {
  it("creates a link with a chosen slug: 201, Location, link object", async () => {
    const res = await create({ url: "https://example.org/a/very/long/path?q=1", slug: "my-link" });
    expect(res.statusCode).toBe(201);
    expect(res.headers["content-type"]).toBe("application/json; charset=utf-8");
    expect(res.headers.location).toBe("/api/links/my-link");
    expect(res.json<unknown>()).toEqual({
      slug: "my-link",
      url: "https://example.org/a/very/long/path?q=1",
      short_url: `${BASE_URL}/r/my-link`,
      created_at: expect.stringMatching(ISO_MS) as unknown,
      hits: 0,
      last_hit_at: null,
    });
  });

  it("generates a 7-character [a-z0-9] slug when none is given", async () => {
    const res = await create({ url: "http://example.org" });
    expect(res.statusCode).toBe(201);
    const link = res.json<{ slug: string }>();
    expect(link.slug).toMatch(/^[a-z0-9]{7}$/);
    expect(res.headers.location).toBe(`/api/links/${link.slug}`);
  });

  it("accepts slugs of 3 and 32 characters", async () => {
    expect((await create({ url: "https://e.org", slug: "abc" })).statusCode).toBe(201);
    expect((await create({ url: "https://e.org", slug: "a".repeat(32) })).statusCode).toBe(201);
  });

  it("accepts a URL of exactly 2048 characters", async () => {
    const url = "https://example.com/" + "x".repeat(2048 - 20);
    expect(url).toHaveLength(2048);
    expect((await create({ url })).statusCode).toBe(201);
  });

  it.each([
    ["missing", {}],
    ["not a string", { url: 42 }],
    ["relative", { url: "/just/a/path" }],
    ["ftp", { url: "ftp://example.com/file" }],
    ["javascript", { url: "javascript:alert(1)" }],
    ["no host", { url: "http://" }],
    ["too long", { url: "https://example.com/" + "x".repeat(2048 - 19) }],
    ["empty", { url: "" }],
  ])("rejects an invalid url (%s) with 400 invalid_url", async (_name, body) => {
    expectError(await create(body), 400, "invalid_url");
  });

  // Third test pass on CR-4: the body-error -> invalid_url mapping is now limited to POST /api/links
  // (by route pattern), so it must still apply there, also with a query string.
  it.each([
    ["an unsupported content type", "/api/links", "application/xml", "<url>https://example.com/</url>"],
    ["text/plain", "/api/links", "text/plain", "https://example.com/"],
    ["an empty JSON body", "/api/links", "application/json", ""],
    ["malformed JSON with a query string", "/api/links?src=test", "application/json", "{nope"],
  ])("POST with %s is still 400 invalid_url", async (_what, url, contentType, payload) => {
    expectError(await t.app.inject({ method: "POST", url, headers: { "content-type": contentType }, payload }), 400, "invalid_url");
    const { rows } = await t.pool.query("SELECT count(*)::int AS n FROM links");
    expect(rows).toEqual([{ n: 0 }]);
  });

  it("rejects a body that is not a JSON object with 400 invalid_url", async () => {
    expectError(
      await t.app.inject({ method: "POST", url: "/api/links", headers: { "content-type": "application/json" }, payload: "{nope" }),
      400,
      "invalid_url",
    );
    expectError(await create([1, 2]), 400, "invalid_url");
  });

  it.each([
    ["too short", "ab"],
    ["too long", "a".repeat(33)],
    ["uppercase", "MyLink"],
    ["leading dash", "-abc"],
    ["underscore", "ab_c"],
    ["not a string", 123],
    ["reserved seed- prefix", "seed-001"],
    ["reserved seed- prefix, new number", "seed-999"],
  ])("rejects an invalid slug (%s) with 400 invalid_slug", async (_name, slug) => {
    expectError(await create({ url: "https://example.com", slug }), 400, "invalid_slug");
  });

  it("slug: null is treated like an absent slug (generated)", async () => {
    const res = await create({ url: "https://example.com/n", slug: null });
    expect(res.statusCode).toBe(201);
    expect(res.json<{ slug: string }>().slug).toMatch(/^[a-z0-9]{7}$/);
  });

  it.each([
    ["trailing dash", "abc-"],
    ["digits only", "123"],
    ["'seed' without the dash is not reserved", "seedling"],
    ["'seed-' not at the start is not reserved", "my-seed-1"],
  ])("accepts a valid slug (%s)", async (_name, slug) => {
    const res = await create({ url: "https://example.com", slug });
    expect(res.statusCode).toBe(201);
    expect(res.json<{ slug: string }>().slug).toBe(slug);
  });

  it.each([
    ["empty string", ""],
    ["whitespace", "   "],
    ["exactly the reserved prefix", "seed-"],
    ["contains a slash", "ab/cd"],
    ["contains a space", "ab cd"],
  ])("rejects an invalid slug (%s) with 400 invalid_slug", async (_name, slug) => {
    expectError(await create({ url: "https://example.com", slug }), 400, "invalid_slug");
  });

  it("validates url before slug: both invalid -> invalid_url", async () => {
    expectError(await create({ url: "nope", slug: "X" }), 400, "invalid_url");
  });

  it("rejects a seed- slug without creating anything", async () => {
    expectError(await create({ url: "https://example.com", slug: "seed-050" }), 400, "invalid_slug");
    const { rows } = await t.pool.query("SELECT count(*)::int AS n FROM links");
    expect(rows).toEqual([{ n: 0 }]);
  });

  it.each([
    ["JSON null", "application/json", "null"],
    ["JSON string", "application/json", '"https://example.com"'],
    ["empty JSON body", "application/json", ""],
    ["plain text", "text/plain", "https://example.com"],
    ["unsupported content type", "application/xml", "<url>https://example.com</url>"],
  ])("rejects a body that is not a JSON object (%s) with 400 invalid_url", async (_name, type, payload) => {
    expectError(
      await t.app.inject({ method: "POST", url: "/api/links", headers: { "content-type": type }, payload }),
      400,
      "invalid_url",
    );
  });

  it("does not use the client's slug when url is invalid (nothing stored)", async () => {
    await create({ url: "ftp://x", slug: "kept-free" });
    expect((await create({ url: "https://ok.example", slug: "kept-free" })).statusCode).toBe(201);
  });

  it("created link is readable and listed with the same object", async () => {
    const created = (await create({ url: "https://example.com/rt", slug: "round-trip" })).json<unknown>();
    expect((await t.app.inject({ method: "GET", url: "/api/links/round-trip" })).json<unknown>()).toEqual(created);
    const list = (await t.app.inject({ method: "GET", url: "/api/links" })).json<{ items: unknown[] }>();
    expect(list.items).toEqual([created]);
  });

  it("rejects a taken slug with 409 slug_taken", async () => {
    expect((await create({ url: "https://a.example", slug: "taken" })).statusCode).toBe(201);
    expectError(await create({ url: "https://b.example", slug: "taken" }), 409, "slug_taken");
    const { rows } = await t.pool.query("SELECT url FROM links WHERE slug = 'taken'");
    expect(rows).toEqual([{ url: "https://a.example" }]);
  });
});

describe("GET /api/links", () => {
  it("lists newest first, then slug asc, with defaults limit 20 offset 0", async () => {
    await insertAt("old-one", "2026-01-01T00:00:00Z");
    await insertAt("same-b", "2026-02-01T00:00:00Z");
    await insertAt("same-a", "2026-02-01T00:00:00Z");
    await insertAt("newest", "2026-03-01T00:00:00Z");
    const res = await t.app.inject({ method: "GET", url: "/api/links" });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ items: Array<{ slug: string }>; total: number; limit: number; offset: number }>();
    expect(body.items.map((l) => l.slug)).toEqual(["newest", "same-a", "same-b", "old-one"]);
    expect(body).toMatchObject({ total: 4, limit: 20, offset: 0 });
    expect(body.items[0]).toEqual({
      slug: "newest",
      url: "https://example.com/newest",
      short_url: `${BASE_URL}/r/newest`,
      created_at: "2026-03-01T00:00:00.000Z",
      hits: 0,
      last_hit_at: null,
    });
  });

  it("pages with limit and offset; total counts all links", async () => {
    for (let i = 1; i <= 5; i++) await insertAt(`link-${i}`, `2026-01-0${i}T00:00:00Z`);
    const page = (q: string) => t.app.inject({ method: "GET", url: `/api/links?${q}` }).then((r) => r.json<{ items: Array<{ slug: string }>; total: number; limit: number; offset: number }>());
    const p = await page("limit=2&offset=1");
    expect(p.items.map((l) => l.slug)).toEqual(["link-4", "link-3"]);
    expect(p).toMatchObject({ total: 5, limit: 2, offset: 1 });
    const past = await page("limit=2&offset=10");
    expect(past).toEqual({ items: [], total: 5, limit: 2, offset: 10 });
    expect((await page("limit=1")).items).toHaveLength(1);
    expect((await page("limit=100")).limit).toBe(100);
  });

  it("returns an empty list on an empty database", async () => {
    const res = await t.app.inject({ method: "GET", url: "/api/links" });
    expect(res.json()).toEqual({ items: [], total: 0, limit: 20, offset: 0 });
  });

  it("accepts explicit defaults and the paging bounds", async () => {
    await insertAt("only-one", "2026-01-01T00:00:00Z");
    for (const [q, limit, offset] of [
      ["limit=20&offset=0", 20, 0],
      ["limit=1&offset=0", 1, 0],
      ["limit=100", 100, 0],
      ["offset=1", 20, 1],
      ["limit=007", 7, 0],
      ["offset=999999999999999", 20, 999999999999999],
    ] as const) {
      const res = await t.app.inject({ method: "GET", url: `/api/links?${q}` });
      expect(res.statusCode, q).toBe(200);
      expect(res.json(), q).toMatchObject({ total: 1, limit, offset });
    }
  });

  it("shows hits and last_hit_at of listed links", async () => {
    await create({ url: "https://example.com/", slug: "hit-me" });
    await t.app.inject({ method: "GET", url: "/r/hit-me" });
    const body = (await t.app.inject({ method: "GET", url: "/api/links" })).json<{ items: Array<{ hits: number; last_hit_at: string }> }>();
    expect(body.items[0]?.hits).toBe(1);
    expect(body.items[0]?.last_hit_at).toMatch(ISO_MS);
  });

  it.each([
    "limit=0",
    "limit=101",
    "limit=-1",
    "limit=abc",
    "limit=",
    "limit=1.5",
    "limit=+5",
    "limit=%205",
    "limit=1000000000000000",
    "offset=-1",
    "offset=x",
    "offset=",
    "offset=1e3",
    "offset=1000000000000000",
    "limit=1&limit=2",
    "limit=10&offset=-5",
  ])(
    "rejects %s with 400 invalid_paging",
    async (q) => {
      expectError(await t.app.inject({ method: "GET", url: `/api/links?${q}` }), 400, "invalid_paging");
    },
  );
});

describe("GET /api/links/{slug}", () => {
  it("returns the link object", async () => {
    await create({ url: "https://example.com/x", slug: "get-me" });
    const res = await t.app.inject({ method: "GET", url: "/api/links/get-me" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ slug: "get-me", url: "https://example.com/x", short_url: `${BASE_URL}/r/get-me` });
  });

  it("404 not_found for an unknown slug", async () => {
    expectError(await t.app.inject({ method: "GET", url: "/api/links/nope" }), 404, "not_found");
  });
});

describe("GET /r/{slug} (resolve)", () => {
  it("redirects with 302, empty body, and records the hit in links and hits", async () => {
    await create({ url: "https://example.com/target", slug: "go-to" });
    const res = await t.app.inject({
      method: "GET",
      url: "/r/go-to",
      headers: { "user-agent": "u".repeat(300), referer: "https://ref.example/" + "r".repeat(300) },
    });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("https://example.com/target");
    expect(res.body).toBe("");

    const link = (await t.pool.query("SELECT id, hits, last_hit_at FROM links WHERE slug = 'go-to'")).rows[0] as {
      id: number;
      hits: number;
      last_hit_at: Date;
    };
    expect(link.hits).toBe(1);
    const hits = (await t.pool.query("SELECT link_id, at, user_agent, referrer FROM hits")).rows as Array<{
      link_id: number;
      at: Date;
      user_agent: string;
      referrer: string;
    }>;
    expect(hits).toHaveLength(1);
    expect(hits[0]?.link_id).toBe(link.id);
    expect(hits[0]?.at.getTime()).toBe(link.last_hit_at.getTime());
    expect(hits[0]?.user_agent).toBe("u".repeat(256));
    expect(hits[0]?.referrer).toHaveLength(256);

    const api = await t.app.inject({ method: "GET", url: "/api/links/go-to" });
    expect(api.json()).toMatchObject({ hits: 1, last_hit_at: link.last_hit_at.toISOString() });
  });

  it("stores NULL user agent and referrer when the headers are absent", async () => {
    await create({ url: "https://example.com/", slug: "bare" });
    await t.app.inject({ method: "GET", url: "/r/bare", headers: { "user-agent": undefined } });
    const { rows } = await t.pool.query("SELECT user_agent, referrer FROM hits");
    expect(rows).toEqual([{ user_agent: null, referrer: null }]);
  });

  it("404 not_found for an unknown slug, nothing recorded", async () => {
    expectError(await t.app.inject({ method: "GET", url: "/r/nope" }), 404, "not_found");
    const { rows } = await t.pool.query("SELECT count(*)::int AS n FROM hits");
    expect(rows).toEqual([{ n: 0 }]);
  });

  it("does not follow or check the target URL (unreachable host still redirects)", async () => {
    await create({ url: "http://unreachable.invalid:1/x?y=1#z", slug: "dead-end" });
    const res = await t.app.inject({ method: "GET", url: "/r/dead-end" });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("http://unreachable.invalid:1/x?y=1#z");
  });

  // CR-1 (reviews/tbb-api/review.md): the stored url is kept as given; Location is header-safe.
  it("non-ASCII URL: stored as given, resolves with a percent-encoded Location", async () => {
    const created = await create({ url: "https://example.com/日本", slug: "nihon" });
    expect(created.statusCode).toBe(201);
    expect(created.json<{ url: string }>().url).toBe("https://example.com/日本");
    const res = await t.app.inject({ method: "GET", url: "/r/nihon" });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("https://example.com/%E6%97%A5%E6%9C%AC");
    const { rows } = await t.pool.query("SELECT hits FROM links WHERE slug = 'nihon'");
    expect(rows).toEqual([{ hits: 1 }]);
  });

  it.each([
    ["tab", "https://example.com/a\tb", "https://example.com/ab"],
    ["newline", "https://example.com/a\r\nb", "https://example.com/ab"],
    ["space", "https://example.com/a b", "https://example.com/a%20b"],
  ])("URL with an embedded %s resolves with 302 and a header-safe Location", async (_name, url, location) => {
    expect((await create({ url, slug: "odd-chars" })).statusCode).toBe(201);
    const res = await t.app.inject({ method: "GET", url: "/r/odd-chars" });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(location);
  });

  // Second test pass on the CR-1 fix (locationFor).
  it("an internationalized host resolves with its punycode form in Location; the url stays as given", async () => {
    const created = await create({ url: "https://bücher.example/regal", slug: "idn-host" });
    expect(created.statusCode).toBe(201);
    expect(created.json<{ url: string }>().url).toBe("https://bücher.example/regal");
    const res = await t.app.inject({ method: "GET", url: "/r/idn-host" });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("https://xn--bcher-kva.example/regal");
  });

  it("a URL with a DEL character resolves with 302 and a percent-encoded Location", async () => {
    expect((await create({ url: "https://example.com/a\x7fb", slug: "del-char" })).statusCode).toBe(201);
    const res = await t.app.inject({ method: "GET", url: "/r/del-char" });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("https://example.com/a%7Fb");
  });

  it("a printable-ASCII URL is sent unchanged, not normalized (upper-case host, no trailing slash, dot segments)", async () => {
    const url = "HTTPS://Example.COM/a/../b?q=%7e&x=\"y\"#Frag";
    expect((await create({ url, slug: "raw-ascii" })).statusCode).toBe(201);
    const res = await t.app.inject({ method: "GET", url: "/r/raw-ascii" });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(url);
  });

  it("resolves baseline-style seed- links (reserved only for POST)", async () => {
    await insertAt("seed-001", "2026-01-01T01:00:00Z");
    const res = await t.app.inject({ method: "GET", url: "/r/seed-001" });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("https://example.com/seed-001");
  });

  it("an unknown slug changes no other link's counters", async () => {
    await create({ url: "https://example.com/", slug: "other" });
    await t.app.inject({ method: "GET", url: "/r/OTHER" });
    await t.app.inject({ method: "GET", url: "/r/" });
    const { rows } = await t.pool.query("SELECT hits, last_hit_at FROM links");
    expect(rows).toEqual([{ hits: 0, last_hit_at: null }]);
  });

  it("records hit and counter together: concurrent resolves keep links.hits = rows in hits", async () => {
    await create({ url: "https://example.com/", slug: "busy" });
    const results = await Promise.all(Array.from({ length: 20 }, () => t.app.inject({ method: "GET", url: "/r/busy" })));
    expect(results.every((r) => r.statusCode === 302)).toBe(true);
    const { rows } = await t.pool.query(
      "SELECT l.hits, (SELECT count(*) FROM hits h WHERE h.link_id = l.id)::int AS n FROM links l WHERE slug = 'busy'",
    );
    expect(rows).toEqual([{ hits: 20, n: 20 }]);
  });

  it("rolls back the counter when the hit insert fails (one transaction)", async () => {
    await create({ url: "https://example.com/", slug: "atomic" });
    // Make the hit insert fail after the counter update ran in the same transaction.
    await t.pool.query("ALTER TABLE hits ADD CONSTRAINT no_hits CHECK (false) NOT VALID");
    try {
      const res = await t.app.inject({ method: "GET", url: "/r/atomic" });
      expectError(res, 500, "internal_error");
    } finally {
      await t.pool.query("ALTER TABLE hits DROP CONSTRAINT no_hits");
    }
    const { rows } = await t.pool.query("SELECT hits, last_hit_at FROM links WHERE slug = 'atomic'");
    expect(rows).toEqual([{ hits: 0, last_hit_at: null }]);
  });
});

describe("GET /api/links/{slug}/stats", () => {
  it("returns exactly the last 7 UTC days including today, oldest first, empty days as 0", async () => {
    await create({ url: "https://example.com/", slug: "stat" });
    const { rows } = await t.pool.query<{ id: number }>("SELECT id FROM links WHERE slug = 'stat'");
    const id = rows[0]?.id;
    // 3 hits today, 2 hits 6 days ago, 1 hit 7 days ago (outside the window).
    await t.pool.query(
      `INSERT INTO hits (link_id, at) SELECT $1, d FROM unnest(ARRAY[
         date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC',
         date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC',
         date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC',
         (date_trunc('day', now() AT TIME ZONE 'UTC') - interval '6 days') AT TIME ZONE 'UTC',
         (date_trunc('day', now() AT TIME ZONE 'UTC') - interval '6 days' + interval '23 hours 59 minutes') AT TIME ZONE 'UTC',
         (date_trunc('day', now() AT TIME ZONE 'UTC') - interval '1 second') AT TIME ZONE 'UTC' - interval '6 days'
       ]::timestamptz[]) AS d`,
      [id],
    );
    await t.pool.query("UPDATE links SET hits = 6, last_hit_at = now() WHERE id = $1", [id]);

    const res = await t.app.inject({ method: "GET", url: "/api/links/stat/stats" });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ slug: string; hits: number; last_hit_at: string; hits_by_day: Array<{ date: string; hits: number }> }>();
    expect(Object.keys(body).sort()).toEqual(["hits", "hits_by_day", "last_hit_at", "slug"]);
    expect(body.slug).toBe("stat");
    expect(body.hits).toBe(6);
    expect(body.last_hit_at).toMatch(ISO_MS);

    const today = new Date();
    const days = Array.from({ length: 7 }, (_, k) => {
      const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 6 + k));
      return d.toISOString().slice(0, 10);
    });
    expect(body.hits_by_day).toEqual(days.map((date, k) => ({ date, hits: k === 0 ? 2 : k === 6 ? 3 : 0 })));
  });

  it("a link without hits: last_hit_at null and seven zero days", async () => {
    await create({ url: "https://example.com/", slug: "quiet" });
    const body = (await t.app.inject({ method: "GET", url: "/api/links/quiet/stats" })).json<{
      last_hit_at: null;
      hits_by_day: Array<{ hits: number }>;
    }>();
    expect(body.last_hit_at).toBeNull();
    expect(body.hits_by_day.map((d) => d.hits)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it("404 not_found for an unknown slug", async () => {
    expectError(await t.app.inject({ method: "GET", url: "/api/links/nope/stats" }), 404, "not_found");
  });
});

describe("GET /api/stats", () => {
  it("counts links, hits, hits in the last 24 h and the top 5 (ties: slug asc)", async () => {
    await insertAt("aaa", "2026-01-01T00:00:00Z", 5);
    await insertAt("bbb", "2026-01-01T00:00:00Z", 7);
    await insertAt("ccc", "2026-01-01T00:00:00Z", 5);
    await insertAt("ddd", "2026-01-01T00:00:00Z", 1);
    await insertAt("eee", "2026-01-01T00:00:00Z", 0);
    await insertAt("fff", "2026-01-01T00:00:00Z", 9);
    const ids = (await t.pool.query<{ id: number }>("SELECT id FROM links WHERE slug = 'aaa'")).rows;
    await t.pool.query("INSERT INTO hits (link_id, at) VALUES ($1, now() - interval '1 hour'), ($1, now() - interval '25 hours')", [
      ids[0]?.id,
    ]);
    const res = await t.app.inject({ method: "GET", url: "/api/stats" });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ links: number; hits: number; hits_24h: number; top: Array<{ slug: string; hits: number; short_url: string }> }>();
    expect(body).toMatchObject({ links: 6, hits: 27, hits_24h: 1 });
    expect(body.top.map((l) => [l.slug, l.hits])).toEqual([
      ["fff", 9],
      ["bbb", 7],
      ["aaa", 5],
      ["ccc", 5],
      ["ddd", 1],
    ]);
    expect(body.top[0]?.short_url).toBe(`${BASE_URL}/r/fff`);
    expect(Object.keys(body.top[0] ?? {}).sort()).toEqual(["created_at", "hits", "last_hit_at", "short_url", "slug", "url"]);
  });

  it("hits_24h counts resolves made through the API", async () => {
    await create({ url: "https://example.com/", slug: "fresh" });
    await t.app.inject({ method: "GET", url: "/r/fresh" });
    await t.app.inject({ method: "GET", url: "/r/fresh" });
    expect((await t.app.inject({ method: "GET", url: "/api/stats" })).json()).toMatchObject({ links: 1, hits: 2, hits_24h: 2 });
  });

  it("is all zeros on an empty database", async () => {
    const res = await t.app.inject({ method: "GET", url: "/api/stats" });
    expect(res.json()).toEqual({ links: 0, hits: 0, hits_24h: 0, top: [] });
  });
});

describe("health, readiness, version", () => {
  it("/healthz 200 {status: ok}", async () => {
    const res = await t.app.inject({ method: "GET", url: "/healthz" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
  });

  it("/readyz 200 when the database is reachable and migrated", async () => {
    const res = await t.app.inject({ method: "GET", url: "/readyz" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
  });

  it("/readyz 503 not_ready when the database is not migrated", async () => {
    const db = await createTestDatabase();
    const pool = createPool(db.url);
    const app = buildApp({ config: loadConfig({}), pool });
    try {
      expectError(await app.inject({ method: "GET", url: "/readyz" }), 503, "not_ready");
    } finally {
      await app.close();
      await pool.end();
      await db.drop();
    }
  });

  it("/readyz 503 not_ready when the database is unreachable; /healthz still 200", async () => {
    const app = buildApp({ config: loadConfig({ DATABASE_URL: "postgres://x:y@127.0.0.1:1/none" }) });
    try {
      expectError(await app.inject({ method: "GET", url: "/readyz" }), 503, "not_ready");
      expect((await app.inject({ method: "GET", url: "/healthz" })).statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });

  it("/version reports the settings", async () => {
    const app = buildApp({
      config: loadConfig({ APP_VERSION: "3f9c2a1b7d4e", APP_COMMIT: "abc123", APP_ENV: "qa", TESTBED_PROJECT: "b" }),
    });
    const res = await app.inject({ method: "GET", url: "/version" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ version: "3f9c2a1b7d4e", commit: "abc123", env: "qa", project: "b" });
    await app.close();
  });

  it("/version defaults: unknown version/commit/env, project b", async () => {
    const app = buildApp({ config: loadConfig({}) });
    const res = await app.inject({ method: "GET", url: "/version" });
    expect(res.json()).toEqual({ version: "unknown", commit: "unknown", env: "unknown", project: "b" });
    await app.close();
  });

  it("/healthz needs no database at all", async () => {
    const app = buildApp({ config: loadConfig({}) });
    expect((await app.inject({ method: "GET", url: "/healthz" })).statusCode).toBe(200);
    await app.close();
  });

  it.each(["/healthz", "/readyz", "/version", "/api/stats", "/api/links"])(
    "GET %s answers application/json; charset=utf-8",
    async (url) => {
      const res = await t.app.inject({ method: "GET", url });
      expect(res.statusCode).toBe(200);
      expect(res.headers["content-type"]).toBe("application/json; charset=utf-8");
    },
  );
});

describe("error handling", () => {
  it("an API call without a database answers 500 internal_error", async () => {
    const app = buildApp({ config: loadConfig({}) });
    try {
      expectError(await app.inject({ method: "GET", url: "/api/stats" }), 500, "internal_error");
    } finally {
      await app.close();
    }
  });

  // TW-2 (reviews/tbb-api/tests.md). Section 2: errors always have the body {error, message}; recorded assumption: framework 4xx keep
  // their status with error bad_request.
  it("a framework 4xx (malformed percent-encoding in the path) keeps its status with error bad_request", async () => {
    for (const url of ["/api/links/%E0%A4%A", "/r/%E0%A4%A"]) {
      expectError(await t.app.inject({ method: "GET", url }), 400, "bad_request");
    }
  });

  it("a framework 4xx for a malformed URL still gets the CORS headers", async () => {
    const res = await t.app.inject({ method: "GET", url: "/r/%E0%A4%A", headers: { origin: "http://web.test" } });
    expectError(res, 400, "bad_request");
    expect(res.headers["access-control-allow-origin"]).toBe("http://web.test");
  });

  // TW-1 / CR-2 (reviews/tbb-api): FST_ERR_CTP_BODY_TOO_LARGE is not mapped to 400 invalid_url. Recorded assumption: framework 4xx such as 413 keep their status, error bad_request.
  it("a body over the size limit keeps its 413 status with error bad_request (recorded assumption)", async () => {
    const res = await t.app.inject({
      method: "POST",
      url: "/api/links",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ url: "https://example.com/" + "x".repeat(2 * 1024 * 1024) }),
    });
    expectError(res, 413, "bad_request");
  });

  it("a framework 4xx for a malformed URL gets no Allow-Origin for a disallowed origin, but Vary: Origin", async () => {
    const res = await t.app.inject({ method: "GET", url: "/api/links/%E0%A4%A", headers: { origin: "http://evil.test" } });
    expectError(res, 400, "bad_request");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    expect(String(res.headers.vary)).toContain("Origin");
  });

  // TW-3 (reviews/tbb-api/tests.md). Section 2: an unknown slug is 404 not_found. A slug longer than
  // Fastify's default parameter limit (100) cannot exist, so it is just another unknown slug.
  const longSlug = "a".repeat(101);
  it.each([
    ["resolve", `/r/${longSlug}`],
    ["link", `/api/links/${longSlug}`],
    ["link stats", `/api/links/${longSlug}/stats`],
  ])("an over-long (101-character) slug on %s is 404 not_found", async (_name, url) => {
    expectError(await t.app.inject({ method: "GET", url }), 404, "not_found");
  });

  // Third test pass on the CR-6 fix (FST_ERR_MAX_PARAM_LENGTH -> 404 in frameworkErrors).
  it("a 100-character slug (at the router limit) and a 101-character one both answer 404 not_found", async () => {
    for (const n of [100, 101]) {
      const slug = "b".repeat(n);
      expectError(await t.app.inject({ method: "GET", url: `/r/${slug}` }), 404, "not_found");
      expectError(await t.app.inject({ method: "GET", url: `/api/links/${slug}` }), 404, "not_found");
    }
  });

  it("an over-long slug 404 carries the CORS headers for an allowed origin and only Vary for another", async () => {
    const allowed = await t.app.inject({ method: "GET", url: `/r/${longSlug}`, headers: { origin: "http://web.test" } });
    expectError(allowed, 404, "not_found");
    expect(allowed.headers["access-control-allow-origin"]).toBe("http://web.test");
    expect(String(allowed.headers["access-control-expose-headers"])).toContain("Location");
    const other = await t.app.inject({ method: "GET", url: `/api/links/${longSlug}`, headers: { origin: "http://evil.test" } });
    expectError(other, 404, "not_found");
    expect(other.headers["access-control-allow-origin"]).toBeUndefined();
    expect(String(other.headers.vary)).toContain("Origin");
  });

  // Since CR-7 an over-long slug is routed, so it gets the unknown-slug message; the fallback's
  // path message is checked in the maxParamLength test below.
  it("an over-long slug 404 message names the slug without the query string", async () => {
    const res = await t.app.inject({ method: "GET", url: `/r/${longSlug}?token=fictitious-secret` });
    expectError(res, 404, "not_found");
    const { message } = res.json<{ message: string }>();
    expect(message).toContain(longSlug);
    expect(message).not.toContain("fictitious-secret");
  });

  it("HEAD with an over-long slug is 404 and records nothing", async () => {
    const res = await t.app.inject({ method: "HEAD", url: `/r/${longSlug}` });
    expect(res.statusCode).toBe(404);
    const { rows } = await t.pool.query("SELECT count(*)::int AS n FROM hits");
    expect(rows).toEqual([{ n: 0 }]);
  });

  // CR-7 / TW-4: maxParamLength is raised to 16384, so the slugs above are routed. A longer one only
  // reaches the app through inject (Node's HTTP parser rejects such a request line): the defensive
  // FST_ERR_MAX_PARAM_LENGTH fallback still answers 404 not_found with CORS.
  it("a slug over maxParamLength (16385 characters, inject only) is still 404 not_found with CORS", async () => {
    const slug = "c".repeat(16385);
    const res = await t.app.inject({
      method: "GET",
      url: `/r/${slug}?token=fictitious-secret`,
      headers: { origin: "http://web.test" },
    });
    expectError(res, 404, "not_found");
    expect(res.headers["access-control-allow-origin"]).toBe("http://web.test");
    const { message } = res.json<{ message: string }>();
    expect(message).toContain(`/r/${slug}`);
    expect(message).not.toContain("fictitious-secret");
  });

  // Fourth test pass (CR-7 boundary): a slug of exactly maxParamLength (16384) is still routed, so it
  // gets the route's own unknown-slug message; one character more falls back to the framework mapping.
  it("a slug of exactly maxParamLength (16384) is routed; 16385 uses the fallback", async () => {
    const atLimit = await t.app.inject({ method: "GET", url: `/r/${"d".repeat(16384)}` });
    expectError(atLimit, 404, "not_found");
    expect(atLimit.json<{ message: string }>().message).toBe(`no link ${"d".repeat(16384)}`);
    const wrongMethod = await t.app.inject({ method: "DELETE", url: `/r/${"d".repeat(16384)}` });
    expectError(wrongMethod, 405, "method_not_allowed");
    const over = await t.app.inject({ method: "GET", url: `/r/${"d".repeat(16385)}` });
    expectError(over, 404, "not_found");
    expect(over.json<{ message: string }>().message).toBe(`no route for GET /r/${"d".repeat(16385)}`);
  });

  // Fourth test pass: the maxParamLength comment relies on Node's HTTP parser. Over a real socket, a
  // long (but parseable) slug is routed to the normal 404, and a request line over Node's default
  // max header size (16384 bytes) is rejected by Node before Fastify routes it.
  it("over real HTTP a 4000-character slug is 404 not_found and an over-size request line never reaches the router", async () => {
    const { createConnection } = await import("node:net");
    const app = buildApp({ config: t.config, pool: t.pool });
    await app.listen({ port: 0, host: "127.0.0.1" });
    try {
      const address = app.server.address();
      if (address === null || typeof address === "string") throw new Error("no port");
      const raw = (path: string) =>
        new Promise<string>((resolve, reject) => {
          const socket = createConnection(address.port, "127.0.0.1");
          let data = "";
          socket.on("data", (chunk) => (data += chunk.toString()));
          socket.on("end", () => resolve(data));
          socket.on("close", () => resolve(data));
          socket.on("error", reject);
          socket.write(`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n`);
        });
      const long = await raw(`/r/${"e".repeat(4000)}`);
      expect(long.split("\r\n")[0]).toBe("HTTP/1.1 404 Not Found");
      expect(long).toContain('"error":"not_found"');
      expect(long).toContain(`no link ${"e".repeat(4000)}`);

      const tooLong = await raw(`/r/${"e".repeat(16400)}`);
      const status = tooLong.split("\r\n")[0];
      // Node answers 431 (header overflow); in no case the router's 404 for an unknown slug.
      expect(status).toMatch(/^HTTP\/1\.1 4\d\d /);
      expect(status).not.toContain("404");
      expect(tooLong).not.toContain("no route for");
    } finally {
      await app.close();
    }
  });

  it("other framework errors are not turned into 404 by the over-long slug mapping", async () => {
    // Malformed percent-encoding in a slug: still the framework's 400, not 404.
    expectError(await t.app.inject({ method: "GET", url: "/r/%E0%A4%A" }), 400, "bad_request");
  });

  it("an invalid content length keeps its status with error bad_request", async () => {
    const res = await t.app.inject({
      method: "POST",
      url: "/api/links",
      headers: { "content-type": "application/json", "content-length": "3" },
      payload: JSON.stringify({ url: "https://example.com/" }),
    });
    // FST_ERR_CTP_INVALID_CONTENT_LENGTH (400): keeps its status, error bad_request, not invalid_url.
    expectError(res, 400, "bad_request");
  });
});

describe("unknown paths and wrong methods", () => {
  it.each(["/", "/nope", "/api", "/api/links/a/b/c", "/r", "/api/stats/x"])("GET %s -> 404 not_found", async (url) => {
    expectError(await t.app.inject({ method: "GET", url }), 404, "not_found");
  });

  it.each([
    ["DELETE", "/api/links"],
    ["PUT", "/api/links"],
    ["POST", "/api/links/x"],
    ["DELETE", "/api/links/x"],
    ["PATCH", "/api/links/x/stats"],
    ["POST", "/api/stats"],
    ["POST", "/r/x"],
    ["DELETE", "/healthz"],
    ["POST", "/readyz"],
    ["PUT", "/version"],
  ])("%s %s -> 405 method_not_allowed with Allow", async (method, url) => {
    const res = await t.app.inject({ method: method as "GET", url });
    expectError(res, 405, "method_not_allowed");
    expect(res.headers.allow).toContain("GET");
  });

  it.each([
    ["PUT", "/api/links"],
    ["PATCH", "/api/links"],
    ["DELETE", "/api/links/x"],
  ])("%s %s with a malformed JSON body -> 405 method_not_allowed, not 400 (CR-3)", async (method, url) => {
    const res = await t.app.inject({
      method: method as "GET",
      url,
      headers: { "content-type": "application/json" },
      payload: "{nope",
    });
    expectError(res, 405, "method_not_allowed");
    expect(res.headers.allow).toContain("GET");
  });

  // Second test pass on the CR-3 fix: 405 is answered before the body is parsed at all.
  it("wrong method with an unsupported content type is 405, not 400 invalid_url", async () => {
    const res = await t.app.inject({
      method: "PUT",
      url: "/api/links",
      headers: { "content-type": "application/xml" },
      payload: "<url>https://example.com/</url>",
    });
    expectError(res, 405, "method_not_allowed");
  });

  it("wrong method with a body over the size limit is 405, not 413", async () => {
    const res = await t.app.inject({
      method: "PATCH",
      url: "/api/links/x",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ url: "https://example.com/" + "x".repeat(2 * 1024 * 1024) }),
    });
    expectError(res, 405, "method_not_allowed");
  });

  it("405 for a wrong method with a body changes nothing in the database", async () => {
    const res = await t.app.inject({
      method: "PUT",
      url: "/api/links",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ url: "https://example.com/", slug: "not-made" }),
    });
    expectError(res, 405, "method_not_allowed");
    const { rows } = await t.pool.query("SELECT count(*)::int AS n FROM links");
    expect(rows).toEqual([{ n: 0 }]);
  });

  it("405 Allow lists exactly the route's methods plus HEAD and OPTIONS", async () => {
    const list = await t.app.inject({ method: "DELETE", url: "/api/links" });
    expect(String(list.headers.allow).split(", ").sort()).toEqual(["GET", "HEAD", "OPTIONS", "POST"]);
    const resolve = await t.app.inject({ method: "POST", url: "/r/x" });
    expect(String(resolve.headers.allow).split(", ").sort()).toEqual(["GET", "HEAD", "OPTIONS"]);
  });

  it.each([
    ["POST", "/nope"],
    ["DELETE", "/api"],
    ["PUT", "/r"],
  ])("%s %s (unknown path, any method) -> 404 not_found", async (method, url) => {
    expectError(await t.app.inject({ method: method as "GET", url }), 404, "not_found");
  });

  // CR-5: every method Fastify routes besides the route's own answers 405, not 404.
  it.each([
    ["TRACE", "/api/links", {}],
    ["TRACE", "/r/x", {}],
    ["TRACE", "/healthz", {}],
    ["QUERY", "/api/links", {}],
    ["QUERY", "/api/links/x/stats", { "content-type": "application/json" }],
  ])("%s %s -> 405 method_not_allowed with Allow (CR-5)", async (method, url, headers) => {
    const res = await t.app.inject({ method: method as "GET", url, headers });
    expectError(res, 405, "method_not_allowed");
    expect(res.headers.allow).toContain("GET");
    expect(res.headers.allow).not.toContain(method);
  });

  // Third test pass on CR-5: the full method x known-path matrix. Every method Fastify 5 routes is
  // either the route's own (or HEAD for a GET route), the OPTIONS preflight, or 405 with an exact Allow.
  const ROUTED_METHODS = ["GET", "HEAD", "TRACE", "DELETE", "OPTIONS", "PATCH", "PUT", "POST", "QUERY"];
  const KNOWN_PATHS: [string, string[]][] = [
    ["/api/links", ["GET", "POST"]],
    ["/api/links/x", ["GET"]],
    ["/api/links/x/stats", ["GET"]],
    ["/api/stats", ["GET"]],
    ["/r/x", ["GET"]],
    ["/healthz", ["GET"]],
    ["/readyz", ["GET"]],
    ["/version", ["GET"]],
  ];
  it("the routed method set is the one the 405 matrix below assumes", () => {
    expect([...t.app.supportedMethods].sort()).toEqual([...ROUTED_METHODS].sort());
  });
  it.each(KNOWN_PATHS.flatMap(([url, own]) => ROUTED_METHODS.filter((m) => !own.includes(m) && m !== "HEAD" && m !== "OPTIONS").map((m) => [m, url, own] as const)))(
    "%s %s -> 405 with exactly its own methods, HEAD and OPTIONS in Allow",
    async (method, url, own) => {
      const res = await t.app.inject({ method: method as "GET", url, headers: { "content-type": "application/json" }, payload: "{}" });
      expectError(res, 405, "method_not_allowed");
      expect(String(res.headers.allow).split(", ").sort()).toEqual([...own, "HEAD", "OPTIONS"].sort());
    },
  );

  // Section 2: wrong method on a known path is 405, whatever the slug (see the next test). An
  // over-long slug is an unknown slug (CR-6), so the method rule still applies.
  it("wrong method with an over-long (101-character) slug is 405, like any unknown slug", async () => {
    const res = await t.app.inject({ method: "DELETE", url: `/r/${"a".repeat(101)}` });
    expectError(res, 405, "method_not_allowed");
  });

  // Fourth test pass: TW-4 on the other two slug routes, with the route's exact Allow header.
  it.each([
    ["PUT", `/api/links/${"a".repeat(101)}`],
    ["DELETE", `/api/links/${"a".repeat(101)}/stats`],
    ["POST", `/r/${"a".repeat(101)}`],
  ])("%s %s (over-long slug) is 405 with Allow GET, HEAD, OPTIONS", async (method, url) => {
    const res = await t.app.inject({ method: method as "PUT", url });
    expectError(res, 405, "method_not_allowed");
    expect(res.headers.allow).toBe("GET, HEAD, OPTIONS");
  });

  it("wrong method on a known path is 405 even for a slug that does not exist", async () => {
    expectError(await t.app.inject({ method: "DELETE", url: "/r/does-not-exist" }), 405, "method_not_allowed");
  });

  it("405 on /api/links lists GET and POST in Allow", async () => {
    const res = await t.app.inject({ method: "DELETE", url: "/api/links" });
    expect(String(res.headers.allow).split(", ")).toEqual(expect.arrayContaining(["GET", "POST"]));
  });
});

describe("CORS", () => {
  it("answers Access-Control-Allow-Origin for an allowed origin", async () => {
    const res = await t.app.inject({ method: "GET", url: "/api/stats", headers: { origin: "http://web.test" } });
    expect(res.headers["access-control-allow-origin"]).toBe("http://web.test");
    expect(res.headers.vary).toContain("Origin");
    const other = await t.app.inject({ method: "GET", url: "/api/links", headers: { origin: "http://other.test" } });
    expect(other.headers["access-control-allow-origin"]).toBe("http://other.test");
  });

  it("also on errors (the frontend shows API errors)", async () => {
    const res = await create({ url: "nope" });
    expect(res.statusCode).toBe(400);
    const withOrigin = await t.app.inject({ method: "POST", url: "/api/links", headers: { origin: "http://web.test" }, payload: { url: "x" } });
    expect(withOrigin.headers["access-control-allow-origin"]).toBe("http://web.test");
  });

  it("no Access-Control-Allow-Origin for an origin not in CORS_ORIGINS", async () => {
    const res = await t.app.inject({ method: "GET", url: "/api/stats", headers: { origin: "http://evil.test" } });
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("answers a preflight for POST /api/links", async () => {
    const res = await t.app.inject({
      method: "OPTIONS",
      url: "/api/links",
      headers: { origin: "http://web.test", "access-control-request-method": "POST", "access-control-request-headers": "content-type" },
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe("http://web.test");
    expect(res.headers["access-control-allow-methods"]).toContain("POST");
    expect(String(res.headers["access-control-allow-headers"]).toLowerCase()).toContain("content-type");
  });

  it("exposes Location to an allowed origin (the frontend reads it after POST)", async () => {
    const res = await t.app.inject({
      method: "POST",
      url: "/api/links",
      headers: { origin: "http://web.test" },
      payload: { url: "https://example.com", slug: "cors-made" },
    });
    expect(res.statusCode).toBe(201);
    expect(String(res.headers["access-control-expose-headers"])).toContain("Location");
  });

  it("answers CORS on 404 and 405 too", async () => {
    const notFound = await t.app.inject({ method: "GET", url: "/api/links/none", headers: { origin: "http://web.test" } });
    expect(notFound.statusCode).toBe(404);
    expect(notFound.headers["access-control-allow-origin"]).toBe("http://web.test");
    const wrong = await t.app.inject({ method: "DELETE", url: "/api/links", headers: { origin: "http://web.test" } });
    expect(wrong.statusCode).toBe(405);
    expect(wrong.headers["access-control-allow-origin"]).toBe("http://web.test");
  });

  it("matches origins exactly (no prefix, case or trailing-slash match)", async () => {
    for (const origin of ["http://web.test.evil", "http://web.test/", "HTTP://WEB.TEST", "https://web.test"]) {
      const res = await t.app.inject({ method: "GET", url: "/api/stats", headers: { origin } });
      expect(res.headers["access-control-allow-origin"], origin).toBeUndefined();
    }
  });

  it("a preflight from a disallowed origin gets no Allow-Origin", async () => {
    const res = await t.app.inject({
      method: "OPTIONS",
      url: "/api/links",
      headers: { origin: "http://evil.test", "access-control-request-method": "POST" },
    });
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  // CR-4: a preflight is answered before the body is parsed; body errors never become invalid_url.
  it.each([
    ["a malformed JSON body", "/api/links", "application/json", "{nope"],
    ["an unsupported content type", "/api/links", "application/xml", "<url>https://example.com/</url>"],
    ["a malformed JSON body", "/r/x", "application/json", "{nope"],
  ])("OPTIONS with %s on %s is the 204 preflight, not 400 (CR-4)", async (_what, url, contentType, payload) => {
    const res = await t.app.inject({
      method: "OPTIONS",
      url,
      headers: { origin: "http://web.test", "access-control-request-method": "GET", "content-type": contentType },
      payload,
    });
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
    expect(res.headers["access-control-allow-origin"]).toBe("http://web.test");
    expect(res.headers["access-control-allow-methods"]).toContain("GET");
  });

  // CR-7: an over-long (101-character) slug is routed like any other, so its preflight is the 204.
  it.each([`/r/${"a".repeat(101)}`, `/api/links/${"a".repeat(101)}`, `/api/links/${"a".repeat(101)}/stats`])(
    "OPTIONS %s (over-long slug) is the 204 preflight (CR-7)",
    async (url) => {
      const res = await t.app.inject({
        method: "OPTIONS",
        url,
        headers: { origin: "http://web.test", "access-control-request-method": "GET" },
      });
      expect(res.statusCode).toBe(204);
      expect(res.body).toBe("");
      expect(res.headers["access-control-allow-origin"]).toBe("http://web.test");
      expect(res.headers["access-control-allow-methods"]).toBe("GET");
      expect(res.headers.allow).toBe("GET, HEAD, OPTIONS");
    },
  );

  // Third test pass on CR-4: the preflight (now answered in onRequest) on every known path, with a
  // body that the parser would reject, keeps the exact headers.
  it.each([
    ["/api/links", "GET, POST", "GET, POST, HEAD, OPTIONS"],
    ["/api/links/x", "GET", "GET, HEAD, OPTIONS"],
    ["/api/links/x/stats", "GET", "GET, HEAD, OPTIONS"],
    ["/api/stats", "GET", "GET, HEAD, OPTIONS"],
    ["/r/x", "GET", "GET, HEAD, OPTIONS"],
    ["/healthz", "GET", "GET, HEAD, OPTIONS"],
    ["/readyz", "GET", "GET, HEAD, OPTIONS"],
    ["/version", "GET", "GET, HEAD, OPTIONS"],
  ])("OPTIONS %s with a malformed body: 204 with exact preflight headers", async (url, allowMethods, allow) => {
    const res = await t.app.inject({
      method: "OPTIONS",
      url,
      headers: { origin: "http://web.test", "access-control-request-method": "GET", "content-type": "application/json" },
      payload: "{nope",
    });
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
    expect(res.headers["access-control-allow-methods"]).toBe(allowMethods);
    expect(res.headers.allow).toBe(allow);
    expect(res.headers["access-control-allow-headers"]).toBe("Content-Type");
    expect(res.headers["access-control-max-age"]).toBe("600");
    expect(res.headers["access-control-allow-origin"]).toBe("http://web.test");
  });

  it("OPTIONS with a body over the size limit is the 204 preflight, not 413", async () => {
    const res = await t.app.inject({
      method: "OPTIONS",
      url: "/api/links",
      headers: { origin: "http://web.test", "access-control-request-method": "POST", "content-type": "application/json" },
      payload: JSON.stringify({ url: "https://example.com/" + "x".repeat(2 * 1024 * 1024) }),
    });
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
  });

  it("OPTIONS with a JSON body creates nothing", async () => {
    const res = await t.app.inject({
      method: "OPTIONS",
      url: "/api/links",
      headers: { origin: "http://web.test", "content-type": "application/json" },
      payload: JSON.stringify({ url: "https://example.com/", slug: "not-made" }),
    });
    expect(res.statusCode).toBe(204);
    const { rows } = await t.pool.query("SELECT count(*)::int AS n FROM links");
    expect(rows).toEqual([{ n: 0 }]);
  });

  it("OPTIONS on an unknown path is 404 not_found (recorded assumption)", async () => {
    expectError(await t.app.inject({ method: "OPTIONS", url: "/nope", headers: { origin: "http://web.test" } }), 404, "not_found");
  });

  it("CORS_ORIGINS unset (default): no CORS headers at all", async () => {
    const app = buildApp({ config: loadConfig({}) });
    const res = await app.inject({ method: "GET", url: "/healthz", headers: { origin: "http://web.test" } });
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    await app.close();
  });
});
