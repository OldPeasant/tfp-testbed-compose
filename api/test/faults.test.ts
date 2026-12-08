// Fault injection of testbed-spec section 5, and its tests of section 7.
import { InMemorySpanExporter, SimpleSpanProcessor, type ReadableSpan } from "@opentelemetry/sdk-trace";
import { SpanKind } from "@opentelemetry/api";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startupSettings } from "../src/cli.js";
import { ConfigError, loadConfig, type FaultConfig } from "../src/config.js";
import { errorFor, faultsApply, latencyFor } from "../src/faults.js";
import { initTracing, shutdownTracing } from "../src/telemetry.js";
import { createTestApp, type TestApp } from "./helpers.js";

const OFF: FaultConfig = { errorRate: 0, latencyMs: 0, latencyJitterMs: 0, slowQueryMs: 0, routes: "all" };

describe("FAULT_* settings", () => {
  it("all default to off; empty means the default", () => {
    expect(loadConfig({}).faults).toEqual(OFF);
    expect(
      loadConfig({
        FAULT_ERROR_RATE: "",
        FAULT_LATENCY_MS: "",
        FAULT_LATENCY_JITTER_MS: "",
        FAULT_SLOW_QUERY_MS: "",
        FAULT_ROUTES: "",
      }).faults,
    ).toEqual(OFF);
  });

  it("parses valid values", () => {
    expect(
      loadConfig({
        FAULT_ERROR_RATE: "0.25",
        FAULT_LATENCY_MS: "200",
        FAULT_LATENCY_JITTER_MS: "50",
        FAULT_SLOW_QUERY_MS: "300",
        FAULT_ROUTES: "resolve",
      }).faults,
    ).toEqual({ errorRate: 0.25, latencyMs: 200, latencyJitterMs: 50, slowQueryMs: 300, routes: "resolve" });
    for (const [v, n] of [["0", 0], ["1", 1], ["1.0", 1], [".5", 0.5], ["0.", 0]] as const) {
      expect(loadConfig({ FAULT_ERROR_RATE: v }).faults.errorRate).toBe(n);
    }
    expect(loadConfig({ FAULT_ROUTES: "all" }).faults.routes).toBe("all");
    expect(loadConfig({ FAULT_LATENCY_MS: "0" }).faults.latencyMs).toBe(0);
  });

  it.each([
    ["FAULT_ERROR_RATE", ["1.01", "2", "-0.1", "abc", "1e-1", "NaN", "Infinity", "0x1", "50%"]],
    ["FAULT_LATENCY_MS", ["-1", "1.5", "abc", "1e3", "+5", "2147483648"]],
    ["FAULT_LATENCY_JITTER_MS", ["-1", "0.5", "x"]],
    ["FAULT_SLOW_QUERY_MS", ["-5", "1.5", "slow"]],
    ["FAULT_ROUTES", ["api", "ALL", "none", "resolve,api"]],
  ])("invalid %s values are a ConfigError naming it", (name, values) => {
    for (const value of values) {
      expect(() => loadConfig({ [name]: value })).toThrow(ConfigError);
      expect(() => loadConfig({ [name]: value })).toThrow(new RegExp(name));
    }
  });

  it("the startup log settings include the faults", () => {
    const config = loadConfig({ FAULT_ERROR_RATE: "0.5", FAULT_ROUTES: "resolve" });
    expect(startupSettings(config, 8080)).toMatchObject({
      FAULT_ERROR_RATE: 0.5,
      FAULT_LATENCY_MS: 0,
      FAULT_LATENCY_JITTER_MS: 0,
      FAULT_SLOW_QUERY_MS: 0,
      FAULT_ROUTES: "resolve",
    });
  });
});

