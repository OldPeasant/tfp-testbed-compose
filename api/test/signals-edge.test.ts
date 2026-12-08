// Edge cases of the signals of testbed-spec section 6 (tbb-signals): methods other than GET/POST,
// query strings, trace context propagation and isolation, error spans, log levels and fields,
// migrate/seed log lines, secrets, and the per-app metrics/query-observer wiring.
import { SpanKind, SpanStatusCode, context, trace } from "@opentelemetry/api";
import { InMemorySpanExporter, SimpleSpanProcessor, type ReadableSpan } from "@opentelemetry/sdk-trace";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app.js";
import { main } from "../src/cli.js";
import { loadConfig } from "../src/config.js";
import { setQueryObserver, timedQuery } from "../src/db.js";
import { createLogger, errorFields } from "../src/log.js";
import { createMetrics, routeTemplate } from "../src/metrics.js";
import { initTracing, shutdownTracing, tracer, traceFields, withDbSpan, withSpan } from "../src/telemetry.js";
import { createTestDatabase } from "./db.js";
import { createTestApp, LogSink, type TestApp } from "./helpers.js";

const ENV = {
  APP_ENV: "qa",
  APP_VERSION: "edge0000test",
  APP_COMMIT: "fedcba9876543210fedcba9876543210fedcba98",
  TESTBED_PROJECT: "b",
};
const UNREACHABLE_DB = "postgres://fake-user:fake-secret-pw@127.0.0.1:1/nowhere";

const exporter = new InMemorySpanExporter();
let t: TestApp;

