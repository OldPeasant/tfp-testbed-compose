// Settings of testbed-spec section 6 used by tbb-api (src/config.ts).
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { ConfigError, loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  it("defaults: no database, BASE_URL from the default port, no CORS origins, unknown version", () => {
    expect(loadConfig({})).toEqual({
      databaseUrl: undefined,
      baseUrl: "http://localhost:8080",
      corsOrigins: [],
      appEnv: "unknown",
      version: "unknown",
      commit: "unknown",
      project: "b",
      logLevel: "info",
      otelEndpoint: undefined,
      faults: { errorRate: 0, latencyMs: 0, latencyJitterMs: 0, slowQueryMs: 0, routes: "all" },
    });
  });

  it("LOG_LEVEL: debug, info, warn, error (any case); anything else is a ConfigError naming it", () => {
    for (const level of ["debug", "info", "warn", "error"]) expect(loadConfig({ LOG_LEVEL: level }).logLevel).toBe(level);
    expect(loadConfig({ LOG_LEVEL: "WARN" }).logLevel).toBe("warn");
    expect(loadConfig({ LOG_LEVEL: "" }).logLevel).toBe("info");
    for (const bad of ["trace", "fatal", "verbose", "1"]) {
      expect(() => loadConfig({ LOG_LEVEL: bad })).toThrow(ConfigError);
      expect(() => loadConfig({ LOG_LEVEL: bad })).toThrow(/LOG_LEVEL/);
    }
  });

  it("OTEL_EXPORTER_OTLP_ENDPOINT: unset or empty means no export", () => {
    expect(loadConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: "" }).otelEndpoint).toBeUndefined();
    expect(loadConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: "http://otel:4318" }).otelEndpoint).toBe("http://otel:4318");
  });

  it("BASE_URL default follows PORT", () => {
    expect(loadConfig({ PORT: "9000" }).baseUrl).toBe("http://localhost:9000");
  });

  it("empty values count as unset", () => {
    const c = loadConfig({ DATABASE_URL: "", BASE_URL: "", APP_ENV: "", APP_VERSION: "", CORS_ORIGINS: "" });
    expect(c.databaseUrl).toBeUndefined();
    expect(c.baseUrl).toBe("http://localhost:8080");
    expect(c.appEnv).toBe("unknown");
    expect(c.corsOrigins).toEqual([]);
  });

  it("strips trailing slashes from BASE_URL so short_url has exactly one slash before /r/", () => {
    const config = loadConfig({ BASE_URL: "http://localhost:8081//" });
    expect(config.baseUrl).toBe("http://localhost:8081");
  });

  it("splits CORS_ORIGINS on commas, trimming blanks and dropping empty entries", () => {
    expect(loadConfig({ CORS_ORIGINS: " http://a.test ,,http://b.test, " }).corsOrigins).toEqual([
      "http://a.test",
      "http://b.test",
    ]);
  });

  it("a single CORS origin is honoured by the app", async () => {
    const app = buildApp({ config: loadConfig({ CORS_ORIGINS: "http://localhost:8191" }) });
    const res = await app.inject({ method: "GET", url: "/healthz", headers: { origin: "http://localhost:8191" } });
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:8191");
    await app.close();
  });
});
