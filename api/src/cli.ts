#!/usr/bin/env node
// The `shortlinks` CLI: entrypoint of the API image (SPEC.md "Commands").
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { buildApp } from "./app.js";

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
  const app = buildApp();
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

/** Runs one CLI command and returns its exit code. */
export async function main(argv: string[], env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const [command] = argv;
  switch (command) {
    case "serve":
      return serve(env);
    case "migrate":
    case "seed":
      process.stderr.write(`shortlinks ${command}: not implemented\n`);
      return 1;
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
