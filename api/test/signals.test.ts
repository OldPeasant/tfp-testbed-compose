// Signals of testbed-spec section 6: traces, Prometheus metrics, JSON logs.
import { createServer, type IncomingMessage } from "node:http";
import { SpanKind, SpanStatusCode } from "@opentelemetry/api";
import { InMemorySpanExporter, SimpleSpanProcessor, type ReadableSpan } from "@opentelemetry/sdk-trace";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { startupSettings } from "../src/cli.js";
import { loadConfig } from "../src/config.js";
import { createLogger } from "../src/log.js";
import { BUCKETS, routeTemplate } from "../src/metrics.js";
import { initTracing, otlpExporter, shutdownTracing, tracer } from "../src/telemetry.js";
import { createTestApp, LogSink, type TestApp } from "./helpers.js";

const SIGNAL_ENV = {
  APP_ENV: "qa",
  APP_VERSION: "3f9c2a1b7d4e",
  APP_COMMIT: "0123456789abcdef0123456789abcdef01234567",
  TESTBED_PROJECT: "b",
};
const ISO_MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const HEX32 = /^[0-9a-f]{32}$/;
const HEX16 = /^[0-9a-f]{16}$/;

const exporter = new InMemorySpanExporter();
let t: TestApp;

beforeAll(async () => {
  t = await createTestApp(SIGNAL_ENV);
  initTracing(t.config, { spanProcessors: [new SimpleSpanProcessor({ exporter })] });
});
afterAll(async () => {
  await shutdownTracing();
  await t.close();
});
beforeEach(async () => {
  await t.pool.query("TRUNCATE hits, links RESTART IDENTITY");
  await t.pool.query("INSERT INTO links (slug, url) VALUES ('abc', 'https://example.com/target')");
  exporter.reset();
  t.logs.clear();
});

function spansOfTrace(traceId: string): ReadableSpan[] {
  return exporter.getFinishedSpans().filter((s) => s.spanContext().traceId === traceId);
}

function serverSpan(name: string): ReadableSpan {
  const span = exporter.getFinishedSpans().find((s) => s.kind === SpanKind.SERVER && s.name === name);
  if (span === undefined) throw new Error(`no server span ${name}`);
  return span;
}

function requestLines(): Array<Record<string, unknown>> {
  return t.logs.records().filter((r) => r.msg === "request");
}

