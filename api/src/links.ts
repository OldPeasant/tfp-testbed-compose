// Link storage and the rules of testbed-spec section 2 that don't depend on HTTP.
import { randomInt } from "node:crypto";
import type pg from "pg";
import { timedQuery, tracedQuery, type Queryable } from "./db.js";
import { withSpan } from "./telemetry.js";

export const SLUG_RE = /^[a-z0-9][a-z0-9-]{2,31}$/;
export const RESERVED_PREFIX = "seed-";
export const MAX_URL_LENGTH = 2048;
const HEADER_MAX = 256;
const SLUG_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

export interface LinkRow {
  slug: string;
  url: string;
  created_at: Date;
  hits: number;
  last_hit_at: Date | null;
}

export interface Link {
  slug: string;
  url: string;
  short_url: string;
  created_at: string;
  hits: number;
  last_hit_at: string | null;
}

const LINK_COLUMNS = "slug, url, created_at, hits, last_hit_at";

export function toLink(row: LinkRow, baseUrl: string): Link {
  return {
    slug: row.slug,
    url: row.url,
    short_url: `${baseUrl}/r/${row.slug}`,
    created_at: row.created_at.toISOString(),
    hits: row.hits,
    last_hit_at: row.last_hit_at === null ? null : row.last_hit_at.toISOString(),
  };
}

/** Absolute http(s) URL of at most 2048 characters. */
export function isValidUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > MAX_URL_LENGTH) return false;
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname !== "";
  } catch {
    return false;
  }
}

/** A slug a client may choose: the pattern, and not in the reserved `seed-` namespace. */
export function isValidClientSlug(value: unknown): value is string {
  return typeof value === "string" && SLUG_RE.test(value) && !value.startsWith(RESERVED_PREFIX);
}

export function generateSlug(): string {
  let slug = "";
  for (let i = 0; i < 7; i++) slug += SLUG_ALPHABET[randomInt(SLUG_ALPHABET.length)];
  return slug;
}

function truncate(value: string | undefined): string | null {
  return value === undefined ? null : value.slice(0, HEADER_MAX);
}

/** Inserts a link; returns null when the slug is taken. */
export async function insertLink(db: Queryable, slug: string, url: string): Promise<LinkRow | null> {
  const res = await timedQuery<LinkRow>(
    db,
    "create_link",
    `INSERT INTO links (slug, url) VALUES ($1, $2) ON CONFLICT (slug) DO NOTHING RETURNING ${LINK_COLUMNS}`,
    [slug, url],
  );
  return res.rows[0] ?? null;
}

export async function getLink(db: Queryable, slug: string): Promise<LinkRow | null> {
  const res = await timedQuery<LinkRow>(db, "get_link", `SELECT ${LINK_COLUMNS} FROM links WHERE slug = $1`, [slug]);
  return res.rows[0] ?? null;
}

export async function listLinks(
  db: Queryable,
  limit: number,
  offset: number,
): Promise<{ rows: LinkRow[]; total: number }> {
  const res = await timedQuery<LinkRow & { total: number }>(
    db,
    "list_links",
    `SELECT ${LINK_COLUMNS}, (SELECT count(*) FROM links) AS total
     FROM links ORDER BY created_at DESC, slug ASC LIMIT $1 OFFSET $2`,
    [limit, offset],
  );
  let total = res.rows[0]?.total;
  if (total === undefined) {
    // Offset past the end: no rows to carry the count.
    const count = await timedQuery<{ total: number }>(db, "list_links", "SELECT count(*) AS total FROM links");
    total = count.rows[0]?.total ?? 0;
  }
  const rows = res.rows.map((r): LinkRow => ({
    slug: r.slug,
    url: r.url,
    created_at: r.created_at,
    hits: r.hits,
    last_hit_at: r.last_hit_at,
  }));
  return { rows, total };
}

const RESOLVE_SQL = "UPDATE links SET hits = hits + 1, last_hit_at = now() WHERE slug = $1 RETURNING id, url";
// The slow query fault (testbed-spec section 5): pg_sleep in the same statement, so the time is
// database time. The uncorrelated subquery is a one-time filter, run once before the lookup, also
// when the slug does not exist.
const SLOW_RESOLVE_SQL = `UPDATE links SET hits = hits + 1, last_hit_at = now()
  WHERE (SELECT true FROM pg_sleep($2 / 1000.0)) AND slug = $1 RETURNING id, url`;

