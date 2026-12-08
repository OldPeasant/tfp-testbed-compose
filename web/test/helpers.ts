import type { DayHits, Link } from "../src/api.js";
import { ApiClient, type FetchFn } from "../src/api.js";

export const BASE = "http://api.test";

export function link(i: number): Link {
  const n = String(i).padStart(3, "0");
  return {
    slug: `seed-${n}`,
    url: `https://example.com/seed/${n}`,
    short_url: `${BASE}/r/seed-${n}`,
    created_at: "2026-01-01T01:00:00.000Z",
    hits: 10 * i,
    last_hit_at: "2026-01-01T01:09:00.000Z",
  };
}

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

export interface Call {
  url: string;
  init: RequestInit | undefined;
}

/** An ApiClient whose fetch answers with `handler` and records every call. */
export function fakeApi(handler: (url: URL, init: RequestInit | undefined) => Response | Promise<Response>): {
  api: ApiClient;
  calls: Call[];
} {
  const calls: Call[] = [];
  const fetchFn: FetchFn = (input, init) => {
    calls.push({ url: input, init });
    return Promise.resolve(handler(new URL(input), init));
  };
  return { api: new ApiClient(BASE, fetchFn), calls };
}

export function week(hits: number[]): DayHits[] {
  return hits.map((h, i) => ({ date: `2026-12-0${i + 2}`, hits: h }));
}