describe("fault helpers", () => {
  it("faultsApply: resolve always, API only with routes=all, never health/metrics/version", () => {
    const all = OFF;
    const resolve: FaultConfig = { ...OFF, routes: "resolve" };
    for (const route of ["/api/links", "/api/links/{slug}", "/api/links/{slug}/stats", "/api/stats"]) {
      expect(faultsApply(all, route)).toBe(true);
      expect(faultsApply(resolve, route)).toBe(false);
    }
    expect(faultsApply(all, "/r/{slug}")).toBe(true);
    expect(faultsApply(resolve, "/r/{slug}")).toBe(true);
    for (const route of ["/healthz", "/readyz", "/version", "/metrics", "unmatched"]) {
      expect(faultsApply(all, route)).toBe(false);
      expect(faultsApply(resolve, route)).toBe(false);
    }
  });

  it("latencyFor: fixed part plus uniform 0..jitter", () => {
    expect(latencyFor(OFF)).toBe(0);
    expect(latencyFor({ ...OFF, latencyMs: 100 })).toBe(100);
    expect(latencyFor({ ...OFF, latencyMs: 100, latencyJitterMs: 50 }, () => 0)).toBe(100);
    expect(latencyFor({ ...OFF, latencyMs: 100, latencyJitterMs: 50 }, () => 0.5)).toBe(125);
    for (let i = 0; i < 100; i++) {
      const ms = latencyFor({ ...OFF, latencyJitterMs: 20 });
      expect(ms).toBeGreaterThanOrEqual(0);
      expect(ms).toBeLessThanOrEqual(20);
    }
  });

  it("errorFor: that fraction of requests", () => {
    expect(errorFor(OFF, () => 0)).toBe(false);
    expect(errorFor({ ...OFF, errorRate: 1 }, () => 0.999999)).toBe(true);
    expect(errorFor({ ...OFF, errorRate: 0.3 }, () => 0.29)).toBe(true);
    expect(errorFor({ ...OFF, errorRate: 0.3 }, () => 0.3)).toBe(false);
  });
});

const exporter = new InMemorySpanExporter();
const apps: TestApp[] = [];

async function appWith(env: NodeJS.ProcessEnv): Promise<TestApp> {
  const t = await createTestApp(env);
  apps.push(t);
  await t.pool.query("INSERT INTO links (slug, url) VALUES ('abc', 'https://example.com/target')");
  return t;
}

async function metricsText(t: TestApp): Promise<string> {
  return t.metrics.registry.metrics();
}

/** The value of one sample line of the Prometheus text, or undefined. */
function sample(text: string, series: string): number | undefined {
  const line = text.split("\n").find((l) => l.startsWith(`${series} `));
  return line === undefined ? undefined : Number(line.slice(series.length + 1));
}

function requestLines(t: TestApp): Array<Record<string, unknown>> {
  return t.logs.records().filter((r) => r.msg === "request");
}

function serverSpans(): ReadableSpan[] {
  return exporter.getFinishedSpans().filter((s) => s.kind === SpanKind.SERVER);
}

const UNAFFECTED = ["/healthz", "/readyz", "/version", "/metrics"];

beforeAll(() => {
  initTracing(loadConfig({}), { spanProcessors: [new SimpleSpanProcessor({ exporter })] });
});
afterEach(async () => {
  for (const t of apps.splice(0)) await t.close();
  exporter.reset();
});
afterAll(async () => {
  await shutdownTracing();
});