/**
 * Resolve: finds the link, increments `hits`, sets `last_hit_at` and records the hit, in one
 * transaction. Returns the target URL, or null for an unknown slug (nothing recorded).
 * `slowQueryMs` > 0 adds that much `pg_sleep` to the lookup statement (fault injection).
 */
export async function resolveAndRecordHit(
  pool: pg.Pool,
  slug: string,
  userAgent: string | undefined,
  referrer: string | undefined,
  slowQueryMs = 0,
): Promise<string | null> {
  // Internal span around the lookup and the hit insert (testbed-spec section 6).
  return withSpan("link.resolve", async (span) => {
    span.setAttribute("link.slug", slug);
    const client = await pool.connect();
    try {
      await tracedQuery(client, "BEGIN");
      try {
        // now() is the transaction time: links.last_hit_at and hits.at get the same value.
        const found = await timedQuery<{ id: number; url: string }>(
          client,
          "resolve",
          slowQueryMs > 0 ? SLOW_RESOLVE_SQL : RESOLVE_SQL,
          slowQueryMs > 0 ? [slug, slowQueryMs] : [slug],
        );
        const link = found.rows[0];
        span.setAttribute("link.found", link !== undefined);
        if (link === undefined) {
          await tracedQuery(client, "ROLLBACK");
          return null;
        }
        await timedQuery(
          client,
          "insert_hit",
          "INSERT INTO hits (link_id, at, user_agent, referrer) VALUES ($1, now(), $2, $3)",
          [link.id, truncate(userAgent), truncate(referrer)],
        );
        await tracedQuery(client, "COMMIT");
        return link.url;
      } catch (err) {
        await tracedQuery(client, "ROLLBACK").catch(() => undefined);
        throw err;
      }
    } finally {
      client.release();
    }
  });
}

export interface LinkStats {
  slug: string;
  hits: number;
  last_hit_at: string | null;
  hits_by_day: Array<{ date: string; hits: number }>;
}

/** Stats of one link: the last 7 UTC days including today, oldest first, empty days as 0. */
export async function linkStats(db: Queryable, slug: string): Promise<LinkStats | null> {
  const link = await getLink(db, slug);
  if (link === null) return null;
  const res = await timedQuery<{ date: string; hits: number }>(
    db,
    "link_stats",
    `SELECT to_char(d, 'YYYY-MM-DD') AS date, count(h.id) AS hits
     FROM generate_series(
            date_trunc('day', now() AT TIME ZONE 'UTC') - interval '6 days',
            date_trunc('day', now() AT TIME ZONE 'UTC'),
            interval '1 day') AS d
     LEFT JOIN hits h
       ON h.link_id = (SELECT id FROM links WHERE slug = $1)
      AND h.at >= d AT TIME ZONE 'UTC' AND h.at < (d + interval '1 day') AT TIME ZONE 'UTC'
     GROUP BY d ORDER BY d`,
    [slug],
  );
  return {
    slug: link.slug,
    hits: link.hits,
    last_hit_at: link.last_hit_at === null ? null : link.last_hit_at.toISOString(),
    hits_by_day: res.rows,
  };
}

export interface GlobalStats {
  links: number;
  hits: number;
  hits_24h: number;
  top: LinkRow[];
}

export async function globalStats(db: Queryable): Promise<GlobalStats> {
  const totals = await timedQuery<{ links: number; hits: number; hits_24h: number }>(
    db,
    "global_stats",
    `SELECT (SELECT count(*) FROM links) AS links,
            (SELECT coalesce(sum(hits), 0)::bigint FROM links) AS hits,
            (SELECT count(*) FROM hits WHERE at > now() - interval '24 hours') AS hits_24h`,
  );
  const top = await timedQuery<LinkRow>(
    db,
    "global_stats",
    `SELECT ${LINK_COLUMNS} FROM links ORDER BY hits DESC, slug ASC LIMIT 5`,
  );
  const t = totals.rows[0] ?? { links: 0, hits: 0, hits_24h: 0 };
  return { links: t.links, hits: t.hits, hits_24h: t.hits_24h, top: top.rows };
}
