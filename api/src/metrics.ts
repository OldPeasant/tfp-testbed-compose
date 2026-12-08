// Prometheus metrics (testbed-spec section 6): fixed names, types, labels and buckets. The `project`
// and `env` labels are added by the harness when it scrapes, never by the app.
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from "prom-client";
import type { Config } from "./config.js";
import type { QueryName } from "./db.js";

export const BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

export const QUERY_NAMES: readonly QueryName[] = [
  "resolve",
  "insert_hit",
  "create_link",
  "list_links",
  "get_link",
  "link_stats",
  "global_stats",
];

export const FAULT_SETTINGS = ["error_rate", "latency_ms", "latency_jitter_ms", "slow_query_ms"] as const;
export type FaultSetting = (typeof FAULT_SETTINGS)[number];
export const FAULT_KINDS = ["error", "latency", "slow_query"] as const;
export type FaultKind = (typeof FAULT_KINDS)[number];

/** Requests on these routes are neither counted nor logged. */
export const UNOBSERVED_ROUTES = new Set(["/metrics", "/healthz", "/readyz"]);

export interface Metrics {
  registry: Registry;
  httpRequests: Counter<"method" | "route" | "status">;
  httpDuration: Histogram<"method" | "route" | "status">;
  linksCreated: Counter;
  redirects: Counter<"result">;
  dbQueryDuration: Histogram<"query">;
  faultsActive: Gauge<"fault">;
  faultsInjected: Counter<"fault">;
  buildInfo: Gauge<"version" | "commit">;
  /** Records one HTTP request (label values lowercase, `route` a template or `unmatched`). */
  observeRequest(method: string, route: string, status: number, seconds: number): void;
}

/** A registry with every metric of section 6, plus the Node.js runtime metrics. */
export function createMetrics(config: Config): Metrics {
  const registry = new Registry();
  collectDefaultMetrics({ register: registry });
  const registers = [registry];

  const httpRequests = new Counter({
    name: "http_server_requests_total",
    help: "HTTP requests, except /metrics, /healthz and /readyz.",
    labelNames: ["method", "route", "status"] as const,
    registers,
  });
  const httpDuration = new Histogram({
    name: "http_server_request_duration_seconds",
    help: "Duration of the HTTP requests counted in http_server_requests_total.",
    labelNames: ["method", "route", "status"] as const,
    buckets: BUCKETS,
    registers,
  });
  const linksCreated = new Counter({
    name: "shortlinks_links_created_total",
    help: "Links created via the API (not the seed).",
    registers,
  });
  const redirects = new Counter({
    name: "shortlinks_redirects_total",
    help: "Resolve outcomes (injected errors not included).",
    labelNames: ["result"] as const,
    registers,
  });
  const dbQueryDuration = new Histogram({
    name: "shortlinks_db_query_duration_seconds",
    help: "Database time per logical query.",
    labelNames: ["query"] as const,
    buckets: BUCKETS,
    registers,
  });
  const faultsActive = new Gauge({
    name: "shortlinks_faults_active",
    help: "Configured fault injection settings (0 = off).",
    labelNames: ["fault"] as const,
    registers,
  });
  const faultsInjected = new Counter({
    name: "shortlinks_faults_injected_total",
    help: "Faults actually injected.",
    labelNames: ["fault"] as const,
    registers,
  });
  const buildInfo = new Gauge({
    name: "shortlinks_build_info",
    help: "What runs here; always 1.",
    labelNames: ["version", "commit"] as const,
    registers,
  });

  // Every fixed label value is present from the start, so dashboards and the scrape see all series.
  linksCreated.inc(0);
  for (const result of ["found", "not_found"]) redirects.inc({ result }, 0);
  for (const query of QUERY_NAMES) dbQueryDuration.zero({ query });
  for (const fault of FAULT_SETTINGS) faultsActive.set({ fault }, 0);
  for (const fault of FAULT_KINDS) faultsInjected.inc({ fault }, 0);
  buildInfo.set({ version: config.version, commit: config.commit }, 1);

  return {
    registry,
    httpRequests,
    httpDuration,
    linksCreated,
    redirects,
    dbQueryDuration,
    faultsActive,
    faultsInjected,
    buildInfo,
    observeRequest(method, route, status, seconds) {
      const labels = { method: method.toLowerCase(), route, status: String(status) };
      httpRequests.inc(labels);
      httpDuration.observe(labels, seconds);
    },
  };
}

/** Fastify's route url (`/api/links/:slug`) as the contract's template (`/api/links/{slug}`). */
export function routeTemplate(url: string | undefined): string {
  if (url === undefined) return "unmatched";
  return url.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
}
