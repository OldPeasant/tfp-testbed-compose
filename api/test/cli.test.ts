// Tests of the `shortlinks` CLI (src/cli.ts): PORT parsing, command dispatch and `serve`.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { main, parsePort } from "../src/cli.js";

const API_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CLI_SOURCE = join(API_DIR, "src", "cli.ts");

/** A TCP port that is free right now on 127.0.0.1. */
async function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolvePort(port));
    });
  });
}

/** Polls GET url until it answers (the server may still be starting). */
async function getWhenUp(url: string, timeoutMs = 10_000): Promise<Response> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      return await fetch(url);
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  throw new Error(`no answer from ${url}: ${String(lastError)}`);
}

interface CliRun {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

/** Runs the CLI source as a separate process (`node --import tsx <script> ...args`). */
function runCli(
  args: string[],
  options: {
    env?: NodeJS.ProcessEnv;
    script?: string;
    /** Extra node options before the script (e.g. another `--import`). */
    nodeArgs?: string[];
    onStart?: (kill: (signal?: NodeJS.Signals) => void) => void;
  } = {},
): Promise<CliRun> {
  return new Promise((resolveRun, reject) => {
    const nodeArgs = ["--import", "tsx", ...(options.nodeArgs ?? []), options.script ?? CLI_SOURCE, ...args];
    const child = spawn(process.execPath, nodeArgs, {
      cwd: API_DIR,
      env: { ...process.env, ...options.env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    // Never leave a server behind, even if the test fails.
    const guard = setTimeout(() => child.kill("SIGKILL"), 20_000);
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      clearTimeout(guard);
      resolveRun({ code, signal, stdout, stderr });
    });
    options.onStart?.((signal = "SIGTERM") => child.kill(signal));
  });
}

describe("parsePort", () => {
  it("defaults to 8080 when PORT is unset or empty", () => {
    expect(parsePort(undefined)).toBe(8080);
    expect(parsePort("")).toBe(8080);
  });

  it("accepts the bounds 1 and 65535", () => {
    expect(parsePort("1")).toBe(1);
    expect(parsePort("65535")).toBe(65535);
  });

  it.each(["0", "65536", "70000"])("rejects out-of-range port %s", (value) => {
    expect(() => parsePort(value)).toThrow(`invalid PORT: ${value}`);
  });

  it.each(["abc", "-1", "+80", "80.5", "1e3", "0x50", " 80", "80 ", "80abc"])(
    "rejects non-decimal-integer value %j",
    (value) => {
      expect(() => parsePort(value)).toThrow(/invalid PORT/);
    },
  );
});

describe("main command dispatch", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("migrate without DATABASE_URL rejects", async () => {
    await expect(main(["migrate"], {})).rejects.toThrow("DATABASE_URL is not set");
  });

  it.each([[["seed"]], [["seed", "--bogus"]], [["seed", "--if-empty", "--reset"]]])(
    "seed with wrong options %j prints usage and returns 2",
    async (argv) => {
      const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
      expect(await main(argv, {})).toBe(2);
      expect(stderr).toHaveBeenCalledWith(expect.stringMatching(/^usage: shortlinks/));
    },
  );

  it.each([[[]], [["bogus"]], [["SERVE"]]])("prints usage and returns 2 for %j", async (argv) => {
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    expect(await main(argv, {})).toBe(2);
    expect(stderr).toHaveBeenCalledWith(expect.stringMatching(/^usage: shortlinks <serve\|migrate\|seed/));
  });

  it("serve rejects an invalid PORT without listening", async () => {
    await expect(main(["serve"], { PORT: "not-a-port" })).rejects.toThrow("invalid PORT: not-a-port");
  });
});

describe("serve (in process)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("listens on PORT, answers /healthz and closes on SIGTERM with exit code 0", async () => {
    const port = await freePort();
    const handlers: Array<[string, () => void]> = [];
    const once = process.once.bind(process);
    vi.spyOn(process, "once").mockImplementation(((event: string, fn: () => void) => {
      if (event === "SIGTERM" || event === "SIGINT") {
        handlers.push([event, fn]); // captured instead of installed on the test worker
        return process;
      }
      return once(event, fn);
    }) as typeof process.once);
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as typeof process.exit);

    let settled = false;
    void main(["serve"], { PORT: String(port) }).finally(() => (settled = true));

