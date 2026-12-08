// Postgres access. Every statement goes through `timedQuery` with its logical query name
// (the `query` label of shortlinks_db_query_duration_seconds, testbed-spec section 6), so
// tbb-signals can time it in one place.
import pg from "pg";
import { withDbSpan } from "./telemetry.js";

// bigint (int8) as JS number: counts in this app stay far below 2^53.
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v));

export type QueryName =
  | "resolve"
  | "insert_hit"
  | "create_link"
  | "list_links"
  | "get_link"
  | "link_stats"
  | "global_stats";

export type Queryable = pg.Pool | pg.PoolClient;

/** Hook for tbb-signals: called with the logical query name and its duration in seconds. */
export type QueryObserver = (name: QueryName, seconds: number) => void;

let observer: QueryObserver | undefined;

/**
 * Sets the observer and returns the one it replaced. With `only`, changes it only while `only` is
 * still the current one.
 */
export function setQueryObserver(fn: QueryObserver | undefined, only?: QueryObserver): QueryObserver | undefined {
  const previous = observer;
  if (only !== undefined && observer !== only) return previous;
  observer = fn;
  return previous;
}

export async function timedQuery<R extends pg.QueryResultRow>(
  db: Queryable,
  name: QueryName,
  sql: string,
  params: unknown[] = [],
): Promise<pg.QueryResult<R>> {
  return withDbSpan(sql, name, async () => {
    const start = process.hrtime.bigint();
    try {
      return await db.query<R>(sql, params);
    } finally {
      observer?.(name, Number(process.hrtime.bigint() - start) / 1e9);
    }
  });
}

/** A statement without a logical query name (transaction control): traced, not timed. */
export async function tracedQuery(db: Queryable, sql: string): Promise<pg.QueryResult> {
  return withDbSpan(sql, undefined, () => db.query(sql));
}

export function createPool(databaseUrl: string): pg.Pool {
  const pool = new pg.Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 5_000 });
  // An idle client losing its connection must not crash the process; the next query reconnects.
  pool.on("error", () => undefined);
  return pool;
}