describe("traces", () => {
  it("a resolve request produces the server span, link.resolve and the database spans", async () => {
    const res = await t.app.inject({ method: "GET", url: "/r/abc" });
    expect(res.statusCode).toBe(302);

    const server = serverSpan("GET /r/{slug}");
    expect(server.attributes).toMatchObject({
      "http.request.method": "GET",
      "http.route": "/r/{slug}",
      "url.path": "/r/abc",
      "http.response.status_code": 302,
    });
    expect(server.status.code).not.toBe(SpanStatusCode.ERROR);
    expect(server.parentSpanContext).toBeUndefined();

    const spans = spansOfTrace(server.spanContext().traceId);
    const resolve = spans.find((s) => s.name === "link.resolve");
    expect(resolve?.kind).toBe(SpanKind.INTERNAL);
    expect(resolve?.parentSpanContext?.spanId).toBe(server.spanContext().spanId);

    const db = spans.filter((s) => s.kind === SpanKind.CLIENT);
    // BEGIN, the resolve UPDATE, the hit INSERT, COMMIT: one span per statement, inside link.resolve.
    expect(db.map((s) => s.name)).toEqual(["BEGIN", "UPDATE", "INSERT", "COMMIT"]);
    for (const span of db) {
      expect(span.attributes["db.system.name"]).toBe("postgresql");
      expect(span.parentSpanContext?.spanId).toBe(resolve?.spanContext().spanId);
    }
    expect(db[1]?.attributes["db.query.summary"]).toBe("UPDATE resolve");
    expect(db[2]?.attributes["db.query.summary"]).toBe("INSERT insert_hit");
  });

  it("the resource carries the attributes of section 6", async () => {
    await t.app.inject({ method: "GET", url: "/api/stats" });
    expect(serverSpan("GET /api/stats").resource.attributes).toMatchObject({
      "service.name": "shortlinks",
      "service.namespace": "testbed-b",
      "service.version": "3f9c2a1b7d4e",
      "deployment.environment.name": "qa",
      "testbed.project": "b",
    });
  });

  it("continues a W3C traceparent", async () => {
    const traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
    const parent = "00f067aa0ba902b7";
    await t.app.inject({ method: "GET", url: "/api/links/abc", headers: { traceparent: `00-${traceId}-${parent}-01` } });
    const server = serverSpan("GET /api/links/{slug}");
    expect(server.spanContext().traceId).toBe(traceId);
    expect(server.parentSpanContext?.spanId).toBe(parent);
    // The database span of a handler that parsed nothing is a child of the server span too.
    const db = spansOfTrace(traceId).filter((s) => s.kind === SpanKind.CLIENT);
    expect(db.map((s) => s.attributes["db.query.summary"])).toEqual(["SELECT get_link"]);
    expect(db[0]?.parentSpanContext?.spanId).toBe(server.spanContext().spanId);
  });

  it("a POST with a body keeps its database spans in the request's trace", async () => {
    await t.app.inject({ method: "POST", url: "/api/links", payload: { url: "https://example.org", slug: "new-one" } });
    const server = serverSpan("POST /api/links");
    const db = spansOfTrace(server.spanContext().traceId).filter((s) => s.kind === SpanKind.CLIENT);
    expect(db.map((s) => s.attributes["db.query.summary"])).toEqual(["INSERT create_link"]);
    expect(db[0]?.parentSpanContext?.spanId).toBe(server.spanContext().spanId);
  });

  it("names spans of unknown paths by the method only, without http.route", async () => {
    await t.app.inject({ method: "GET", url: "/nope/at/all" });
    const span = exporter.getFinishedSpans().find((s) => s.kind === SpanKind.SERVER);
    expect(span?.name).toBe("GET");
    expect(span?.attributes["http.route"]).toBeUndefined();
    expect(span?.attributes["http.response.status_code"]).toBe(404);
  });

  it("5xx sets the server span status to error", async () => {
    const logs = new LogSink();
    const config = loadConfig({ ...SIGNAL_ENV, DATABASE_URL: "postgres://x:secret-pw@127.0.0.1:1/none" });
    const app = buildApp({ config, logger: createLogger(config, logs) });
    try {
      expect((await app.inject({ method: "GET", url: "/api/stats" })).statusCode).toBe(500);
      const server = serverSpan("GET /api/stats");
      expect(server.status.code).toBe(SpanStatusCode.ERROR);
      expect(server.attributes["http.response.status_code"]).toBe(500);
      // The unhandled error is logged with its type, message and stack, in the request's trace.
      const error = logs.records().find((r) => r.msg === "unhandled error");
      expect(error).toMatchObject({ level: "error", trace_id: server.spanContext().traceId });
      expect(error?.error).toMatchObject({ type: expect.any(String) as unknown, message: expect.any(String) as unknown });
      expect((error?.error as { stack?: unknown }).stack).toEqual(expect.any(String));
      expect(logs.records().find((r) => r.msg === "request")).toMatchObject({ level: "error", status: 500 });
      expect(logs.lines.join("\n")).not.toContain("secret-pw");
    } finally {
      await app.close();
    }
  });

  it("no exporter without OTEL_EXPORTER_OTLP_ENDPOINT", () => {
    expect(otlpExporter(loadConfig({}))).toBeUndefined();
    expect(otlpExporter(loadConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: "" }))).toBeUndefined();
    expect(otlpExporter(loadConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: "http://otel:4318" }))).toBeDefined();
  });
});

