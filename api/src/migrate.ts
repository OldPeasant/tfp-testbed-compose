// Plain SQL migrations (testbed-spec section 3): api/migrations/*.sql, applied in file name order,
// each in its own transaction, recorded in `schema_migrations`. Run by `shortlinks migrate`, a
// separate step before a new version serves; the app itself never migrates.
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type pg from "pg";

/** api/migrations, from both api/src (tsx) and api/dist (built image). */
export const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations/", import.meta.url));

// Any constant: serializes concurrent `migrate` runs against the same database.
const LOCK_KEY = 0x5e1f_11e5;

export async function migrationFiles(dir: string = MIGRATIONS_DIR): Promise<string[]> {
  return (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
}

/** Applies the pending migrations; returns the names applied by this run. */
export async function migrate(pool: pg.Pool, dir: string = MIGRATIONS_DIR): Promise<string[]> {
  const files = await migrationFiles(dir);
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [LOCK_KEY]);
    try {
      await client.query(
        "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
      );
      const done = new Set(
        (await client.query<{ name: string }>("SELECT name FROM schema_migrations")).rows.map((r) => r.name),
      );
      const applied: string[] = [];
      for (const file of files) {
        if (done.has(file)) continue;
        const sql = await readFile(`${dir}/${file}`, "utf8");
        await client.query("BEGIN");
        try {
          await client.query(sql);
          await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
          await client.query("COMMIT");
        } catch (err) {
          await client.query("ROLLBACK");
          throw new Error(`migration ${file} failed: ${err instanceof Error ? err.message : String(err)}`, {
            cause: err,
          });
        }
        applied.push(file);
      }
      return applied;
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]);
    }
  } finally {
    client.release();
  }
}

/** True when every migration file is recorded as applied (readiness, testbed-spec section 2). */
export async function isMigrated(db: pg.Pool, dir: string = MIGRATIONS_DIR): Promise<boolean> {
  const files = await migrationFiles(dir);
  const exists = await db.query<{ t: string | null }>("SELECT to_regclass('public.schema_migrations')::text AS t");
  if (exists.rows[0]?.t == null) return false;
  const res = await db.query<{ name: string }>("SELECT name FROM schema_migrations");
  const done = new Set(res.rows.map((r) => r.name));
  return files.every((f) => done.has(f));
}
