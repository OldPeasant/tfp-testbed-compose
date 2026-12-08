// Settings read at startup from the environment (testbed-spec section 6).
// Fault settings (section 5) are parsed by tbb-faults; signals settings by tbb-signals.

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
  };
}
