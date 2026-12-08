// A migrated test database with an app on top (app.inject(), no listening).
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { buildApp } from "../src/app.js";
import { loadConfig, type Config } from "../src/config.js";
import { createPool } from "../src/db.js";
import { migrate } from "../src/migrate.js";
import { createTestDatabase, type TestDatabase } from "./db.js";

export const BASE_URL = "http://short.test";

export interface TestApp {
  db: TestDatabase;
  pool: pg.Pool;
  app: FastifyInstance;
  config: Config;
  close(): Promise<void>;
}

export async function createTestApp(env: NodeJS.ProcessEnv = {}): Promise<TestApp> {
  const db = await createTestDatabase();
  const pool = createPool(db.url);
  await migrate(pool);
  const config = loadConfig({ BASE_URL, ...env });
  const app = buildApp({ config, pool });
  await app.ready();
  return {
    db,
    pool,
    app,
    config,
    close: async () => {
      await app.close();
      await pool.end();
      await db.drop();
    },
  };
}
