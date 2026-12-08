#!/usr/bin/env node
// The `shortlinks` CLI: entrypoint of the API image (SPEC.md "Commands").
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import type { DestinationStream } from "pino";
import { buildApp } from "./app.js";
import { loadConfig, type Config } from "./config.js";
import { createPool } from "./db.js";
import { faultSettings } from "./faults.js";
import { createLogger, errorFields, type Logger } from "./log.js";
import { migrate } from "./migrate.js";
import { SeedRefused, seedIfEmpty, seedReset } from "./seed.js";
import { initTracing, shutdownTracing } from "./telemetry.js";

const USAGE = "usage: shortlinks <serve|migrate|seed [--if-empty|--reset]>";

/** Parses PORT (testbed-spec section 6), default 8080. */
export function parsePort(value: string | undefined): number {
  if (value === undefined || value === "") return 8080;
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65535) {
    throw new Error(`invalid PORT: ${value}`);
  }
  return port;
}

/** The effective settings logged at startup. Never DATABASE_URL or other secrets. */
export function startupSettings(config: Config, port: number): Record<string, unknown> {
  return {
    APP_ENV: config.appEnv,
    APP_VERSION: config.version,
    APP_COMMIT: config.commit,
    TESTBED_PROJECT: config.project,
    BASE_URL: config.baseUrl,
    PORT: port,
    LOG_LEVEL: config.logLevel,
    CORS_ORIGINS: config.corsOrigins.join(","),
    OTEL_EXPORTER_OTLP_ENDPOINT: config.otelEndpoint ?? "",
    ...faultSettings(config.faults),
  };
}

async function serve(env: NodeJS.ProcessEnv, logs?: DestinationStream): Promise<number> {
  const port = parsePort(env.PORT);
  const config = loadConfig(env);
  const logger = createLogger(config, logs);
  initTracing(config);
  const app = buildApp({ config, logger });
  await app.listen({ port, host: "0.0.0.0" });
  logger.info({ settings: startupSettings(config, port) }, "started");
  const stop = (): void => {
    void app
      .close()
      .then(() => shutdownTracing())
      .catch((err: unknown) => logger.error(errorFields(err), "shutdown failed"))
      .then(() => process.exit(0));
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  return new Promise<number>(() => {
    // Runs until a signal stops it.
  });
}

// Progress goes to stderr: stdout is reserved for JSON log lines (testbed-spec section 6).
function say(message: string): void {
  process.stderr.write(`shortlinks: ${message}\n`);
}

function requireDatabaseUrl(env: NodeJS.ProcessEnv): string {
  const url = loadConfig(env).databaseUrl;
  if (url === undefined) throw new Error("DATABASE_URL is not set");
  return url;
}

async function runMigrate(env: NodeJS.ProcessEnv, logs?: DestinationStream): Promise<number> {
  const logger = createLogger(loadConfig(env), logs);
  const pool = createPool(requireDatabaseUrl(env));
  try {
    const applied = await migrate(pool);
    logger.info({ applied }, "migrate");
    say(applied.length === 0 ? "migrate: up to date" : `migrate: applied ${applied.join(", ")}`);
    return 0;
  } finally {
    await pool.end();
  }
}

async function runSeed(args: string[], env: NodeJS.ProcessEnv, logs?: DestinationStream): Promise<number> {
  const mode = args.length === 1 ? args[0] : undefined;
  if (mode !== "--if-empty" && mode !== "--reset") {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  const config = loadConfig(env);
  // Refuse before touching the database (testbed-spec section 4).
  if (mode === "--reset" && config.appEnv !== "dev") {
    say(`seed --reset refused: APP_ENV is ${JSON.stringify(config.appEnv)}, not "dev"`);
    return 2;
  }
  const logger: Logger = createLogger(config, logs);
  const pool = createPool(requireDatabaseUrl(env));
  try {
    if (mode === "--reset") {
      await seedReset(pool, config.appEnv);
      logger.info({ mode: "reset", loaded: true }, "seed");
      say("seed: reset to the baseline");
    } else {
      const loaded = await seedIfEmpty(pool);
      logger.info({ mode: "if-empty", loaded }, "seed");
      say(loaded ? "seed: baseline loaded" : "seed: links not empty, nothing to do");
    }
    return 0;
  } catch (err) {
    if (err instanceof SeedRefused) {
      say(err.message);
      return 2;
    }
    throw err;
  } finally {
    await pool.end();
  }
}

/** Runs one CLI command and returns its exit code. */
export async function main(
  argv: string[],
  env: NodeJS.ProcessEnv = process.env,
  /** Where JSON log lines go; default stdout. */
  logs?: DestinationStream,
): Promise<number> {
  const [command] = argv;
  switch (command) {
    case "serve":
      return serve(env, logs);
    case "migrate":
      return runMigrate(env, logs);
    case "seed":
      return runSeed(argv.slice(1), env, logs);
    default:
      process.stderr.write(`${USAGE}\n`);
      return 2;
  }
}

/**
 * A logger for a fatal error. Built without loadConfig, so an invalid setting of any kind (the error
 * being reported) still yields the JSON line; error lines pass at every LOG_LEVEL anyway.
 */
function fatalLogger(env: NodeJS.ProcessEnv = process.env): Logger {
  const nonEmpty = (v: string | undefined): string | undefined => (v === undefined || v === "" ? undefined : v);
  return createLogger({
    logLevel: "info",
    version: nonEmpty(env.APP_VERSION) ?? "unknown",
    appEnv: nonEmpty(env.APP_ENV) ?? "unknown",
    project: nonEmpty(env.TESTBED_PROJECT) ?? "b",
  });
}

/** An uncaught exception or unhandled rejection: one JSON error line (testbed-spec section 6), exit 1. */
function onUnhandled(err: unknown): void {
  fatalLogger().error(errorFields(err), "unhandled error");
  process.exit(1);
}

function isEntrypoint(): boolean {
  const script = process.argv[1];
  if (script === undefined) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(script)).href;
  } catch {
    return false;
  }
}

if (isEntrypoint()) {
  // Installed only when run as the CLI, never in a process that imports this module (tests).
  process.on("uncaughtException", onUnhandled);
  process.on("unhandledRejection", onUnhandled);
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err: unknown) => {
      process.stderr.write(`shortlinks: ${err instanceof Error ? err.message : String(err)}\n`);
      fatalLogger().error(errorFields(err), "startup failed");
      process.exit(1);
    },
  );
}