describe("FAULT_ERROR_RATE", () => {
  it("1: every API and resolve request is 500 injected_fault, counted, on the span and the log line", async () => {
    const t = await appWith({ FAULT_ERROR_RATE: "1" });
    const requests = [
      { method: "GET" as const, url: "/r/abc" },
      { method: "GET" as const, url: "/api/links" },
      { method: "GET" as const, url: "/api/links/abc" },
      { method: "GET" as const, url: "/api/links/abc/stats" },
      { method: "GET" as const, url: "/api/stats" },
      { method: "POST" as const, url: "/api/links", payload: { url: "https://example.com/x" } },
    ];
    for (const r of requests) {
      const res = await t.app.inject(r);
      expect(res.statusCode, `${r.method} ${r.url}`).toBe(500);
      expect(res.json()).toEqual({ error: "injected_fault", message: expect.any(String) as unknown });
      expect(res.headers["content-type"]).toBe("application/json; charset=utf-8");
    }
    const text = await metricsText(t);
    expect(sample(text, 'shortlinks_faults_injected_total{fault="error"}')).toBe(requests.length);
    expect(sample(text, 'shortlinks_faults_active{fault="error_rate"}')).toBe(1);
    // Before any database work: nothing resolved, created or recorded.
    expect(sample(text, 'shortlinks_redirects_total{result="found"}')).toBe(0);
    expect(sample(text, "shortlinks_links_created_total")).toBe(0);
    expect(sample(text, 'shortlinks_db_query_duration_seconds_count{query="resolve"}')).toBe(0);
    const { rows } = await t.pool.query<{ n: number }>("SELECT (SELECT count(*) FROM links) + (SELECT count(*) FROM hits) AS n");
    expect(rows[0]?.n).toBe(1);
    expect(sample(text, 'http_server_requests_total{method="get",route="/r/{slug}",status="500"}')).toBe(1);

    const lines = requestLines(t);
    expect(lines).toHaveLength(requests.length);
    for (const line of lines) expect(line).toMatchObject({ level: "error", status: 500, fault: "error" });
    const spans = serverSpans();
    expect(spans).toHaveLength(requests.length);
    for (const span of spans) expect(span.attributes["testbed.fault"]).toBe("error");
  });

  it("0.5: roughly half the requests fail, and only those are counted", async () => {
    const t = await appWith({ FAULT_ERROR_RATE: "0.5" });
    let failed = 0;
    for (let i = 0; i < 200; i++) {
      const res = await t.app.inject({ method: "GET", url: "/api/links/abc" });
      if (res.statusCode === 500) failed++;
      else expect(res.statusCode).toBe(200);
    }
    expect(failed).toBeGreaterThan(50);
    expect(failed).toBeLessThan(150);
    expect(sample(await metricsText(t), 'shortlinks_faults_injected_total{fault="error"}')).toBe(failed);
  });

  it("never affects /healthz, /readyz, /version, /metrics, 404s, 405s or preflights", async () => {
    const t = await appWith({ FAULT_ERROR_RATE: "1", CORS_ORIGINS: "http://web.test" });
    for (const url of UNAFFECTED) expect((await t.app.inject({ method: "GET", url })).statusCode, url).toBe(200);
    expect((await t.app.inject({ method: "GET", url: "/nope" })).statusCode).toBe(404);
    expect((await t.app.inject({ method: "DELETE", url: "/api/links" })).statusCode).toBe(405);
    const preflight = await t.app.inject({
      method: "OPTIONS",
      url: "/api/links",
      headers: { origin: "http://web.test", "access-control-request-method": "POST" },
    });
    expect(preflight.statusCode).toBe(204);
    expect(sample(await metricsText(t), 'shortlinks_faults_injected_total{fault="error"}')).toBe(0);
    for (const line of requestLines(t)) expect(line).not.toHaveProperty("fault");
  });
});