beforeAll(async () => {
  t = await createTestApp(ENV);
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

function requestLines(logs: LogSink = t.logs): Array<Record<string, unknown>> {
  return logs.records().filter((r) => r.msg === "request");
}

function serverSpans(): ReadableSpan[] {
  return exporter.getFinishedSpans().filter((s) => s.kind === SpanKind.SERVER);
}

async function counter(labels: { method: string; route: string; status: string }): Promise<number> {
  const metric = await t.metrics.httpRequests.get();
  const hit = metric.values.find(
    (v) =>
      String(v.labels.method) === labels.method &&
      String(v.labels.route) === labels.route &&
      String(v.labels.status) === labels.status,
  );
  return hit?.value ?? 0;
}

describe("requests other than plain GET/POST", () => {
  it("HEAD on a known route: counted and logged under the route template, lowercase metric method", async () => {
    const before = await counter({ method: "head", route: "/r/{slug}", status: "302" });
    const res = await t.app.inject({ method: "HEAD", url: "/r/abc" });
    expect(res.statusCode).toBe(302);
    expect(await counter({ method: "head", route: "/r/{slug}", status: "302" })).toBe(before + 1);
    expect(requestLines()).toMatchObject([{ method: "HEAD", route: "/r/{slug}", path: "/r/abc", status: 302, level: "info" }]);
    expect(serverSpans().map((s) => s.name)).toEqual(["HEAD /r/{slug}"]);
  });

  it("405 on a known path: route template, status 405, span named by method and template", async () => {
    const before = await counter({ method: "delete", route: "/api/links/{slug}", status: "405" });
    const res = await t.app.inject({ method: "DELETE", url: "/api/links/abc" });
    expect(res.statusCode).toBe(405);
    expect(await counter({ method: "delete", route: "/api/links/{slug}", status: "405" })).toBe(before + 1);
    expect(requestLines()).toMatchObject([{ method: "DELETE", route: "/api/links/{slug}", status: 405, level: "info" }]);
    const [span] = serverSpans();
    expect(span?.name).toBe("DELETE /api/links/{slug}");
    expect(span?.attributes["http.route"]).toBe("/api/links/{slug}");
    expect(span?.status.code).not.toBe(SpanStatusCode.ERROR);
  });

  it("CORS preflight (OPTIONS): counted under the route template with status 204", async () => {
    const before = await counter({ method: "options", route: "/api/links", status: "204" });
    const res = await t.app.inject({ method: "OPTIONS", url: "/api/links" });
    expect(res.statusCode).toBe(204);
    expect(await counter({ method: "options", route: "/api/links", status: "204" })).toBe(before + 1);
    expect(requestLines()).toMatchObject([{ method: "OPTIONS", route: "/api/links", status: 204 }]);
  });

  it("other methods on /metrics, /healthz, /readyz are neither counted nor logged", async () => {
    for (const url of ["/metrics", "/healthz", "/readyz"]) {
      await t.app.inject({ method: "HEAD", url });
      await t.app.inject({ method: "OPTIONS", url });
      await t.app.inject({ method: "POST", url });
    }
    expect(requestLines()).toEqual([]);
    const routes = (await t.metrics.httpRequests.get()).values.map((v) => v.labels.route);
    for (const excluded of ["/metrics", "/healthz", "/readyz"]) expect(routes).not.toContain(excluded);
  });

  it("an unknown path under a known prefix is unmatched, never the raw path", async () => {
    await t.app.inject({ method: "GET", url: "/api/links/abc/stats/extra?q=secret-ish" });
    await t.app.inject({ method: "POST", url: "/r/abc/more" });
    expect(requestLines()).toMatchObject([
      { route: "unmatched", path: "/api/links/abc/stats/extra", status: 404 },
      { route: "unmatched", path: "/r/abc/more", status: 404 },
    ]);
    const routes = new Set((await t.metrics.httpRequests.get()).values.map((v) => v.labels.route));
    for (const r of routes) expect(r).not.toMatch(/abc/);
  });

  it("the query string is in neither the log path nor the span url.path", async () => {
    await t.app.inject({ method: "GET", url: "/api/links?limit=5&offset=0" });
    expect(requestLines()).toMatchObject([{ route: "/api/links", path: "/api/links", status: 200 }]);
    expect(serverSpans()[0]?.attributes["url.path"]).toBe("/api/links");
  });

  it("a 4xx answer is logged at level info, a client error is not an error span", async () => {
    await t.app.inject({ method: "GET", url: "/api/links?limit=0" });
    expect(requestLines()).toMatchObject([{ status: 400, level: "info" }]);
    expect(serverSpans()[0]?.status.code).not.toBe(SpanStatusCode.ERROR);
  });

  // TW-1: section 6 counts and logs "every request except /metrics, /healthz, /readyz". A path with
  // a malformed percent escape passes Node's HTTP parser and is answered by Fastify's frameworkErrors
  // handler (400 bad_request) before any onRequest hook, so no span, log line or metric is produced.
  it("an unparseable URL (framework error, also over HTTP) still produces a request log line and metric", async () => {
    const logs = new LogSink();
    const config = loadConfig(ENV);
    const metrics = createMetrics(config);
    const app = buildApp({ config, pool: t.pool, logger: createLogger(config, logs), metrics });
    try {
      await app.listen({ port: 0, host: "127.0.0.1" });
      const address = app.server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      const res = await fetch(`http://127.0.0.1:${port}/r/%zz`);
      expect(res.status).toBe(400);
      expect(requestLines(logs)).toMatchObject([{ status: 400, path: "/r/%zz" }]);
      const counted = (await metrics.httpRequests.get()).values.filter((v) => v.labels.status === "400");
      expect(counted.map((v) => v.value)).toEqual([1]);
    } finally {
      await app.close();
    }
  });

  // CR-1 fix: a framework error gets a server span named by the method only, route `unmatched`, a
  // client error status (no span error), and exactly one request line and counter sample.
  it("a framework error (bad URL) gets one unmatched server span, request line and counter sample", async () => {
    const labels = { method: "get", route: "unmatched", status: "400" };
    const before = await counter(labels);
    const res = await t.app.inject({ method: "GET", url: "/r/%zz" });
    expect(res.statusCode).toBe(400);
    await vi.waitFor(() => expect(requestLines()).toHaveLength(1));
    expect(requestLines()[0]).toMatchObject({ method: "GET", route: "unmatched", path: "/r/%zz", status: 400 });
    expect((await counter(labels)) - before).toBe(1);
    const spans = serverSpans();
    expect(spans).toHaveLength(1);
    expect(spans[0]?.name).toBe("GET");
    expect(spans[0]?.attributes["http.route"]).toBeUndefined();
    expect(spans[0]?.attributes["http.response.status_code"]).toBe(400);
    expect(spans[0]?.status.code).toBe(SpanStatusCode.UNSET);
    expect(requestLines()[0]?.trace_id).toBe(spans[0]?.spanContext().traceId);
  });
});

// Round 2 (CR-1/TW-1 fix): requests answered by Fastify's frameworkErrors handler run no hooks; the
// app starts and finishes their signals itself. Each must be recorded exactly once, with a real
// duration (reply.elapsedTime is 0 on this path), the incoming trace context and route `unmatched`.
describe("framework-error requests (round 2)", () => {
  it("over HTTP: exactly one span, request line, counter and histogram sample, with a real duration", async () => {
    const logs = new LogSink();
    const config = loadConfig(ENV);
    const metrics = createMetrics(config);
    const app = buildApp({ config, pool: t.pool, logger: createLogger(config, logs), metrics });
    try {
      await app.listen({ port: 0, host: "127.0.0.1" });
      const address = app.server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      const res = await fetch(`http://127.0.0.1:${port}/r/%zz?x=1`);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: "bad_request" });
      await vi.waitFor(() => expect(requestLines(logs)).toHaveLength(1));
      // Give a second (duplicate) recording a chance to show up before asserting "once".
      await new Promise((r) => setTimeout(r, 50));
      const lines = requestLines(logs);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ level: "info", method: "GET", route: "unmatched", path: "/r/%zz", status: 400 });
      expect(lines[0]?.duration_ms).toBeGreaterThan(0);
      const counts = (await metrics.httpRequests.get()).values;
      expect(counts.map((v) => [v.labels.method, v.labels.route, v.labels.status, v.value])).toEqual([
        ["get", "unmatched", "400", 1],
      ]);
      const histCount = (await metrics.httpDuration.get()).values.filter(
        (v) => v.metricName === "http_server_request_duration_seconds_count",
      );
      expect(histCount.map((v) => [v.labels.route, v.value])).toEqual([["unmatched", 1]]);
      const spans = serverSpans();
      expect(spans).toHaveLength(1);
      expect(spans[0]?.name).toBe("GET");
      expect(spans[0]?.attributes["url.path"]).toBe("/r/%zz");
      expect(spans[0]?.attributes["http.response.status_code"]).toBe(400);
      expect(lines[0]?.trace_id).toBe(spans[0]?.spanContext().traceId);
      expect(lines[0]?.span_id).toBe(spans[0]?.spanContext().spanId);
    } finally {
      await app.close();
    }
  });

  it("several framework errors in a row: each recorded exactly once", async () => {
    const labels = { method: "get", route: "unmatched", status: "400" };
    const before = await counter(labels);
    for (const url of ["/r/%zz", "/api/links/%E0%A4%A", "/%"]) {
      const res = await t.app.inject({ method: "GET", url });
      expect(res.statusCode).toBe(400);
    }
    await vi.waitFor(() => expect(requestLines()).toHaveLength(3));
    expect(requestLines().map((l) => l.path)).toEqual(["/r/%zz", "/api/links/%E0%A4%A", "/%"]);
    expect((await counter(labels)) - before).toBe(3);
    expect(serverSpans()).toHaveLength(3);
    expect(new Set(serverSpans().map((s) => s.spanContext().traceId)).size).toBe(3);
  });

  it("the server span of a framework error continues an incoming W3C trace", async () => {
    const traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
    const parentId = "00f067aa0ba902b7";
    await t.app.inject({ method: "GET", url: "/r/%zz", headers: { traceparent: `00-${traceId}-${parentId}-01` } });
    await vi.waitFor(() => expect(serverSpans()).toHaveLength(1));
    const [span] = serverSpans();
    expect(span?.spanContext().traceId).toBe(traceId);
    expect(span?.parentSpanContext?.spanId).toBe(parentId);
    expect(requestLines()[0]?.trace_id).toBe(traceId);
  });

  it("HEAD with a bad URL is counted under the lowercase method", async () => {
    const labels = { method: "head", route: "unmatched", status: "400" };
    const before = await counter(labels);
    const res = await t.app.inject({ method: "HEAD", url: "/r/%zz" });
    expect(res.statusCode).toBe(400);
    await vi.waitFor(() => expect(requestLines()).toHaveLength(1));
    expect(requestLines()[0]).toMatchObject({ method: "HEAD", route: "unmatched", status: 400 });
    expect((await counter(labels)) - before).toBe(1);
    expect(serverSpans().map((s) => s.name)).toEqual(["HEAD"]);
  });

  it("an over-long path parameter (FST_ERR_MAX_PARAM_LENGTH fallback) is a 404 recorded once as unmatched", async () => {
    const labels = { method: "get", route: "unmatched", status: "404" };
    const before = await counter(labels);
    const res = await t.app.inject({ method: "GET", url: `/r/${"a".repeat(16385)}` });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: "not_found" });
    await vi.waitFor(() => expect(requestLines()).toHaveLength(1));
    expect(requestLines()[0]).toMatchObject({ level: "info", route: "unmatched", status: 404 });
    expect((await counter(labels)) - before).toBe(1);
    const spans = serverSpans();
    expect(spans).toHaveLength(1);
    expect(spans[0]?.name).toBe("GET");
    expect(spans[0]?.attributes["http.route"]).toBeUndefined();
    expect(spans[0]?.status.code).not.toBe(SpanStatusCode.ERROR);
  });

  it("a normal request after a framework error still gets its own, matched signals", async () => {
    await t.app.inject({ method: "GET", url: "/r/%zz" });
    const ok = await t.app.inject({ method: "GET", url: "/r/abc" });
    expect(ok.statusCode).toBe(302);
    await vi.waitFor(() => expect(requestLines()).toHaveLength(2));
    expect(requestLines().map((l) => [l.route, l.status])).toEqual([
      ["unmatched", 400],
      ["/r/{slug}", 302],
    ]);
    expect(serverSpans().map((s) => s.name)).toEqual(["GET", "GET /r/{slug}"]);
  });
});

