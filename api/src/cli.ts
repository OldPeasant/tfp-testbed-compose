#!/usr/bin/env node
// The `shortlinks` CLI: entrypoint of the API image (SPEC.md "Commands").
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createPool } from "./db.js";
import { migrate } from "./migrate.js";
import { SeedRefused, seedIfEmpty, seedReset } from "./seed.js";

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

async function serve(env: NodeJS.ProcessEnv): Promise<number> {
  const port = parsePort(env.PORT);
  const app = buildApp({ config: loadConfig(env) });
  await app.listen({ port, host: "0.0.0.0" });
  const stop = (): void => {
    void app.close().then(() => process.exit(0));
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

async function runMigrate(env: NodeJS.ProcessEnv): Promise<number> {
  const pool = createPool(requireDatabaseUrl(env));
  try {
    const applied = await migrate(pool);
    say(applied.length === 0 ? "migrate: up to date" : `migrate: applied ${applied.join(", ")}`);
    return 0;
  } finally {
    await pool.end();
  }
}

async function runSeed(args: string[], env: NodeJS.ProcessEnv): Promise<number> {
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
  const pool = createPool(requireDatabaseUrl(env));
  try {
    if (mode === "--reset") {
      await seedReset(pool, config.appEnv);
      say("seed: reset to the baseline");
    } else {
      say((await seedIfEmpty(pool)) ? "seed: baseline loaded" : "seed: links not empty, nothing to do");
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
export async function main(argv: string[], env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const [command] = argv;
  switch (command) {
    case "serve":
      return serve(env);
    case "migrate":
      return runMigrate(env);
    case "seed":
      return runSeed(argv.slice(1), env);
    default:
      process.stderr.write(`${USAGE}\n`);
      return 2;
  }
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
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err: unknown) => {
      process.stderr.write(`shortlinks: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exit(1);
    },
  );
}
