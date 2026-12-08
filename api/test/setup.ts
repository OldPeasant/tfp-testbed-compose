// Vitest globalSetup: starts one disposable Postgres 17 container per test run and removes it
// afterwards. Tests get an empty database each from `createTestDatabase()` (test/db.ts).
//
// TEST_DATABASE_URL (an admin connection URL to an existing server) skips the container, e.g. for
// a CI service container. CONTAINER_CLI picks the container tool (default `docker`).
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import pg from "pg";
import type { TestProject } from "vitest/node";

const run = promisify(execFile);
const IMAGE = "postgres:17-alpine";
const READY_TIMEOUT_MS = 60_000;

declare module "vitest" {
  export interface ProvidedContext {
    pgAdminUrl: string;
  }
}

async function waitForPostgres(url: string): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  let lastError: unknown;
  while (Date.now() < deadline) {
    const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 2_000 });
    try {
      await client.connect();
      await client.query("SELECT 1");
      return;
    } catch (err) {
      lastError = err;
      await new Promise((resolve) => setTimeout(resolve, 250));
    } finally {
      await client.end().catch(() => undefined);
    }
  }
  throw new Error(`Postgres did not become ready in ${READY_TIMEOUT_MS} ms: ${String(lastError)}`);
}

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const external = process.env.TEST_DATABASE_URL;
  if (external) {
    await waitForPostgres(external);
    project.provide("pgAdminUrl", external);
    return () => Promise.resolve();
  }

  const cli = process.env.CONTAINER_CLI ?? "docker";
  const { stdout } = await run(cli, [
    "run", "--detach", "--rm",
    "--label", "tfp-testbed-b=test-postgres",
    "--env", "POSTGRES_PASSWORD=test",
    "--publish", "127.0.0.1::5432",
    "--tmpfs", "/var/lib/postgresql/data",
    IMAGE,
    // Throwaway data: durability off for speed.
    "-c", "fsync=off", "-c", "synchronous_commit=off", "-c", "full_page_writes=off",
  ]);
  const containerId = stdout.trim();
  const stop = async (): Promise<void> => {
    await run(cli, ["rm", "--force", containerId]).catch(() => undefined);
  };

  try {
    const { stdout: portOut } = await run(cli, ["port", containerId, "5432/tcp"]);
    const port = /:(\d+)\s*$/m.exec(portOut.trim().split("\n")[0] ?? "")?.[1];
    if (!port) throw new Error(`cannot read the published Postgres port from: ${portOut}`);
    const url = `postgres://postgres:test@127.0.0.1:${port}/postgres`;
    await waitForPostgres(url);
    project.provide("pgAdminUrl", url);
  } catch (err) {
    await stop();
    throw err;
  }
  return stop;
}
