// Migrations and the baseline dataset (testbed-spec sections 3 and 4), through the library and the CLI.
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app.js";
import { main } from "../src/cli.js";
import { loadConfig } from "../src/config.js";
import { createPool } from "../src/db.js";
import { isMigrated, migrate, MIGRATIONS_DIR } from "../src/migrate.js";
import { seedIfEmpty, seedReset, SeedRefused } from "../src/seed.js";
import { createTestDatabase, type TestDatabase } from "./db.js";

async function checkValues(pool: pg.Pool) {
  const links = await pool.query<{ n: number; s: number }>("SELECT count(*)::int AS n, sum(hits)::int AS s FROM links");
  const hits = await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM hits");
  return { links: links.rows[0]?.n, sum: links.rows[0]?.s, hits: hits.rows[0]?.n };
}

describe("migrate", () => {
  let db: TestDatabase;
  let pool: pg.Pool;
  beforeAll(async () => {
    db = await createTestDatabase();
    pool = createPool(db.url);
  });
  afterAll(async () => {
    await pool.end();
    await db.drop();
  });

  it("creates links and hits exactly as in section 3, and is idempotent", async () => {
    expect(await isMigrated(pool)).toBe(false);
    expect(await migrate(pool)).toEqual(["001_links_hits.sql"]);
    expect(await migrate(pool)).toEqual([]);
    expect(await isMigrated(pool)).toBe(true);

    const cols = await pool.query(
      `SELECT table_name, column_name, data_type, is_nullable, column_default
       FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('links', 'hits')
       ORDER BY table_name, ordinal_position`,
    );
    expect(cols.rows.map((c: Record<string, string | null>) => [c.table_name, c.column_name, c.data_type, c.is_nullable])).toEqual([
      ["hits", "id", "bigint", "NO"],
      ["hits", "link_id", "bigint", "NO"],
      ["hits", "at", "timestamp with time zone", "NO"],
      ["hits", "user_agent", "text", "YES"],
      ["hits", "referrer", "text", "YES"],
      ["links", "id", "bigint", "NO"],
      ["links", "slug", "text", "NO"],
      ["links", "url", "text", "NO"],
      ["links", "created_at", "timestamp with time zone", "NO"],
      ["links", "hits", "bigint", "NO"],
      ["links", "last_hit_at", "timestamp with time zone", "YES"],
    ]);
    const defaults = Object.fromEntries(
      cols.rows.map((c: Record<string, string | null>) => [`${c.table_name}.${c.column_name}`, c.column_default]),
    );
    expect(defaults["links.id"]).toMatch(/^nextval/);
    expect(defaults["hits.id"]).toMatch(/^nextval/);
    expect(defaults["links.created_at"]).toBe("now()");
    expect(defaults["hits.at"]).toBe("now()");
    expect(defaults["links.hits"]).toBe("0");

    const constraints = await pool.query(
      `SELECT conrelid::regclass::text AS t, contype, pg_get_constraintdef(oid) AS def
       FROM pg_constraint WHERE conrelid IN ('links'::regclass, 'hits'::regclass) ORDER BY 1, 2, 3`,
    );
    expect(constraints.rows).toEqual([
      { t: "hits", contype: "f", def: "FOREIGN KEY (link_id) REFERENCES links(id)" },
      { t: "hits", contype: "p", def: "PRIMARY KEY (id)" },
      { t: "links", contype: "p", def: "PRIMARY KEY (id)" },
      { t: "links", contype: "u", def: "UNIQUE (slug)" },
    ]);
    const idx = await pool.query<{ indexdef: string }>("SELECT indexdef FROM pg_indexes WHERE indexname = 'hits_link_at'");
    expect(idx.rows[0]?.indexdef).toContain("ON public.hits USING btree (link_id, at)");
  });
});