describe("trace context", () => {
  it("concurrent requests keep their own trace: database spans are children of their own server span", async () => {
    await t.pool.query("INSERT INTO links (slug, url) VALUES ('def', 'https://example.com/other')");
    const results = await Promise.all([
      t.app.inject({ method: "GET", url: "/r/abc" }),
      t.app.inject({ method: "GET", url: "/r/def" }),
      t.app.inject({ method: "GET", url: "/api/links/abc" }),
    ]);
    expect(results.map((r) => r.statusCode)).toEqual([302, 302, 200]);
    const servers = serverSpans();
    expect(servers).toHaveLength(3);
    expect(new Set(servers.map((s) => s.spanContext().traceId)).size).toBe(3);
    const all = exporter.getFinishedSpans();
    for (const server of servers) {
      const traceId = server.spanContext().traceId;
      const inTrace = all.filter((s) => s.spanContext().traceId === traceId);
      const ids = new Set(inTrace.map((s) => s.spanContext().spanId));
      // Every non-root span of the trace has its parent inside the same trace (no cross-request leaks).
      for (const s of inTrace) if (s !== server) expect(ids.has(s.parentSpanContext?.spanId ?? "")).toBe(true);
    }
    // Each request line carries the trace id of its own server span.
    const lineTraces = requestLines().map((l) => l.trace_id);
    expect(new Set(lineTraces)).toEqual(new Set(servers.map((s) => s.spanContext().traceId)));
  });

  it("a malformed traceparent starts a new root trace", async () => {
    await t.app.inject({ method: "GET", url: "/api/stats", headers: { traceparent: "00-zzzz-not-a-trace-01" } });
    const [server] = serverSpans();
    expect(server?.parentSpanContext).toBeUndefined();
    expect(server?.spanContext().traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(server?.spanContext().traceId).not.toBe("00000000000000000000000000000000");
  });

  it("an all-zero trace id in traceparent is rejected (W3C): new root trace", async () => {
    await t.app.inject({
      method: "GET",
      url: "/api/stats",
      headers: { traceparent: "00-00000000000000000000000000000000-00f067aa0ba902b7-01" },
    });
    expect(serverSpans()[0]?.parentSpanContext).toBeUndefined();
  });

  it("a not-found resolve: link.resolve records link.found=false, the ROLLBACK is traced, no INSERT", async () => {
    await t.app.inject({ method: "GET", url: "/r/missing" });
    const server = serverSpans()[0];
    const spans = exporter.getFinishedSpans().filter((s) => s.spanContext().traceId === server?.spanContext().traceId);
    const resolve = spans.find((s) => s.name === "link.resolve");
    expect(resolve?.attributes).toMatchObject({ "link.slug": "missing", "link.found": false });
    expect(spans.filter((s) => s.kind === SpanKind.CLIENT).map((s) => s.name)).toEqual(["BEGIN", "UPDATE", "ROLLBACK"]);
    expect(server?.attributes["http.response.status_code"]).toBe(404);
  });

  it("db spans carry the statement without its parameters and the operation name", async () => {
    await t.app.inject({ method: "GET", url: "/r/abc" });
    const update = exporter.getFinishedSpans().find((s) => s.kind === SpanKind.CLIENT && s.name === "UPDATE");
    expect(update?.attributes).toMatchObject({
      "db.system.name": "postgresql",
      "db.operation.name": "UPDATE",
      "db.query.summary": "UPDATE resolve",
    });
    expect(String(update?.attributes["db.query.text"])).toContain("$1");
    expect(String(update?.attributes["db.query.text"])).not.toContain("abc");
  });

  it("a failing database: link.resolve, the server span and the request line are errors", async () => {
    const logs = new LogSink();
    const config = loadConfig({ ...ENV, DATABASE_URL: UNREACHABLE_DB });
    const app = buildApp({ config, logger: createLogger(config, logs) });
    try {
      expect((await app.inject({ method: "GET", url: "/r/abc" })).statusCode).toBe(500);
      const server = serverSpans().find((s) => s.name === "GET /r/{slug}");
      expect(server?.status.code).toBe(SpanStatusCode.ERROR);
      const resolve = exporter.getFinishedSpans().find((s) => s.name === "link.resolve");
      expect(resolve?.status.code).toBe(SpanStatusCode.ERROR);
      expect(resolve?.parentSpanContext?.spanId).toBe(server?.spanContext().spanId);
      expect(requestLines(logs)).toMatchObject([{ level: "error", status: 500, route: "/r/{slug}" }]);
      expect(logs.lines.join("\n")).not.toContain("fake-secret-pw");
    } finally {
      await app.close();
    }
  });

  it("a failing statement sets its client span status to error", async () => {
    const logs = new LogSink();
    const config = loadConfig({ ...ENV, DATABASE_URL: UNREACHABLE_DB });
    const app = buildApp({ config, logger: createLogger(config, logs) });
    try {
      expect((await app.inject({ method: "GET", url: "/api/links/abc" })).statusCode).toBe(500);
      const db = exporter.getFinishedSpans().filter((s) => s.kind === SpanKind.CLIENT);
      expect(db.map((s) => s.attributes["db.query.summary"])).toEqual(["SELECT get_link"]);
      expect(db[0]?.status.code).toBe(SpanStatusCode.ERROR);
      expect(db[0]?.attributes["error.type"]).toEqual(expect.any(String));
    } finally {
      await app.close();
    }
  });
});

describe("telemetry helpers", () => {
  it("withSpan and withDbSpan rethrow and mark the span as error", async () => {
    await expect(withSpan("edge.internal", () => Promise.reject(new TypeError("boom")))).rejects.toThrow("boom");
    await expect(withDbSpan("select 1", undefined, () => Promise.reject(new Error("db down")))).rejects.toThrow("db down");
    const [internal, client] = exporter.getFinishedSpans();
    expect(internal).toMatchObject({ name: "edge.internal", kind: SpanKind.INTERNAL });
    expect(internal?.status.code).toBe(SpanStatusCode.ERROR);
    expect(internal?.attributes["error.type"]).toBe("TypeError");
    expect(client).toMatchObject({ name: "SELECT", kind: SpanKind.CLIENT });
    expect(client?.attributes["db.query.summary"]).toBeUndefined();
    expect(client?.status.code).toBe(SpanStatusCode.ERROR);
  });

  it("withDbSpan names a statement without a leading keyword QUERY", async () => {
    await withDbSpan("   ", undefined, () => Promise.resolve(1));
    expect(exporter.getFinishedSpans()[0]?.name).toBe("QUERY");
  });

  it("traceFields: nothing without a span or for an invalid span context", () => {
    expect(traceFields(undefined)).toEqual({});
    expect(traceFields(trace.wrapSpanContext({ traceId: "0".repeat(32), spanId: "0".repeat(16), traceFlags: 0 }))).toEqual({});
  });

  it("tracer() is a no-op tracer without an initialised provider", async () => {
    await shutdownTracing();
    try {
      const span = tracer().startSpan("noop");
      expect(span.isRecording()).toBe(false);
      span.end();
    } finally {
      initTracing(t.config, { spanProcessors: [new SimpleSpanProcessor({ exporter })] });
    }
    expect(exporter.getFinishedSpans()).toEqual([]);
  });
});

describe("log lines", () => {
  it("outside a request: no trace_id/span_id; inside an active span: the span's ids", () => {
    const logs = new LogSink();
    const logger = createLogger(loadConfig(ENV), logs);
    logger.info("outside");
    const span = tracer().startSpan("edge.active");
    context.with(trace.setSpan(context.active(), span), () => logger.info("inside"));
    span.end();
    const [outside, inside] = logs.records();
    expect(outside).not.toHaveProperty("trace_id");
    expect(outside).not.toHaveProperty("span_id");
    expect(inside).toMatchObject({ trace_id: span.spanContext().traceId, span_id: span.spanContext().spanId });
  });

  it("levels are words; LOG_LEVEL=debug shows debug, the default (info) hides it", () => {
    const debugLogs = new LogSink();
    const debug = createLogger(loadConfig({ ...ENV, LOG_LEVEL: "DEBUG" }), debugLogs);
    debug.debug("d");
    debug.info("i");
    debug.warn("w");
    debug.error("e");
    expect(debugLogs.records().map((r) => r.level)).toEqual(["debug", "info", "warn", "error"]);

    const infoLogs = new LogSink();
    const info = createLogger(loadConfig(ENV), infoLogs);
    info.debug("hidden");
    expect(infoLogs.lines).toEqual([]);

    const errorLogs = new LogSink();
    const error = createLogger(loadConfig({ ...ENV, LOG_LEVEL: "error" }), errorLogs);
    error.warn("hidden");
    error.error("shown");
    expect(errorLogs.records().map((r) => r.msg)).toEqual(["shown"]);
  });

  it("every line has the base fields and no pino defaults (pid, hostname, time)", () => {
    const logs = new LogSink();
    createLogger(loadConfig(ENV), logs).warn("x");
    const [line] = logs.records();
    expect(Object.keys(line ?? {}).sort()).toEqual(["env", "level", "msg", "project", "service", "ts", "version"]);
    expect(line).toMatchObject({ service: "shortlinks", version: ENV.APP_VERSION, env: "qa", project: "b", level: "warn" });
  });

  it("LOG_LEVEL=warn hides the request lines (they are info)", async () => {
    const logs = new LogSink();
    const config = loadConfig({ ...ENV, LOG_LEVEL: "warn" });
    const app = buildApp({ config, pool: t.pool, logger: createLogger(config, logs) });
    try {
      await app.inject({ method: "GET", url: "/version" });
      expect(logs.lines).toEqual([]);
    } finally {
      await app.close();
    }
  });

  it("errorFields: type, message and stack of an Error; a non-Error is described too", () => {
    const err = new RangeError("out of range");
    expect(errorFields(err)).toEqual({ error: { type: "RangeError", message: "out of range", stack: err.stack } });
    expect(errorFields("plain")).toEqual({ error: { type: "string", message: "plain" } });
  });

  it("the duration_ms of a request line is a non-negative number in milliseconds", async () => {
    await t.app.inject({ method: "GET", url: "/version" });
    const [line] = requestLines();
    expect(typeof line?.duration_ms).toBe("number");
    expect(line?.duration_ms as number).toBeGreaterThanOrEqual(0);
    expect(line?.duration_ms as number).toBeLessThan(10_000);
  });
});

describe("migrate and seed log lines", () => {
  it("migrate and seed write JSON lines with their outcome, no DATABASE_URL", async () => {
    const db = await createTestDatabase();
    try {
      const logs = new LogSink();
      const env = { ...ENV, APP_ENV: "dev", DATABASE_URL: db.url };
      const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
      try {
        expect(await main(["migrate"], env, logs)).toBe(0);
        expect(await main(["migrate"], env, logs)).toBe(0);
        expect(await main(["seed", "--if-empty"], env, logs)).toBe(0);
        expect(await main(["seed", "--if-empty"], env, logs)).toBe(0);
        expect(await main(["seed", "--reset"], env, logs)).toBe(0);
      } finally {
        stderr.mockRestore();
      }
      const records = logs.records();
      expect(records.map((r) => r.msg)).toEqual(["migrate", "migrate", "seed", "seed", "seed"]);
      for (const r of records) {
        expect(r).toMatchObject({ level: "info", service: "shortlinks", env: "dev", project: "b", version: ENV.APP_VERSION });
        expect(r.ts).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      }
      expect((records[0]?.applied as unknown[]).length).toBeGreaterThan(0);
      expect(records[1]?.applied).toEqual([]);
      expect(records.slice(2).map((r) => [r.mode, r.loaded])).toEqual([
        ["if-empty", true],
        ["if-empty", false],
        ["reset", true],
      ]);
      // The URL and its credentials part never appear (the test password itself is a short common word).
      const url = new URL(db.url);
      const text = logs.lines.join("\n");
      expect(text).not.toContain(db.url);
      expect(text).not.toContain(`${url.username}:${url.password}@`);
      expect(text).not.toContain("postgres://");
      expect(records.some((r) => "DATABASE_URL" in r || "settings" in r)).toBe(false);
    } finally {
      await db.drop();
    }
  });
});

describe("metrics wiring", () => {
  it("each app has its own registry; routeTemplate handles several params", async () => {
    const a = createMetrics(loadConfig(ENV));
    const b = createMetrics(loadConfig(ENV));
    a.observeRequest("GET", "/version", 200, 0.01);
    expect((await a.httpRequests.get()).values).toHaveLength(1);
    expect((await b.httpRequests.get()).values).toHaveLength(0);
    expect(routeTemplate("/a/:x/b/:y_z")).toBe("/a/{x}/b/{y_z}");
    expect(routeTemplate("/api/stats")).toBe("/api/stats");
  });

  it("the duration histogram records seconds, not milliseconds", async () => {
    const m = createMetrics(loadConfig(ENV));
    m.observeRequest("POST", "/api/links", 201, 0.02);
    const hist = await m.httpDuration.get();
    const sum = hist.values.find((v) => v.metricName === "http_server_request_duration_seconds_sum");
    expect(sum?.value).toBeCloseTo(0.02);
    expect(sum?.labels).toMatchObject({ method: "post", route: "/api/links", status: "201" });
  });

  it("the db query observer follows the newest app and is handed back when it closes", async () => {
    const second = createMetrics(loadConfig(ENV));
    const app2 = buildApp({ config: loadConfig(ENV), pool: t.pool, logger: createLogger(loadConfig(ENV), new LogSink()), metrics: second });
    await app2.ready();
    const count = async (m: typeof second) =>
      (await m.dbQueryDuration.get()).values.find(
        (v) => v.metricName === "shortlinks_db_query_duration_seconds_count" && v.labels.query === "global_stats",
      )?.value ?? 0;
    const firstBefore = await count(t.metrics);
    await timedQuery(t.pool, "global_stats", "SELECT 1");
    expect(await count(second)).toBe(1);
    expect(await count(t.metrics)).toBe(firstBefore);
    await app2.close();
    await timedQuery(t.pool, "global_stats", "SELECT 1");
    expect(await count(t.metrics)).toBe(firstBefore + 1);
    expect(await count(second)).toBe(1);
  });

  it("setQueryObserver with `only` does not replace a newer observer", () => {
    const older = (): void => undefined;
    const newer = (): void => undefined;
    const original = setQueryObserver(older);
    try {
      setQueryObserver(newer);
      // The older owner closing must not clobber the newer one.
      expect(setQueryObserver(undefined, older)).toBe(newer);
      expect(setQueryObserver(newer)).toBe(newer);
    } finally {
      setQueryObserver(original);
    }
  });
});
