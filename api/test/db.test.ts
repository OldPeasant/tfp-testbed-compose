// Tests of the test-database helper (test/db.ts) on the run's disposable Postgres (test/setup.ts).
import pg from "pg";
import { describe, expect, inject, it } from "vitest";
import { createTestDatabase } from "./db.js";

async function withClient<T>(url: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function databaseExists(name: string): Promise<boolean> {
  const res = await withClient(inject("pgAdminUrl"), (c) =>
    c.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]),
  );
  return res.rowCount === 1;
}

function dbName(url: string): string {
  return new URL(url).pathname.slice(1);
}

describe("createTestDatabase", () => {
  it("gives each call its own database, isolated from the others", async () => {
    const a = await createTestDatabase();
    const b = await createTestDatabase();
    try {
      expect(dbName(a.url)).not.toBe(dbName(b.url));
      expect(dbName(a.url)).toMatch(/^test_[0-9a-f]{12}$/);

      await withClient(a.url, async (c) => {
        await c.query("CREATE TABLE fictitious_links (code text PRIMARY KEY)");
        await c.query("INSERT INTO fictitious_links VALUES ('abc123')");
      });
      const inB = await withClient(b.url, (c) =>
        c.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'"),
      );
      expect(inB.rows).toEqual([]);
    } finally {
      await a.drop();
      await b.drop();
    }
  });

  it("keeps the credentials and host of the admin URL", async () => {
    const db = await createTestDatabase();
    try {
      const admin = new URL(inject("pgAdminUrl"));
      const url = new URL(db.url);
      expect(url.host).toBe(admin.host);
      expect(url.username).toBe(admin.username);
      expect(url.password).toBe(admin.password);
    } finally {
      await db.drop();
    }
  });

  it("drop removes the database even while a connection is still open, and is idempotent", async () => {
    const db = await createTestDatabase();
    const name = dbName(db.url);
    expect(await databaseExists(name)).toBe(true);

    const leftover = new pg.Client({ connectionString: db.url });
    leftover.on("error", () => undefined); // terminated by DROP ... WITH (FORCE)
    await leftover.connect();
    try {
      await db.drop();
      expect(await databaseExists(name)).toBe(false);
      await expect(db.drop()).resolves.toBeUndefined();
    } finally {
      await leftover.end().catch(() => undefined);
    }
  });
});