describe("migrate: failures and concurrency", () => {
  let db: TestDatabase;
  let pool: pg.Pool;
  let dir: string;
  beforeAll(async () => {
    db = await createTestDatabase();
    pool = createPool(db.url);
    dir = mkdtempSync(join(tmpdir(), "shortlinks-migrations-"));
  });
  afterAll(async () => {
    rmSync(dir, { recursive: true, force: true });
    await pool.end();
    await db.drop();
  });

  it("concurrent runs apply each migration once", async () => {
    const results = await Promise.all([migrate(pool), migrate(pool), migrate(pool)]);
    expect(results.flat()).toEqual(["001_links_hits.sql"]);
    const { rows } = await pool.query("SELECT name FROM schema_migrations");
    expect(rows).toEqual([{ name: "001_links_hits.sql" }]);
  });

  it("a failing migration is rolled back, not recorded, and leaves the database not ready", async () => {
    copyFileSync(join(MIGRATIONS_DIR, "001_links_hits.sql"), join(dir, "001_links_hits.sql"));
    writeFileSync(join(dir, "002_broken.sql"), "CREATE TABLE half_done (id int);\nSELECT * FROM no_such_table;\n");
    writeFileSync(join(dir, "README.txt"), "not a migration");
    await expect(migrate(pool, dir)).rejects.toThrow(/migration 002_broken\.sql failed/);
    const half = await pool.query<{ t: string | null }>("SELECT to_regclass('public.half_done')::text AS t");
    expect(half.rows[0]?.t).toBeNull();
    const { rows } = await pool.query("SELECT name FROM schema_migrations ORDER BY name");
    expect(rows).toEqual([{ name: "001_links_hits.sql" }]);
    expect(await isMigrated(pool, dir)).toBe(false);
    // The advisory lock was released: a later run is not blocked.
    expect(await migrate(pool)).toEqual([]);
  });

  it("/readyz is 503 while a migration file is not applied", async () => {
    // Uses the real app with the default migrations dir: all applied -> 200.
    const app = buildApp({ config: loadConfig({}), pool });
    try {
      expect((await app.inject({ method: "GET", url: "/readyz" })).statusCode).toBe(200);
      await pool.query("DELETE FROM schema_migrations");
      expect((await app.inject({ method: "GET", url: "/readyz" })).statusCode).toBe(503);
    } finally {
      await pool.query("INSERT INTO schema_migrations (name) VALUES ('001_links_hits.sql')");
      await app.close();
    }
  });
});

describe("baseline seed: transactions and concurrency", () => {
  let db: TestDatabase;
  let pool: pg.Pool;
  beforeAll(async () => {
    db = await createTestDatabase();
    pool = createPool(db.url);
    await migrate(pool);
  });
  afterAll(async () => {
    await pool.end();
    await db.drop();
  });

  it("concurrent --if-empty runs load the baseline exactly once", async () => {
    const loaded = await Promise.all([seedIfEmpty(pool), seedIfEmpty(pool), seedIfEmpty(pool)]);
    expect(loaded.filter(Boolean)).toHaveLength(1);
    expect(await checkValues(pool)).toEqual({ links: 50, sum: 12750, hits: 12750 });
  });

  it("--reset is one transaction: a failing load keeps the old data", async () => {
    await pool.query("INSERT INTO links (slug, url) VALUES ('survivor', 'https://e.org')");
    await pool.query("ALTER TABLE hits ADD CONSTRAINT no_hits CHECK (false) NOT VALID");
    try {
      await expect(seedReset(pool, "dev")).rejects.toThrow();
    } finally {
      await pool.query("ALTER TABLE hits DROP CONSTRAINT no_hits");
    }
    expect(await checkValues(pool)).toEqual({ links: 51, sum: 12750, hits: 12750 });
    expect((await pool.query("SELECT 1 FROM links WHERE slug = 'survivor'")).rowCount).toBe(1);
  });

  it("--if-empty is one transaction: a failing load leaves links empty", async () => {
    await pool.query("TRUNCATE hits, links RESTART IDENTITY");
    await pool.query("ALTER TABLE hits ADD CONSTRAINT no_hits CHECK (false) NOT VALID");
    try {
      await expect(seedIfEmpty(pool)).rejects.toThrow();
    } finally {
      await pool.query("ALTER TABLE hits DROP CONSTRAINT no_hits");
    }
    expect(await checkValues(pool)).toEqual({ links: 0, sum: null, hits: 0 });
    expect(await seedIfEmpty(pool)).toBe(true);
    expect(await checkValues(pool)).toEqual({ links: 50, sum: 12750, hits: 12750 });
  });
});

