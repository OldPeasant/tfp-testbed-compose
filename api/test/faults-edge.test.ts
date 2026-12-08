// Edge cases of the fault injection of testbed-spec section 5 (tbb-faults): setting parsing limits,
// migrate/seed refusing invalid FAULT_*, HEAD requests, faults before body parsing, span status,
// per-request isolation of the fault marks, and the latency setTimeout limit.
import { SpanKind, SpanStatusCode } from "@opentelemetry/api";
import { InMemorySpanExporter, SimpleSpanProcessor, type ReadableSpan } from "@opentelemetry/sdk-trace";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { main } from "../src/cli.js";
import { ConfigError, loadConfig } from "../src/config.js";
import { latencyFor } from "../src/faults.js";
import { initTracing, shutdownTracing } from "../src/telemetry.js";
import { createTestApp, type TestApp } from "./helpers.js";

const MAX_MS = 2_147_483_647;

describe("FAULT_* parsing edges", () => {
  it("surrounding whitespace is ignored and whitespace-only means the default", () => {
    expect(
      loadConfig({ FAULT_ERROR_RATE: " 0.5 ", FAULT_LATENCY_MS: "\t20\n", FAULT_ROUTES: " resolve " }).faults,
    ).toMatchObject({ errorRate: 0.5, latencyMs: 20, routes: "resolve" });
    expect(loadConfig({ FAULT_ERROR_RATE: "   ", FAULT_SLOW_QUERY_MS: " ", FAULT_ROUTES: "  " }).faults).toMatchObject({
      errorRate: 0,
      slowQueryMs: 0,
      routes: "all",
    });
  });

  it("the millisecond settings accept exactly the upper bound and reject one more", () => {
    for (const name of ["FAULT_LATENCY_MS", "FAULT_LATENCY_JITTER_MS", "FAULT_SLOW_QUERY_MS"]) {
      expect(() => loadConfig({ [name]: String(MAX_MS) }), name).not.toThrow();
      expect(() => loadConfig({ [name]: String(MAX_MS + 1) }), name).toThrow(ConfigError);
    }
    expect(loadConfig({ FAULT_SLOW_QUERY_MS: String(MAX_MS) }).faults.slowQueryMs).toBe(MAX_MS);
  });

  it("the rate accepts 0 and 1 in any decimal spelling, and rejects just above 1", () => {
    for (const [v, n] of [["0.0", 0], ["1.000", 1], ["00.25", 0.25], ["0.999999", 0.999999]] as const) {
      expect(loadConfig({ FAULT_ERROR_RATE: v }).faults.errorRate, v).toBe(n);
    }
    expect(loadConfig({ FAULT_ERROR_RATE: "1." }).faults.errorRate).toBe(1);
    // Just above 1, a sign, and malformed decimals are rejected.
    for (const v of ["1.0000001", "-0", "+0.5", ".", "0.5.1", "1,0"]) {
      expect(() => loadConfig({ FAULT_ERROR_RATE: v }), v).toThrow(ConfigError);
    }
  });

  it("latencyFor reaches but does not exceed latency + jitter", () => {
    const faults = { errorRate: 0, latencyMs: 10, latencyJitterMs: 40, slowQueryMs: 0, routes: "all" as const };
    expect(latencyFor(faults, () => 0.9999999)).toBeLessThanOrEqual(50);
    expect(latencyFor(faults, () => 0.9999999)).toBeGreaterThan(49.99);
  });

  it("latencyFor caps latency + jitter at the setTimeout maximum", () => {
    const faults = { errorRate: 0, latencyMs: MAX_MS, latencyJitterMs: 1000, slowQueryMs: 0, routes: "all" as const };
    expect(latencyFor(faults, () => 0.5)).toBe(MAX_MS);
    expect(latencyFor({ ...faults, latencyMs: MAX_MS - 100 }, () => 0.05)).toBe(MAX_MS - 50);
  });

  // Assumption (tasks/tbb-faults.md): an invalid FAULT_* also fails migrate and seed, like LOG_LEVEL.
  it.each([
    [["migrate"], "FAULT_ERROR_RATE", "2"],
    [["seed", "--reset"], "FAULT_ROUTES", "api"],
    [["seed", "--if-empty"], "FAULT_LATENCY_MS", "-1"],
  ])("main(%j) with %s=%s rejects with a ConfigError before touching the database", async (argv, name, value) => {
    const env = { DATABASE_URL: "postgres://fake-user:fake-pw@127.0.0.1:1/nowhere", [name]: value };
    const run = main(argv, env);
    await expect(run).rejects.toThrow(ConfigError);
    await expect(run).rejects.toThrow(new RegExp(name));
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

async function injected(t: TestApp, fault: string): Promise<number> {
  const metric = await t.metrics.faultsInjected.get();
  return metric.values.find((v) => String(v.labels.fault) === fault)?.value ?? 0;
}

async function redirects(t: TestApp, result: string): Promise<number> {
  const metric = await t.metrics.redirects.get();
  return metric.values.find((v) => String(v.labels.result) === result)?.value ?? 0;
}

function requestLines(t: TestApp): Array<Record<string, unknown>> {
  return t.logs.records().filter((r) => r.msg === "request");
}

function serverSpans(): ReadableSpan[] {
  return exporter.getFinishedSpans().filter((s) => s.kind === SpanKind.SERVER);
}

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

describe("injected error edges", () => {
  it("HEAD requests of GET routes are faulted like GET", async () => {
    const t = await appWith({ FAULT_ERROR_RATE: "1" });
    for (const url of ["/r/abc", "/api/stats", "/api/links/abc"]) {
      expect((await t.app.inject({ method: "HEAD", url })).statusCode, url).toBe(500);
    }
    for (const url of ["/healthz", "/version"]) {
      expect((await t.app.inject({ method: "HEAD", url })).statusCode, url).toBe(200);
    }
    expect(await injected(t, "error")).toBe(3);
    const { rows } = await t.pool.query<{ hits: number }>("SELECT hits FROM links WHERE slug = 'abc'");
    expect(rows[0]?.hits).toBe(0);
  });

  it("the error comes before body parsing: a malformed POST body still gets 500 injected_fault", async () => {
    const t = await appWith({ FAULT_ERROR_RATE: "1" });
    const res = await t.app.inject({
      method: "POST",
      url: "/api/links",
      headers: { "content-type": "application/json" },
      payload: "{not json",
    });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "injected_fault", message: "injected fault" });
    const { rows } = await t.pool.query<{ n: number }>("SELECT count(*)::int AS n FROM links");
    expect(rows[0]?.n).toBe(1);
  });

  it("an injected error sets the server span status to error and skips the slow query", async () => {
    const t = await appWith({ FAULT_ERROR_RATE: "1", FAULT_SLOW_QUERY_MS: "200" });
    const start = performance.now();
    const res = await t.app.inject({ method: "GET", url: "/r/abc" });
    expect(performance.now() - start).toBeLessThan(190);
    expect(res.statusCode).toBe(500);
    const [span] = serverSpans();
    expect(span?.status.code).toBe(SpanStatusCode.ERROR);
    expect(span?.attributes["testbed.fault"]).toBe("error");
    expect(await injected(t, "slow_query")).toBe(0);
    // Injected errors are not resolve outcomes (testbed-spec section 6).
    expect(await redirects(t, "found")).toBe(0);
    expect(await redirects(t, "not_found")).toBe(0);
    expect(exporter.getFinishedSpans().some((s) => s.kind === SpanKind.CLIENT)).toBe(false);
  });

  it("an unknown slug on /r is also answered with the injected error, not a 404", async () => {
    const t = await appWith({ FAULT_ERROR_RATE: "1" });
    const res = await t.app.inject({ method: "GET", url: "/r/does-not-exist" });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({ error: "injected_fault" });
  });
});

describe("FAULT_ROUTES=resolve with the slow query", () => {
  it("resolve is slowed down in the database, API reads are not", async () => {
    const t = await appWith({ FAULT_SLOW_QUERY_MS: "150", FAULT_ROUTES: "resolve" });
    expect((await t.app.inject({ method: "GET", url: "/api/links/abc" })).statusCode).toBe(200);
    expect((await t.app.inject({ method: "GET", url: "/r/abc" })).statusCode).toBe(302);
    expect(await injected(t, "slow_query")).toBe(1);
    const lines = requestLines(t);
    expect(lines.find((l) => l.route === "/api/links/{slug}")).not.toHaveProperty("fault");
    expect(lines.find((l) => l.route === "/r/{slug}")).toMatchObject({ fault: "slow_query" });
  });
});

describe("fault marks are per request", () => {
  it("concurrent delayed requests run in parallel and each carries only its own fault", async () => {
    const t = await appWith({ FAULT_LATENCY_MS: "100" });
    const start = performance.now();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => t.app.inject({ method: "GET", url: "/api/stats" })),
    );
    // Five waits of 100 ms overlap instead of adding up.
    expect(performance.now() - start).toBeLessThan(400);
    for (const r of results) expect(r.statusCode).toBe(200);
    expect(await injected(t, "latency")).toBe(5);
    const lines = requestLines(t);
    expect(lines).toHaveLength(5);
    for (const line of lines) expect(line.fault).toBe("latency");
    const spans = serverSpans();
    expect(spans).toHaveLength(5);
    for (const span of spans) expect(span.attributes["testbed.fault"]).toBe("latency");
    expect(new Set(lines.map((l) => l.trace_id)).size).toBe(5);
  });
});

describe("latency at the accepted upper bound", () => {
  // FAULT_LATENCY_MS and FAULT_LATENCY_JITTER_MS are each accepted up to 2147483647, but Node's
  // setTimeout replaces any delay above that with 1 ms. A request must still wait (at least) the
  // configured latency, not come back immediately.
  async function answeredWithin300ms(t: TestApp): Promise<"answered" | "still waiting"> {
    const pending = t.app.inject({ method: "GET", url: "/api/stats" }).then(() => "answered" as const);
    return Promise.race([
      pending,
      new Promise<"still waiting">((resolve) => setTimeout(() => resolve("still waiting"), 300)),
    ]);
  }

  it("FAULT_LATENCY_MS at the maximum delays the request", async () => {
    const t = await appWith({ FAULT_LATENCY_MS: String(MAX_MS) });
    expect(await answeredWithin300ms(t)).toBe("still waiting");
  });

  it("FAULT_LATENCY_MS at the maximum plus jitter still delays the request", async () => {
    const t = await appWith({ FAULT_LATENCY_MS: String(MAX_MS), FAULT_LATENCY_JITTER_MS: "1000" });
    expect(await answeredWithin300ms(t)).toBe("still waiting");
  });
});