describe("FAULT_LATENCY_MS and FAULT_LATENCY_JITTER_MS", () => {
  it("every API and resolve request waits at least the latency; counted and marked", async () => {
    const t = await appWith({ FAULT_LATENCY_MS: "150" });
    for (const url of ["/r/abc", "/api/stats"]) {
      const start = performance.now();
      const res = await t.app.inject({ method: "GET", url });
      expect(performance.now() - start, url).toBeGreaterThanOrEqual(145);
      expect(res.statusCode).toBe(url === "/r/abc" ? 302 : 200);
    }
    const text = await metricsText(t);
    expect(sample(text, 'shortlinks_faults_injected_total{fault="latency"}')).toBe(2);
    expect(sample(text, 'shortlinks_faults_active{fault="latency_ms"}')).toBe(150);
    // The wait is request time: it shows up in the request duration.
    expect(sample(text, 'http_server_request_duration_seconds_bucket{le="0.1",method="get",route="/api/stats",status="200"}')).toBe(0);
    for (const line of requestLines(t)) {
      expect(line).toMatchObject({ fault: "latency" });
      expect(line.duration_ms as number).toBeGreaterThanOrEqual(145);
    }
    for (const span of serverSpans()) expect(span.attributes["testbed.fault"]).toBe("latency");
  });

  it("jitter adds a random 0..jitter per request", async () => {
    const t = await appWith({ FAULT_LATENCY_MS: "20", FAULT_LATENCY_JITTER_MS: "60" });
    const durations: number[] = [];
    for (let i = 0; i < 8; i++) {
      const start = performance.now();
      await t.app.inject({ method: "GET", url: "/api/stats" });
      durations.push(performance.now() - start);
    }
    for (const d of durations) expect(d).toBeGreaterThanOrEqual(19);
    // With 8 uniform draws in 0..60, not all fall within 1 ms of each other.
    expect(Math.max(...durations) - Math.min(...durations)).toBeGreaterThan(1);
    const text = await metricsText(t);
    expect(sample(text, 'shortlinks_faults_active{fault="latency_jitter_ms"}')).toBe(60);
    expect(sample(text, 'shortlinks_faults_injected_total{fault="latency"}')).toBe(8);
  });

  it("latency and error together: both counted, both on the span and log line", async () => {
    const t = await appWith({ FAULT_LATENCY_MS: "10", FAULT_ERROR_RATE: "1" });
    const res = await t.app.inject({ method: "GET", url: "/api/stats" });
    expect(res.statusCode).toBe(500);
    expect(requestLines(t)[0]).toMatchObject({ fault: "latency,error" });
    expect(serverSpans()[0]?.attributes["testbed.fault"]).toBe("latency,error");
  });

  it("never delays /healthz, /readyz, /version, /metrics", async () => {
    const t = await appWith({ FAULT_LATENCY_MS: "500" });
    for (const url of UNAFFECTED) {
      const start = performance.now();
      expect((await t.app.inject({ method: "GET", url })).statusCode).toBe(200);
      expect(performance.now() - start, url).toBeLessThan(400);
    }
    expect(sample(await metricsText(t), 'shortlinks_faults_injected_total{fault="latency"}')).toBe(0);
  });
});

describe("FAULT_SLOW_QUERY_MS", () => {
  it("the resolve lookup takes that long in the database: shortlinks_db_query_duration_seconds{query=resolve}", async () => {
    const t = await appWith({ FAULT_SLOW_QUERY_MS: "300" });
    const res = await t.app.inject({ method: "GET", url: "/r/abc" });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("https://example.com/target");
    const text = await metricsText(t);
    expect(sample(text, 'shortlinks_db_query_duration_seconds_count{query="resolve"}')).toBe(1);
    expect(sample(text, 'shortlinks_db_query_duration_seconds_bucket{le="0.25",query="resolve"}')).toBe(0);
    expect(sample(text, 'shortlinks_db_query_duration_seconds_bucket{le="0.5",query="resolve"}')).toBe(1);
    expect(sample(text, 'shortlinks_db_query_duration_seconds_sum{query="resolve"}')).toBeGreaterThanOrEqual(0.3);
    // The hit insert is not slowed down.
    expect(sample(text, 'shortlinks_db_query_duration_seconds_bucket{le="0.25",query="insert_hit"}')).toBe(1);
    expect(sample(text, 'shortlinks_faults_injected_total{fault="slow_query"}')).toBe(1);
    expect(sample(text, 'shortlinks_faults_active{fault="slow_query_ms"}')).toBe(300);
    // Still a normal resolve: the hit is recorded.
    const { rows } = await t.pool.query<{ hits: number }>("SELECT hits FROM links WHERE slug = 'abc'");
    expect(rows[0]?.hits).toBe(1);
    expect(requestLines(t)[0]).toMatchObject({ status: 302, fault: "slow_query" });

    // The time is a database span (the resolve statement), not app time.
    const server = serverSpans()[0];
    expect(server?.attributes["testbed.fault"]).toBe("slow_query");
    const dbSpan = exporter
      .getFinishedSpans()
      .find((s) => s.kind === SpanKind.CLIENT && (s.attributes["db.query.text"] as string | undefined)?.includes("pg_sleep") === true);
    expect(dbSpan).toBeDefined();
    const ms = (dbSpan?.duration[0] ?? 0) * 1000 + (dbSpan?.duration[1] ?? 0) / 1e6;
    expect(ms).toBeGreaterThanOrEqual(295);
  });

  it("an unknown slug is still slow and still a 404 with nothing recorded", async () => {
    const t = await appWith({ FAULT_SLOW_QUERY_MS: "100" });
    const res = await t.app.inject({ method: "GET", url: "/r/nope" });
    expect(res.statusCode).toBe(404);
    const text = await metricsText(t);
    expect(sample(text, 'shortlinks_db_query_duration_seconds_sum{query="resolve"}')).toBeGreaterThanOrEqual(0.1);
    expect(sample(text, 'shortlinks_redirects_total{result="not_found"}')).toBe(1);
    const { rows } = await t.pool.query<{ n: number }>("SELECT count(*) AS n FROM hits");
    expect(rows[0]?.n).toBe(0);
  });

  it("does not affect other queries", async () => {
    const t = await appWith({ FAULT_SLOW_QUERY_MS: "300" });
    expect((await t.app.inject({ method: "GET", url: "/api/links/abc" })).statusCode).toBe(200);
    const text = await metricsText(t);
    expect(sample(text, 'shortlinks_db_query_duration_seconds_bucket{le="0.25",query="get_link"}')).toBe(1);
    expect(sample(text, 'shortlinks_faults_injected_total{fault="slow_query"}')).toBe(0);
    expect(requestLines(t)[0]).not.toHaveProperty("fault");
  });
});

