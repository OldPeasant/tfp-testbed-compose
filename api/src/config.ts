// Settings read at startup from the environment (testbed-spec section 6).
// Includes the fault injection settings of section 5 (FAULT_*); faults.ts applies them.

export interface Config {
  /** Unset in tests that don't need a database. */
  databaseUrl: string | undefined;
  /** Prefix of `short_url`, without a trailing slash. */
  baseUrl: string;
  corsOrigins: string[];
  appEnv: string;
  version: string;
  commit: string;
  project: string;
  /** `debug`, `info`, `warn` or `error` (LOG_LEVEL, default `info`). */
  logLevel: LogLevel;
  /** OTLP/HTTP endpoint; unset = no trace export. */
  otelEndpoint: string | undefined;
  faults: FaultConfig;
}

export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** A setting with an invalid value: the service refuses to start (the message names the setting). */
export class ConfigError extends Error {
  constructor(
    readonly setting: string,
    message: string,
  ) {
    super(message);
    this.name = "ConfigError";
  }
}

function parseLogLevel(value: string | undefined): LogLevel {
  if (value === undefined) return "info";
  const level = value.toLowerCase();
  if (!(LOG_LEVELS as readonly string[]).includes(level)) {
    throw new ConfigError("LOG_LEVEL", `invalid LOG_LEVEL: ${value} (expected ${LOG_LEVELS.join(", ")})`);
  }
  return level as LogLevel;
}

export interface FaultConfig {
  /** Fraction of requests answered with 500 injected_fault, 0-1. */
  errorRate: number;
  /** Every request waits this long (ms) before it is handled. */
  latencyMs: number;
  /** Plus a uniformly random 0..this (ms), per request. */
  latencyJitterMs: number;
  /** Added `pg_sleep` (ms) in the resolve lookup statement. */
  slowQueryMs: number;
  /** Which requests the faults apply to: all API and resolve requests, or only `GET /r/{slug}`. */
  routes: "all" | "resolve";
}

/** Upper bound of the millisecond settings: about 24 days, the largest setTimeout delay. */
const MAX_MS = 2_147_483_647;

function parseRate(name: string, value: string | undefined): number {
  if (value === undefined) return 0;
  const rate = Number(value);
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(value) || !(rate >= 0 && rate <= 1)) {
    throw new ConfigError(name, `invalid ${name}: ${value} (expected a number from 0 to 1)`);
  }
  return rate;
}

function parseMs(name: string, value: string | undefined): number {
  if (value === undefined) return 0;
  const ms = Number(value);
  if (!/^\d+$/.test(value) || ms > MAX_MS) {
    throw new ConfigError(name, `invalid ${name}: ${value} (expected an integer from 0 to ${MAX_MS})`);
  }
  return ms;
}

function parseRoutes(value: string | undefined): FaultConfig["routes"] {
  if (value === undefined) return "all";
  if (value !== "all" && value !== "resolve") {
    throw new ConfigError("FAULT_ROUTES", `invalid FAULT_ROUTES: ${value} (expected all or resolve)`);
  }
  return value;
}

/** Reads the FAULT_* settings; an empty value means the default. Invalid values throw ConfigError. */
export function loadFaults(env: NodeJS.ProcessEnv): FaultConfig {
  const get = (name: string): string | undefined => {
    const v = env[name]?.trim();
    return v === undefined || v === "" ? undefined : v;
  };
  return {
    errorRate: parseRate("FAULT_ERROR_RATE", get("FAULT_ERROR_RATE")),
    latencyMs: parseMs("FAULT_LATENCY_MS", get("FAULT_LATENCY_MS")),
    latencyJitterMs: parseMs("FAULT_LATENCY_JITTER_MS", get("FAULT_LATENCY_JITTER_MS")),
    slowQueryMs: parseMs("FAULT_SLOW_QUERY_MS", get("FAULT_SLOW_QUERY_MS")),
    routes: parseRoutes(get("FAULT_ROUTES")),
  };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const nonEmpty = (v: string | undefined): string | undefined => (v === undefined || v === "" ? undefined : v);
  return {
    databaseUrl: nonEmpty(env.DATABASE_URL),
    baseUrl: (nonEmpty(env.BASE_URL) ?? `http://localhost:${nonEmpty(env.PORT) ?? "8080"}`).replace(/\/+$/, ""),
    corsOrigins: (env.CORS_ORIGINS ?? "")
      .split(",")
      .map((o) => o.trim())
      .filter((o) => o !== ""),
    appEnv: nonEmpty(env.APP_ENV) ?? "unknown",
    version: nonEmpty(env.APP_VERSION) ?? "unknown",
    commit: nonEmpty(env.APP_COMMIT) ?? "unknown",
    project: nonEmpty(env.TESTBED_PROJECT) ?? "b",
    logLevel: parseLogLevel(nonEmpty(env.LOG_LEVEL)),
    otelEndpoint: nonEmpty(env.OTEL_EXPORTER_OTLP_ENDPOINT),
    faults: loadFaults(env),
  };
}
