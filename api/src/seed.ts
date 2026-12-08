// Synthetic baseline dataset (testbed-spec section 4): 50 links `seed-001`..`seed-050`, link i has
// 10*i hits one minute apart. Inserted links by i, hits by i then j, so ids match project (a).
import type pg from "pg";

// Serializes concurrent seed runs (e.g. two deploys racing on `seed --if-empty`).
const LOCK_KEY = 0x5e1f_5eed;

const INSERT_LINKS = `
  INSERT INTO links (slug, url, created_at, hits, last_hit_at)
  SELECT 'seed-' || lpad(i::text, 3, '0'),
         'https://example.com/seed/' || lpad(i::text, 3, '0'),
         timestamptz '2026-01-01T00:00:00Z' + i * interval '1 hour',
         10 * i,
         timestamptz '2026-01-01T00:00:00Z' + i * interval '1 hour' + (10 * i - 1) * interval '1 minute'
  FROM generate_series(1, 50) AS i
  ORDER BY i`;

const INSERT_HITS = `
  INSERT INTO hits (link_id, at, user_agent, referrer)
  SELECT l.id, l.created_at + j * interval '1 minute', 'testbed-seed', NULL
  FROM links l, generate_series(0, l.hits - 1) AS j
  WHERE l.slug LIKE 'seed-%'
  ORDER BY l.slug, j`;

export class SeedRefused extends Error {}

async function inTransaction<T>(pool: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    try {
      await client.query("SELECT pg_advisory_xact_lock($1)", [LOCK_KEY]);
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    }
  } finally {
    client.release();
  }
}

async function load(client: pg.PoolClient): Promise<void> {
  await client.query(INSERT_LINKS);
  await client.query(INSERT_HITS);
}

/** `seed --if-empty`: loads the baseline when `links` is empty. Returns true if it loaded. */
export async function seedIfEmpty(pool: pg.Pool): Promise<boolean> {
  return inTransaction(pool, async (c) => {
    const res = await c.query("SELECT 1 FROM links LIMIT 1");
    if (res.rowCount !== 0) return false;
    await load(c);
    return true;
  });
}

/** `seed --reset`: empties hits and links and loads the baseline, in one transaction. Only in dev. */
export async function seedReset(pool: pg.Pool, appEnv: string): Promise<void> {
  if (appEnv !== "dev") {
    throw new SeedRefused(`seed --reset refused: APP_ENV is ${JSON.stringify(appEnv)}, not "dev"`);
  }
  await inTransaction(pool, async (c) => {
    await c.query("TRUNCATE hits, links RESTART IDENTITY");
    await load(c);
  });
}