describe("FAULT_ROUTES", () => {
  it("resolve: the API is left alone, resolve gets the faults", async () => {
    const t = await appWith({ FAULT_ERROR_RATE: "1", FAULT_LATENCY_MS: "100", FAULT_ROUTES: "resolve" });
    const api = [
      { method: "GET" as const, url: "/api/links" },
      { method: "GET" as const, url: "/api/links/abc" },
      { method: "GET" as const, url: "/api/links/abc/stats" },
      { method: "GET" as const, url: "/api/stats" },
      { method: "POST" as const, url: "/api/links", payload: { url: "https://example.com/x" } },
    ];
    for (const r of api) {
      const start = performance.now();
      const res = await t.app.inject(r);
      expect(res.statusCode, `${r.method} ${r.url}`).toBe(r.method === "POST" ? 201 : 200);
      expect(performance.now() - start).toBeLessThan(90);
    }
    for (const url of UNAFFECTED) expect((await t.app.inject({ method: "GET", url })).statusCode, url).toBe(200);
    const resolve = await t.app.inject({ method: "GET", url: "/r/abc" });
    expect(resolve.statusCode).toBe(500);
    expect(resolve.json()).toMatchObject({ error: "injected_fault" });
    const text = await metricsText(t);
    expect(sample(text, 'shortlinks_faults_injected_total{fault="error"}')).toBe(1);
    expect(sample(text, 'shortlinks_faults_injected_total{fault="latency"}')).toBe(1);
    const faulty = requestLines(t).filter((l) => "fault" in l);
    expect(faulty).toEqual([expect.objectContaining({ route: "/r/{slug}", fault: "latency,error" })]);
  });
});

describe("shortlinks_faults_active", () => {
  it("reports 0 for every setting when off", async () => {
    const t = await appWith({});
    const text = await metricsText(t);
    for (const f of ["error_rate", "latency_ms", "latency_jitter_ms", "slow_query_ms"]) {
      expect(sample(text, `shortlinks_faults_active{fault="${f}"}`), f).toBe(0);
    }
    for (const f of ["error", "latency", "slow_query"]) {
      expect(sample(text, `shortlinks_faults_injected_total{fault="${f}"}`), f).toBe(0);
    }
  });

  it("reports the configured values", async () => {
    const t = await appWith({
      FAULT_ERROR_RATE: "0.2",
      FAULT_LATENCY_MS: "1",
      FAULT_LATENCY_JITTER_MS: "2",
      FAULT_SLOW_QUERY_MS: "3",
    });
    const text = await metricsText(t);
    expect(sample(text, 'shortlinks_faults_active{fault="error_rate"}')).toBe(0.2);
    expect(sample(text, 'shortlinks_faults_active{fault="latency_ms"}')).toBe(1);
    expect(sample(text, 'shortlinks_faults_active{fault="latency_jitter_ms"}')).toBe(2);
    expect(sample(text, 'shortlinks_faults_active{fault="slow_query_ms"}')).toBe(3);
  });
});
