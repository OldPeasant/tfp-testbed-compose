// A migrated test database with an app on top (app.inject(), no listening).
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { buildApp } from "../src/app.js";
import { loadConfig, type Config } from "../src/config.js";
import { createPool } from "../src/db.js";
import { createLogger } from "../src/log.js";
import { createMetrics, type Metrics } from "../src/metrics.js";
import { migrate } from "../src/migrate.js";
import { createTestDatabase, type TestDatabase } from "./db.js";

export const BASE_URL = "http://short.test";

/** A log destination that keeps the JSON lines in memory instead of writing them to stdout. */
export class LogSink {
  readonly lines: string[] = [];
  write(chunk: string): void {
    for (const line of chunk.split("\n")) if (line !== "") this.lines.push(line);
  }
  /** The lines, parsed. */
  records(): Array<Record<string, unknown>> {
    return this.lines.map((l) => JSON.parse(l) as Record<string, unknown>);
  }
  clear(): void {
    this.lines.length = 0;
  }
}

export interface TestApp {
  db: TestDatabase;
  pool: pg.Pool;
  app: FastifyInstance;
  config: Config;
  logs: LogSink;
  metrics: Metrics;
  close(): Promise<void>;
}

export async function createTestApp(env: NodeJS.ProcessEnv = {}): Promise<TestApp> {
  const db = await createTestDatabase();
  const pool = createPool(db.url);
  await migrate(pool);
  const config = loadConfig({ BASE_URL, ...env });
  const logs = new LogSink();
  const metrics = createMetrics(config);
  const app = buildApp({ config, pool, logger: createLogger(config, logs), metrics });
  await app.ready();
  return {
    db,
    pool,
    app,
    config,
    logs,
    metrics,
    close: async () => {
      await app.close();
      await pool.end();
      await db.drop();
    },
  };
}