    const res = await getWhenUp(`http://127.0.0.1:${port}/healthz`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
    expect(handlers.map(([event]) => event).sort()).toEqual(["SIGINT", "SIGTERM"]);
    expect(settled).toBe(false); // serve runs until a signal stops it

    const sigterm = handlers.find(([event]) => event === "SIGTERM")?.[1];
    sigterm?.();
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
    await expect(fetch(`http://127.0.0.1:${port}/healthz`)).rejects.toThrow();
  });
});

describe("shortlinks CLI process", () => {
  it("serve listens on PORT, answers /healthz and exits 0 on SIGTERM", async () => {
    const port = await freePort();
    let stop: () => void = () => undefined;
    const done = runCli(["serve"], { env: { PORT: String(port) }, onStart: (kill) => (stop = kill) });
    try {
      const res = await getWhenUp(`http://127.0.0.1:${port}/healthz`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ status: "ok" });
    } finally {
      stop();
    }
    const result = await done;
    expect(result.code).toBe(0);
  });

  it("serve writes only JSON log lines to stdout: started (no secrets) and one line per request", async () => {
    const port = await freePort();
    let stop: () => void = () => undefined;
    const env = {
      PORT: String(port),
      APP_ENV: "dev",
      APP_VERSION: "v-test",
      DATABASE_URL: "postgres://u:very-secret@127.0.0.1:1/none",
      OTEL_EXPORTER_OTLP_ENDPOINT: "",
    };
    const done = runCli(["serve"], { env, onStart: (kill) => (stop = kill) });
    try {
      await getWhenUp(`http://127.0.0.1:${port}/healthz`);
      expect((await fetch(`http://127.0.0.1:${port}/version`)).status).toBe(200);
      const metrics = await (await fetch(`http://127.0.0.1:${port}/metrics`)).text();
      expect(metrics).toContain('http_server_requests_total{method="get",route="/version",status="200"} 1');
    } finally {
      stop();
    }
    const result = await done;
    expect(result.code).toBe(0);
    expect(result.stdout).not.toContain("very-secret");
    const records = result.stdout
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(records.map((r) => r.msg)).toEqual(["started", "request"]);
    expect(records[0]).toMatchObject({ level: "info", service: "shortlinks", version: "v-test", env: "dev", project: "b" });
    expect(records[0]?.settings).toMatchObject({ PORT: port, APP_ENV: "dev", LOG_LEVEL: "info" });
    expect(records[1]).toMatchObject({ route: "/version", status: 200, trace_id: expect.stringMatching(/^[0-9a-f]{32}$/) as unknown });
  });

  // TW-5 / CR-8 (fifth test pass): maxParamLength is set via routerOptions, so starting the server
  // writes no Fastify deprecation warning (FSTDEP022) or any other process warning to stderr. Fastify
  // warns only once per process, so this runs in a fresh process instead of the shared test worker.
  it("serve starts without a Fastify deprecation or other process warning on stderr", async () => {
    const port = await freePort();
    let stop: () => void = () => undefined;
    const done = runCli(["serve"], { env: { PORT: String(port) }, onStart: (kill) => (stop = kill) });
    try {
      await getWhenUp(`http://127.0.0.1:${port}/healthz`);
      // The routerOptions limit is in effect in this process: an over-long slug is routed, so a wrong
      // method is 405 (with the default limit of 100 it would be the 404 fallback). No database needed.
      const res = await fetch(`http://127.0.0.1:${port}/r/${"w".repeat(101)}`, { method: "DELETE" });
      expect(res.status).toBe(405);
      expect(res.headers.get("allow")).toBe("GET, HEAD, OPTIONS");
    } finally {
      stop();
    }
    const result = await done;
    expect(result.code).toBe(0);
    expect(result.stderr).not.toMatch(/FSTDEP|FastifyWarning|DeprecationWarning|Warning:/);
  });

  it("serve with an invalid PORT exits 1 with the reason on stderr", async () => {
    const result = await runCli(["serve"], { env: { PORT: "99999" } });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("shortlinks: invalid PORT: 99999");
  });

  it("migrate without DATABASE_URL exits 1 with the reason on stderr", async () => {
    const result = await runCli(["migrate"], { env: { DATABASE_URL: "" } });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("shortlinks: DATABASE_URL is not set");
    // stdout holds only JSON log lines: here the error line (testbed-spec section 6).
    const lines = result.stdout.trim().split("\n");
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      level: "error",
      msg: "startup failed",
      service: "shortlinks",
      error: { type: "Error", message: "DATABASE_URL is not set" },
    });
  });

  // tbb-signals: an invalid LOG_LEVEL refuses startup (exit 1, the message names the setting) and
  // the error line on stdout is still JSON with the contract's fields (fatalLogger falls back to info).
  it("serve with an invalid LOG_LEVEL exits 1 with a JSON error line naming LOG_LEVEL", async () => {
    const result = await runCli(["serve"], { env: { PORT: String(await freePort()), LOG_LEVEL: "verbose" } });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("LOG_LEVEL");
    const lines = result.stdout.trim().split("\n");
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      level: "error",
      msg: "startup failed",
      service: "shortlinks",
      ts: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/) as unknown,
      error: { type: "ConfigError", message: expect.stringContaining("LOG_LEVEL") as unknown },
    });
  });

  // tbb-faults: an invalid FAULT_* value refuses startup the same way (testbed-spec section 5).
  it.each([
    ["FAULT_ERROR_RATE", "1.5"],
    ["FAULT_LATENCY_MS", "-1"],
    ["FAULT_LATENCY_JITTER_MS", "ten"],
    ["FAULT_SLOW_QUERY_MS", "2.5"],
    ["FAULT_ROUTES", "api"],
  ])("serve with %s=%s exits 1 with a JSON error line naming the setting", async (name, value) => {
    const result = await runCli(["serve"], { env: { PORT: String(await freePort()), [name]: value } });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(name);
    const lines = result.stdout.trim().split("\n");
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      level: "error",
      msg: "startup failed",
      error: { type: "ConfigError", message: expect.stringContaining(name) as unknown },
    });
  });

  // CR-2: the fatal-error logger does not re-validate the settings, so the JSON line is written
  // whatever setting is invalid, with the identity fields still taken from the environment.
  it("a startup failure with several invalid settings still writes the JSON error line", async () => {
    const result = await runCli(["serve"], {
      env: { PORT: "99999", LOG_LEVEL: "verbose", APP_ENV: "dev", APP_VERSION: "v-fatal" },
    });
    expect(result.code).toBe(1);
    const lines = result.stdout.trim().split("\n");
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      level: "error",
      msg: "startup failed",
      service: "shortlinks",
      env: "dev",
      version: "v-fatal",
      project: "b",
      error: { type: "Error", message: "invalid PORT: 99999" },
    });
  });

  // CR-3: an uncaught exception or unhandled rejection while serving is logged as one JSON error line
  // (testbed-spec section 6) and the process exits 1. A preloaded module raises it on SIGUSR2.
  it.each([
    ["uncaught exception", "throw new Error('tw-crash')"],
    ["unhandled rejection", "void Promise.reject(new Error('tw-crash'))"],
  ])("serve logs an %s as a JSON error line and exits 1", async (_kind, raise) => {
    const port = await freePort();
    const preload = `data:text/javascript,process.on("SIGUSR2", () => setImmediate(() => { ${raise}; }));`;
    let kill: (signal?: NodeJS.Signals) => void = () => undefined;
    const done = runCli(["serve"], {
      env: { PORT: String(port), APP_ENV: "dev" },
      nodeArgs: ["--import", preload],
      onStart: (k) => (kill = k),
    });
    try {
      await getWhenUp(`http://127.0.0.1:${port}/healthz`);
      kill("SIGUSR2");
    } catch (err) {
      kill();
      throw err;
    }
    const result = await done;
    expect(result.code).toBe(1);
    const records = result.stdout
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(records.at(-1)).toMatchObject({
      level: "error",
      msg: "unhandled error",
      service: "shortlinks",
      env: "dev",
      error: { type: "Error", message: "tw-crash", stack: expect.stringContaining("tw-crash") as unknown },
    });
  });

  // Round 2 (CR-2): the fatal logger falls back to the loadConfig defaults for empty identity settings
  // and writes the error line whatever LOG_LEVEL says (even an invalid or `error` one).
  it.each([
    ["empty identity settings", { LOG_LEVEL: "loud", APP_ENV: "", APP_VERSION: "", TESTBED_PROJECT: "" }, "unknown", "unknown", "b"],
    ["LOG_LEVEL=error", { LOG_LEVEL: "error", PORT: "0x50", APP_ENV: "qa", APP_VERSION: "v-err", TESTBED_PROJECT: "b" }, "qa", "v-err", "b"],
  ])("the startup-failure line with %s uses env/version/project fallbacks", async (_case, env, appEnv, version, project) => {
    const result = await runCli(["serve"], { env });
    expect(result.code).toBe(1);
    const lines = result.stdout.trim().split("\n");
    expect(lines).toHaveLength(1);
    const record = JSON.parse(lines[0] ?? "") as Record<string, unknown>;
    expect(record).toMatchObject({ level: "error", msg: "startup failed", env: appEnv, version, project });
    expect(record.error).toMatchObject({ type: expect.any(String) as unknown, message: expect.any(String) as unknown });
  });

  // Round 2 (CR-3): a rejection with a value that is not an Error is still one JSON error line.
  it("serve logs an unhandled rejection of a non-Error value as a JSON error line and exits 1", async () => {
    const port = await freePort();
    const preload = `data:text/javascript,process.on("SIGUSR2", () => setImmediate(() => { void Promise.reject("tw-plain-reason"); }));`;
    let kill: (signal?: NodeJS.Signals) => void = () => undefined;
    const done = runCli(["serve"], {
      env: { PORT: String(port), APP_ENV: "dev" },
      nodeArgs: ["--import", preload],
      onStart: (k) => (kill = k),
    });
    try {
      await getWhenUp(`http://127.0.0.1:${port}/healthz`);
      kill("SIGUSR2");
    } catch (err) {
      kill();
      throw err;
    }
    const result = await done;
    expect(result.code).toBe(1);
    const last = JSON.parse(result.stdout.trim().split("\n").at(-1) ?? "") as Record<string, unknown>;
    expect(last).toMatchObject({
      level: "error",
      msg: "unhandled error",
      env: "dev",
      error: { type: "string", message: "tw-plain-reason" },
    });
  });

  // Round 2 (CR-3): the process-wide handlers are installed only when cli.ts is the entry point, so
  // importing it (as this test file does) leaves the host process's crash handling alone.
  it("importing the CLI module installs no uncaughtException/unhandledRejection handler", async () => {
    const before = {
      uncaught: process.listeners("uncaughtException").length,
      rejection: process.listeners("unhandledRejection").length,
    };
    vi.resetModules();
    await import("../src/cli.js");
    expect(process.listeners("uncaughtException").map((f) => f.name)).not.toContain("onUnhandled");
    expect(process.listeners("unhandledRejection").map((f) => f.name)).not.toContain("onUnhandled");
    expect(process.listeners("uncaughtException")).toHaveLength(before.uncaught);
    expect(process.listeners("unhandledRejection")).toHaveLength(before.rejection);
  });

  // tbb-signals: "Never log DATABASE_URL or other secrets", also when the database is unreachable
  // or the URL is malformed and the command fails.
  it.each([
    ["unreachable", "postgres://fake-user:tw-leak-secret@127.0.0.1:1/nowhere"],
    ["malformed port", "postgres://fake-user:tw-leak-secret@127.0.0.1:notaport/nowhere"],
  ])("migrate with an %s DATABASE_URL fails without logging its password", async (_kind, url) => {
    const result = await runCli(["migrate"], { env: { DATABASE_URL: url } });
    expect(result.code).toBe(1);
    expect(result.stdout).not.toContain("tw-leak-secret");
    expect(result.stderr).not.toContain("tw-leak-secret");
    for (const line of result.stdout.trim().split("\n")) {
      expect(JSON.parse(line)).toMatchObject({ level: "error", service: "shortlinks" });
    }
  });

  it("an unknown command exits 2 with usage", async () => {
    const result = await runCli(["bogus"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toMatch(/^usage: shortlinks/);
  });

  it("runs when started through a symlink (as /usr/local/bin/shortlinks in the image)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "shortlinks-cli-"));
    try {
      const link = join(dir, "shortlinks-link.ts");
      symlinkSync(CLI_SOURCE, link);
      const result = await runCli(["seed"], { script: link });
      expect(result.code).toBe(2);
      expect(result.stderr).toMatch(/^usage: shortlinks/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