describe("baseline seed", () => {
  let db: TestDatabase;
  let pool: pg.Pool;
  beforeAll(async () => {
    db = await createTestDatabase();
    pool = createPool(db.url);
    await migrate(pool);
  });
  afterAll(async () => {
    await pool.end();
    await db.drop();
  });

  it("--if-empty loads the check values: 50 links, 12750 hits", async () => {
    expect(await seedIfEmpty(pool)).toBe(true);
    expect(await checkValues(pool)).toEqual({ links: 50, sum: 12750, hits: 12750 });
  });

  it("has the exact rows of section 4 (slugs, urls, times, ids in insertion order)", async () => {
    const links = await pool.query<{ id: number; slug: string; url: string; created_at: Date; hits: number; last_hit_at: Date }>(
      "SELECT id, slug, url, created_at, hits, last_hit_at FROM links ORDER BY id",
    );
    links.rows.forEach((l, k) => {
      const i = k + 1;
      const nnn = String(i).padStart(3, "0");
      const created = Date.UTC(2026, 0, 1) + i * 3_600_000;
      expect(l).toEqual({
        id: i,
        slug: `seed-${nnn}`,
        url: `https://example.com/seed/${nnn}`,
        created_at: new Date(created),
        hits: 10 * i,
        last_hit_at: new Date(created + (10 * i - 1) * 60_000),
      });
    });
    const first = await pool.query("SELECT id, link_id, at, user_agent, referrer FROM hits ORDER BY id LIMIT 11");
    expect(first.rows[0]).toEqual({
      id: 1,
      link_id: 1,
      at: new Date("2026-01-01T01:00:00Z"),
      user_agent: "testbed-seed",
      referrer: null,
    });
    expect(first.rows[9]).toMatchObject({ id: 10, link_id: 1, at: new Date("2026-01-01T01:09:00Z") });
    expect(first.rows[10]).toMatchObject({ id: 11, link_id: 2, at: new Date("2026-01-01T02:00:00Z") });
    const last = await pool.query("SELECT id, link_id, at FROM hits ORDER BY id DESC LIMIT 1");
    expect(last.rows[0]).toEqual({ id: 12750, link_id: 50, at: new Date(Date.UTC(2026, 0, 1) + 50 * 3_600_000 + 499 * 60_000) });
    const order = await pool.query(
      "SELECT count(*)::int AS n FROM hits a JOIN hits b ON b.id = a.id + 1 WHERE (b.link_id, b.at) < (a.link_id, a.at)",
    );
    expect(order.rows[0]).toEqual({ n: 0 });
  });

  it("top of /api/stats is seed-050 (500) ... seed-046 (460)", async () => {
    const app = buildApp({ config: loadConfig({}), pool });
    const res = await app.inject({ method: "GET", url: "/api/stats" });
    await app.close();
    const body = res.json<{ links: number; hits: number; top: Array<{ slug: string; hits: number }> }>();
    expect(body.links).toBe(50);
    expect(body.hits).toBe(12750);
    expect(body.top.map((l) => [l.slug, l.hits])).toEqual([
      ["seed-050", 500],
      ["seed-049", 490],
      ["seed-048", 480],
      ["seed-047", 470],
      ["seed-046", 460],
    ]);
  });

  it("--if-empty does nothing when links is not empty", async () => {
    await pool.query("INSERT INTO links (slug, url) VALUES ('extra', 'https://e.org')");
    expect(await seedIfEmpty(pool)).toBe(false);
    expect(await checkValues(pool)).toEqual({ links: 51, sum: 12750, hits: 12750 });
  });

  it("--reset empties links and hits and reloads the baseline with ids from 1 (dev only)", async () => {
    await seedReset(pool, "dev");
    expect(await checkValues(pool)).toEqual({ links: 50, sum: 12750, hits: 12750 });
    const ids = await pool.query("SELECT min(id)::int AS lo, max(id)::int AS hi FROM links");
    expect(ids.rows[0]).toEqual({ lo: 1, hi: 50 });
  });

  it.each(["qa", "prod", "", "DEV"])("--reset refuses for APP_ENV=%j and changes nothing", async (env) => {
    await pool.query("INSERT INTO links (slug, url) VALUES ('keep-me', 'https://e.org') ON CONFLICT DO NOTHING");
    await expect(seedReset(pool, env)).rejects.toBeInstanceOf(SeedRefused);
    const { rows } = await pool.query("SELECT count(*)::int AS n FROM links WHERE slug = 'keep-me'");
    expect(rows[0]).toEqual({ n: 1 });
  });
});

describe("CLI migrate and seed", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(async () => {
    await db.drop();
  });

  it("migrate, seed --if-empty, seed --reset; --reset exits 2 unless APP_ENV=dev", async () => {
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const stdout = vi.spyOn(process.stdout, "write");
    try {
      expect(await main(["migrate"], { DATABASE_URL: db.url })).toBe(0);
      expect(await main(["migrate"], { DATABASE_URL: db.url })).toBe(0);
      expect(await main(["seed", "--if-empty"], { DATABASE_URL: db.url })).toBe(0);
      expect(await main(["seed", "--if-empty"], { DATABASE_URL: db.url })).toBe(0);

      const pool = createPool(db.url);
      try {
        expect(await checkValues(pool)).toEqual({ links: 50, sum: 12750, hits: 12750 });
        await pool.query("INSERT INTO links (slug, url) VALUES ('mine', 'https://e.org')");

        for (const env of [{}, { APP_ENV: "qa" }, { APP_ENV: "prod" }]) {
          expect(await main(["seed", "--reset"], { DATABASE_URL: db.url, ...env })).toBe(2);
        }
        expect(stderr).toHaveBeenCalledWith(expect.stringContaining("seed --reset refused"));
        expect((await pool.query("SELECT 1 FROM links WHERE slug = 'mine'")).rowCount).toBe(1);

        expect(await main(["seed", "--reset"], { DATABASE_URL: db.url, APP_ENV: "dev" })).toBe(0);
        expect((await pool.query("SELECT 1 FROM links WHERE slug = 'mine'")).rowCount).toBe(0);
        expect(await checkValues(pool)).toEqual({ links: 50, sum: 12750, hits: 12750 });
      } finally {
        await pool.end();
      }
      expect(stdout).not.toHaveBeenCalled();
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("seed --reset refuses outside dev even without a database", async () => {
    vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      expect(await main(["seed", "--reset"], { APP_ENV: "prod" })).toBe(2);
    } finally {
      vi.restoreAllMocks();
    }
  });
});