describe("OTLP/HTTP export", () => {
  it("posts spans to <OTEL_EXPORTER_OTLP_ENDPOINT>/v1/traces", async () => {
    const received: Array<{ method?: string; url?: string; type?: string; bytes: number }> = [];
    const server = createServer((req: IncomingMessage, res) => {
      let bytes = 0;
      req.on("data", (c: Buffer) => (bytes += c.length));
      req.on("end", () => {
        received.push({ method: req.method, url: req.url, type: req.headers["content-type"], bytes });
        res.writeHead(200, { "content-type": "application/json" }).end("{}");
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    try {
      // Its own provider: replaces the in-memory one for this test, restored afterwards.
      initTracing(loadConfig({ ...SIGNAL_ENV, OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${port}/` }));
      tracer().startSpan("export-check").end();
      await shutdownTracing(); // flushes the batch
      expect(received).toHaveLength(1);
      expect(received[0]).toMatchObject({ method: "POST", url: "/v1/traces" });
      expect(received[0]?.bytes).toBeGreaterThan(0);
    } finally {
      server.close();
      initTracing(t.config, { spanProcessors: [new SimpleSpanProcessor({ exporter })] });
    }
  });
});

/** Parses the Prometheus text format into samples. */
function samples(text: string): Array<{ name: string; labels: Record<string, string>; value: number }> {
  const out = [];
  for (const line of text.split("\n")) {
    if (line === "" || line.startsWith("#")) continue;
    const m = /^([a-zA-Z_:][a-zA-Z0-9_:]*)(?:\{(.*)\})? (\S+)$/.exec(line);
    if (m === null) throw new Error(`bad line: ${line}`);
    const labels: Record<string, string> = {};
    for (const l of (m[2] ?? "").matchAll(/([a-zA-Z_][a-zA-Z0-9_]*)="((?:[^"\\]|\\.)*)"/g)) labels[l[1] ?? ""] = l[2] ?? "";
    out.push({ name: m[1] ?? "", labels, value: Number(m[3]) });
  }
  return out;
}

async function scrape() {
  const res = await t.app.inject({ method: "GET", url: "/metrics" });
  expect(res.statusCode).toBe(200);
  expect(res.headers["content-type"]).toMatch(/^text\/plain; version=0\.0\.4/);
  return { text: res.body, samples: samples(res.body) };
}

function value(all: ReturnType<typeof samples>, name: string, labels: Record<string, string>): number {
  return all.find((s) => s.name === name && Object.entries(labels).every(([k, v]) => s.labels[k] === v))?.value ?? 0;
}

describe("GET /metrics", () => {
  it("has every metric of section 6 with its type and labels", async () => {
    await t.app.inject({ method: "GET", url: "/api/links" });
    const { text, samples: all } = await scrape();
    const types: Record<string, string> = {
      http_server_requests_total: "counter",
      http_server_request_duration_seconds: "histogram",
      shortlinks_links_created_total: "counter",
      shortlinks_redirects_total: "counter",
      shortlinks_db_query_duration_seconds: "histogram",
      shortlinks_faults_active: "gauge",
      shortlinks_faults_injected_total: "counter",
      shortlinks_build_info: "gauge",
    };
    for (const [name, type] of Object.entries(types)) expect(text).toContain(`# TYPE ${name} ${type}\n`);

    const labelsOf = (name: string) =>
      [...new Set(all.filter((s) => s.name === name).map((s) => Object.keys(s.labels).filter((k) => k !== "le").sort().join(",")))];
    expect(labelsOf("http_server_requests_total")).toEqual(["method,route,status"]);
    expect(labelsOf("http_server_request_duration_seconds_bucket")).toEqual(["method,route,status"]);
    expect(labelsOf("shortlinks_links_created_total")).toEqual([""]);
    expect(labelsOf("shortlinks_redirects_total")).toEqual(["result"]);
    expect(labelsOf("shortlinks_db_query_duration_seconds_bucket")).toEqual(["query"]);
    expect(labelsOf("shortlinks_faults_active")).toEqual(["fault"]);
    expect(labelsOf("shortlinks_faults_injected_total")).toEqual(["fault"]);
    expect(labelsOf("shortlinks_build_info")).toEqual(["commit,version"]);

    const valuesOf = (name: string, label: string) =>
      all.filter((s) => s.name === name).map((s) => s.labels[label]).sort();
    expect(valuesOf("shortlinks_redirects_total", "result")).toEqual(["found", "not_found"]);
    expect(valuesOf("shortlinks_faults_active", "fault")).toEqual(["error_rate", "latency_jitter_ms", "latency_ms", "slow_query_ms"]);
    expect(valuesOf("shortlinks_faults_injected_total", "fault")).toEqual(["error", "latency", "slow_query"]);
    expect(new Set(valuesOf("shortlinks_db_query_duration_seconds_count", "query"))).toEqual(
      new Set(["resolve", "insert_hit", "create_link", "list_links", "get_link", "link_stats", "global_stats"]),
    );
    expect(value(all, "shortlinks_build_info", { version: SIGNAL_ENV.APP_VERSION, commit: SIGNAL_ENV.APP_COMMIT })).toBe(1);
    // No project/env labels: the harness adds them when it scrapes.
    expect(all.some((s) => "project" in s.labels || "env" in s.labels)).toBe(false);
  });

  it("uses the buckets of section 6 for both histograms", async () => {
    await t.app.inject({ method: "GET", url: "/api/links" });
    const { samples: all } = await scrape();
    const les = (name: string) => [
      ...new Set(all.filter((s) => s.name === name).map((s) => s.labels.le)),
    ];
    const expected = [...BUCKETS.map(String), "+Inf"];
    expect(les("http_server_request_duration_seconds_bucket")).toEqual(expected);
    expect(les("shortlinks_db_query_duration_seconds_bucket")).toEqual(expected);
  });

  it("counts requests by lowercase method, route template and status; not /metrics, /healthz, /readyz", async () => {
    const before = (await scrape()).samples;
    await t.app.inject({ method: "GET", url: "/r/abc" });
    await t.app.inject({ method: "GET", url: "/r/missing" });
    await t.app.inject({ method: "GET", url: "/api/links/abc/stats" });
    await t.app.inject({ method: "GET", url: "/api/links/abc?x=1" });
    await t.app.inject({ method: "POST", url: "/api/links", payload: { url: "https://example.org" } });
    await t.app.inject({ method: "GET", url: "/no/such/path" });
    await t.app.inject({ method: "GET", url: "/version" });
    await t.app.inject({ method: "GET", url: "/healthz" });
    await t.app.inject({ method: "GET", url: "/readyz" });
    const after = (await scrape()).samples;
    const delta = (name: string, labels: Record<string, string>) => value(after, name, labels) - value(before, name, labels);

    const req = "http_server_requests_total";
    expect(delta(req, { method: "get", route: "/r/{slug}", status: "302" })).toBe(1);
    expect(delta(req, { method: "get", route: "/r/{slug}", status: "404" })).toBe(1);
    expect(delta(req, { method: "get", route: "/api/links/{slug}/stats", status: "200" })).toBe(1);
    expect(delta(req, { method: "get", route: "/api/links/{slug}", status: "200" })).toBe(1);
    expect(delta(req, { method: "post", route: "/api/links", status: "201" })).toBe(1);
    expect(delta(req, { method: "get", route: "unmatched", status: "404" })).toBe(1);
    expect(delta(req, { method: "get", route: "/version", status: "200" })).toBe(1);
    expect(delta("http_server_request_duration_seconds_count", { method: "get", route: "/r/{slug}", status: "302" })).toBe(1);

    const routes = new Set(after.filter((s) => s.name === req).map((s) => s.labels.route));
    for (const excluded of ["/metrics", "/healthz", "/readyz"]) expect(routes.has(excluded)).toBe(false);
    for (const r of routes) expect(r).toMatch(/^(unmatched|\/api\/links|\/api\/links\/\{slug\}(\/stats)?|\/api\/stats|\/r\/\{slug\}|\/version)$/);
    for (const s of after.filter((x) => x.name === req)) expect(s.labels.method).toBe(s.labels.method?.toLowerCase());

    expect(delta("shortlinks_redirects_total", { result: "found" })).toBe(1);
    expect(delta("shortlinks_redirects_total", { result: "not_found" })).toBe(1);
    expect(delta("shortlinks_links_created_total", {})).toBe(1);
    expect(delta("shortlinks_db_query_duration_seconds_count", { query: "resolve" })).toBe(2);
    expect(delta("shortlinks_db_query_duration_seconds_count", { query: "insert_hit" })).toBe(1);
    expect(delta("shortlinks_db_query_duration_seconds_count", { query: "create_link" })).toBe(1);
    expect(delta("shortlinks_db_query_duration_seconds_count", { query: "get_link" })).toBe(2);
    expect(delta("shortlinks_db_query_duration_seconds_count", { query: "link_stats" })).toBe(1);
  });

  it("routeTemplate turns Fastify params into {param} and no route into unmatched", () => {
    expect(routeTemplate("/api/links/:slug/stats")).toBe("/api/links/{slug}/stats");
    expect(routeTemplate(undefined)).toBe("unmatched");
  });
});

describe("JSON logs", () => {
  it("a request log line has every field of section 6, with the request's trace and span id", async () => {
    await t.app.inject({ method: "GET", url: "/r/abc?utm=1" });
    const [line, ...rest] = requestLines();
    expect(rest).toEqual([]);
    expect(line).toEqual({
      ts: expect.stringMatching(ISO_MS) as unknown,
      level: "info",
      msg: "request",
      service: "shortlinks",
      version: SIGNAL_ENV.APP_VERSION,
      env: "qa",
      project: "b",
      trace_id: expect.stringMatching(HEX32) as unknown,
      span_id: expect.stringMatching(HEX16) as unknown,
      method: "GET",
      route: "/r/{slug}",
      path: "/r/abc",
      status: 302,
      duration_ms: expect.any(Number) as unknown,
    });
    const server = serverSpan("GET /r/{slug}");
    expect(line?.trace_id).toBe(server.spanContext().traceId);
    expect(line?.span_id).toBe(server.spanContext().spanId);
  });

  it("every line is one JSON object; no request line for /metrics, /healthz, /readyz", async () => {
    for (const url of ["/metrics", "/healthz", "/readyz"]) await t.app.inject({ method: "GET", url });
    expect(requestLines()).toEqual([]);
    await t.app.inject({ method: "GET", url: "/nowhere" });
    expect(requestLines()).toMatchObject([{ route: "unmatched", path: "/nowhere", status: 404, level: "info" }]);
    for (const l of t.logs.lines) expect(() => JSON.parse(l) as unknown).not.toThrow();
  });

  it("LOG_LEVEL filters lines", () => {
    const logs = new LogSink();
    const logger = createLogger(loadConfig({ LOG_LEVEL: "warn" }), logs);
    logger.info("hidden");
    logger.warn("shown");
    expect(logs.records().map((r) => [r.level, r.msg])).toEqual([["warn", "shown"]]);
  });

  it("the startup settings never include DATABASE_URL", () => {
    const config = loadConfig({ ...SIGNAL_ENV, DATABASE_URL: "postgres://u:pw@db/x", LOG_LEVEL: "debug" });
    const settings = startupSettings(config, 8080);
    expect(JSON.stringify(settings)).not.toContain("pw@db");
    expect(settings).toMatchObject({ APP_ENV: "qa", APP_VERSION: SIGNAL_ENV.APP_VERSION, LOG_LEVEL: "debug", PORT: 8080 });
  });
});
