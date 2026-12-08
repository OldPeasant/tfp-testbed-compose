// Tests of the compose deploy (task tbb-deploy): deploy/compose.yaml, deploy/<env>.env and
// scripts/deploy/up.sh (docs/testbed-environments.md sections 2, 4, 5 and 6).
// The compose file is only rendered with `docker compose config` (read-only: nothing is started,
// no image is pulled, the daemon is not needed). up.sh is copied into a throwaway "repo" and run
// with a fake `docker` on PATH that only records its arguments, so no compose project is touched.
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const COMPOSE_FILE = join(REPO, "deploy", "compose.yaml");
const UP_SH = join(REPO, "scripts", "deploy", "up.sh");
const VERSION = "0123456789ab"; // fictitious 12-hex version
const COMMIT = "0123456789abcdef0123456789abcdef01234567"; // fictitious full sha
const ENVS = ["dev", "qa", "prod"] as const;
type Env = (typeof ENVS)[number];
const ENV_DIGIT: Record<Env, number> = { dev: 1, qa: 2, prod: 3 };
const FAULT_DEFAULTS: Record<string, string> = {
  FAULT_ERROR_RATE: "0",
  FAULT_LATENCY_MS: "0",
  FAULT_LATENCY_JITTER_MS: "0",
  FAULT_SLOW_QUERY_MS: "0",
  FAULT_ROUTES: "all",
};
const APP_SERVICES = ["migrate", "seed", "api"] as const;

// ---- deploy/compose.yaml rendered by `docker compose config` -------------------------------------

interface Port { host_ip?: string; target: number; published?: string | number }
interface Service {
  image: string;
  command?: string[];
  environment?: Record<string, string | null>;
  env_file?: unknown;
  depends_on?: Record<string, { condition: string }>;
  ports?: Port[];
  networks?: Record<string, unknown>;
  volumes?: { type: string; source: string; target: string }[];
  healthcheck?: { test: string[] };
}
interface Config {
  services: Record<string, Service>;
  volumes?: Record<string, { name?: string; external?: boolean }>;
  networks?: Record<string, { name?: string; external?: boolean }>;
}

interface Rendered { status: number | null; stderr: string; config?: Config }

/** Renders the compose file for one env file; `shell` is the deploy's shell environment. */
function render(env: Env, shell: Record<string, string>, project = `tbb-config-test-${env}`): Rendered {
  const r = spawnSync("docker", ["compose", "-p", project, "-f", COMPOSE_FILE,
    "--env-file", join(REPO, "deploy", `${env}.env`), "config", "--format", "json"], {
    cwd: tmpdir(),
    encoding: "utf8",
    // Minimal env: no APP_*/FAULT_*/COMPOSE_* leak in from the machine running the tests.
    env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? tmpdir(), ...shell },
  });
  return {
    status: r.status,
    stderr: r.stderr,
    config: r.status === 0 ? (JSON.parse(r.stdout) as Config) : undefined,
  };
}

function svc(c: Config | undefined, name: string): Service {
  const s = c?.services[name];
  if (!s) throw new Error(`service ${name} missing`);
  return s;
}

describe("deploy/compose.yaml", () => {
  const rendered = {} as Record<Env, Config>;

  beforeAll(() => {
    for (const env of ENVS) {
      const r = render(env, { APP_VERSION: VERSION, APP_COMMIT: COMMIT });
      expect(r.status, r.stderr).toBe(0);
      rendered[env] = r.config as Config;
    }
  });

  it("has exactly the services db, migrate, seed, api and web", () => {
    for (const env of ENVS) {
      expect(Object.keys(rendered[env].services).sort()).toEqual(["api", "db", "migrate", "seed", "web"]);
    }
  });

  it("db is Postgres 17 with a healthcheck and a named volume", () => {
    const db = svc(rendered.qa, "db");
    expect(db.image).toMatch(/^postgres:17(-|$)/);
    expect(db.healthcheck?.test.join(" ")).toContain("pg_isready");
    expect(db.volumes).toEqual([
      expect.objectContaining({ type: "volume", source: "db-data", target: "/var/lib/postgresql/data" }),
    ]);
    expect(rendered.qa.volumes?.["db-data"]?.external).toBeFalsy();
  });

  it("orders db (healthy) -> migrate (completed) -> seed --if-empty (completed) -> api", () => {
    const c = rendered.dev;
    /** depends_on as {service: condition}. */
    const deps = (name: string): Record<string, string> => Object.fromEntries(
      Object.entries(svc(c, name).depends_on ?? {}).map(([k, v]) => [k, v.condition]));
    expect(deps("migrate")).toEqual({ db: "service_healthy" });
    expect(svc(c, "migrate").command).toEqual(["migrate"]);
    expect(deps("seed")).toEqual({ migrate: "service_completed_successfully" });
    expect(svc(c, "seed").command).toEqual(["seed", "--if-empty"]);
    expect(deps("api")).toEqual({ seed: "service_completed_successfully" });
    expect(svc(c, "api").command).toEqual(["serve"]);
    expect(svc(c, "web").depends_on).toBeUndefined(); // section 5 lists no dependency for web
  });

  it("api is on its own default network and on the external network tfp-testbed-obs", () => {
    const c = rendered.prod;
    expect(Object.keys(svc(c, "api").networks ?? {}).sort()).toEqual(["default", "tfp-testbed-obs"]);
    expect(c.networks?.["tfp-testbed-obs"]).toEqual(expect.objectContaining({ external: true, name: "tfp-testbed-obs" }));
    expect(c.networks?.default).toBeDefined(); // podman-compose needs `default: {}` declared
    expect(svc(c, "api").environment?.OTEL_EXPORTER_OTLP_ENDPOINT).toBe("http://otel-collector:4318");
  });

  it.each(ENVS)("%s: publishes 818x/819x/548x on 127.0.0.1 only", (env) => {
    const d = ENV_DIGIT[env];
    const c = rendered[env];
    const ports = (name: string): Port[] => svc(c, name).ports ?? [];
    for (const [name, host, target] of [["api", 8180 + d, 8080], ["web", 8190 + d, 8080], ["db", 5480 + d, 5432]] as const) {
      expect(ports(name).map((p) => [p.host_ip, String(p.published), p.target]), name)
        .toEqual([["127.0.0.1", String(host), target]]);
    }
    for (const name of ["migrate", "seed"]) expect(ports(name)).toEqual([]);
  });

  it.each(ENVS)("%s: settings of sections 2 and 4 (APP_ENV, BASE_URL, CORS_ORIGINS, API_BASE_URL)", (env) => {
    const d = ENV_DIGIT[env];
    const c = rendered[env];
    for (const name of APP_SERVICES) {
      expect(svc(c, name).environment, name).toEqual(expect.objectContaining({
        APP_ENV: env,
        APP_VERSION: VERSION,
        APP_COMMIT: COMMIT,
        TESTBED_PROJECT: "b",
        BASE_URL: `http://localhost:818${d}`,
        CORS_ORIGINS: `http://localhost:819${d}`,
        LOG_LEVEL: "info",
        PORT: "8080",
        DATABASE_URL: "postgres://shortlinks:shortlinks@db:5432/shortlinks",
      }));
      expect(svc(c, name).env_file, name).toBeUndefined(); // FAULT_* must stay interpolated (section 5)
    }
    expect(svc(c, "web").environment).toEqual({ API_BASE_URL: `http://localhost:818${d}` });
  });

  it.each(ENVS)("%s: images are localhost:5001/tfp-testbed-b/{api,web}:<version> (build once)", (env) => {
    const c = rendered[env];
    for (const name of APP_SERVICES) expect(svc(c, name).image).toBe(`localhost:5001/tfp-testbed-b/api:${VERSION}`);
    expect(svc(c, "web").image).toBe(`localhost:5001/tfp-testbed-b/web:${VERSION}`);
  });

  it.each(ENVS)("%s: all FAULT_* are off by default", (env) => {
    for (const name of APP_SERVICES) {
      expect(svc(rendered[env], name).environment, name).toEqual(expect.objectContaining(FAULT_DEFAULTS));
    }
  });

  it("APP_COMMIT defaults to 'unknown' when the deploy does not set it", () => {
    const r = render("dev", { APP_VERSION: VERSION });
    expect(r.status, r.stderr).toBe(0);
    expect(svc(r.config, "api").environment?.APP_COMMIT).toBe("unknown");
  });

  it("a shell FAULT_ERROR_RATE=1 overrides the env file for that deploy only (section 6)", () => {
    const r = render("qa", { APP_VERSION: VERSION, FAULT_ERROR_RATE: "1", FAULT_ROUTES: "resolve" });
    expect(r.status, r.stderr).toBe(0);
    for (const name of APP_SERVICES) {
      const e = svc(r.config, name).environment;
      expect(e?.FAULT_ERROR_RATE, name).toBe("1");
      expect(e?.FAULT_ROUTES, name).toBe("resolve");
      expect(e?.FAULT_LATENCY_MS, name).toBe("0"); // the others keep the file's value
    }
    // ... and the other environments, rendered without it, stay at 0 (checked above).
  });

  it("fails without APP_VERSION (the version only comes from the deploy)", () => {
    const r = render("prod", { APP_COMMIT: COMMIT });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("APP_VERSION");
  });

  it("separate compose projects get separate volumes and networks (isolation)", () => {
    const a = render("qa", { APP_VERSION: VERSION }, "tbb-config-test-one").config;
    const b = render("qa", { APP_VERSION: VERSION }, "tbb-config-test-two").config;
    expect(a?.volumes?.["db-data"]?.name).toBe("tbb-config-test-one_db-data");
    expect(b?.volumes?.["db-data"]?.name).toBe("tbb-config-test-two_db-data");
    expect(a?.networks?.default?.name).toBe("tbb-config-test-one_default");
    expect(b?.networks?.default?.name).toBe("tbb-config-test-two_default");
  });
});

// ---- deploy/<env>.env ----------------------------------------------------------------------------

function readEnvFile(env: Env): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of readFileSync(join(REPO, "deploy", `${env}.env`), "utf8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    out[t.slice(0, i)] = t.slice(i + 1);
  }
  return out;
}

describe("deploy/<env>.env", () => {
  it.each(ENVS)("%s.env has no APP_VERSION/APP_COMMIT and all faults off", (env) => {
    const vars = readEnvFile(env);
    expect(vars).not.toHaveProperty("APP_VERSION");
    expect(vars).not.toHaveProperty("APP_COMMIT");
    expect(Object.fromEntries(Object.entries(vars).filter(([k]) => k.startsWith("FAULT_")))).toEqual(FAULT_DEFAULTS);
  });

  it.each(ENVS)("%s.env holds the env's name, addresses and ports", (env) => {
    const d = ENV_DIGIT[env];
    expect(readEnvFile(env)).toEqual(expect.objectContaining({
      APP_ENV: env,
      BASE_URL: `http://localhost:818${d}`,
      CORS_ORIGINS: `http://localhost:819${d}`,
      API_BASE_URL: `http://localhost:818${d}`,
      API_PORT: `818${d}`,
      WEB_PORT: `819${d}`,
      DB_PORT: `548${d}`,
    }));
  });
});

// ---- scripts/deploy/up.sh ------------------------------------------------------------------------

// Records every call as one line of tab-separated arguments. For `compose` it also records the
// deploy and environment-setting variables it sees (one `env\t<name>=<value>` line each).
// `network inspect` fails when FAKE_DOCKER_NO_NETWORK=1.
const FAKE_DOCKER = `#!/bin/sh
{ printf '%s' "$1"; first="$1"; shift; for a in "$@"; do printf '\\t%s' "$a"; done; printf '\\n'; } >> "$FAKE_DOCKER_LOG"
if [ "$first" = network ] && [ "\${FAKE_DOCKER_NO_NETWORK:-}" = 1 ]; then echo "no such network" >&2; exit 1; fi
if [ "$first" = compose ]; then
  env | grep -E '^(APP_VERSION|APP_COMMIT|FAULT_[A-Za-z_]*|APP_ENV|BASE_URL|CORS_ORIGINS|LOG_LEVEL|API_PORT|WEB_PORT|DB_PORT|API_BASE_URL|IMAGE_REGISTRY|OTEL_EXPORTER_OTLP_ENDPOINT)=' \\
    | sort | sed 's/^/env\t/' >> "$FAKE_DOCKER_LOG"
fi
exit 0
`;
const USAGE = "usage: scripts/deploy/up.sh [-p <compose project>] <dev|qa|prod> <version> [FAULT_*=<value> ...]";

interface Sandbox { root: string; bin: string; log: string }
const dirs: string[] = [];

function sandbox(): Sandbox {
  const root = mkdtempSync(join(tmpdir(), "deploy-up-"));
  dirs.push(root);
  mkdirSync(join(root, "scripts", "deploy"), { recursive: true });
  copyFileSync(UP_SH, join(root, "scripts", "deploy", "up.sh"));
  const bin = join(root, "fakebin");
  mkdirSync(bin);
  writeFileSync(join(bin, "docker"), FAKE_DOCKER);
  chmodSync(join(bin, "docker"), 0o755);
  return { root, bin, log: join(root, "docker.log") };
}

interface Run { status: number | null; stdout: string; stderr: string; calls: string[][]; env: Record<string, string> }

function up(sb: Sandbox, args: string[], env: Record<string, string> = {}): Run {
  const result = spawnSync("sh", [join(sb.root, "scripts", "deploy", "up.sh"), ...args], {
    cwd: tmpdir(),
    encoding: "utf8",
    env: { PATH: `${sb.bin}:${process.env.PATH ?? ""}`, FAKE_DOCKER_LOG: sb.log, ...env },
  });
  const lines = (existsSync(sb.log) ? readFileSync(sb.log, "utf8") : "").split("\n").filter(Boolean);
  const calls = lines.filter((l) => !l.startsWith("env\t")).map((l) => l.split("\t"));
  const seen = Object.fromEntries(lines.filter((l) => l.startsWith("env\t")).map((l) => {
    const kv = l.slice(4);
    const i = kv.indexOf("=");
    return [kv.slice(0, i), kv.slice(i + 1)];
  }));
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, calls, env: seen };
}

const composeCalls = (r: Run): string[][] => r.calls.filter((c) => c[0] === "compose");

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("scripts/deploy/up.sh", () => {
  it("is valid sh", () => {
    expect(() => execFileSync("sh", ["-n", UP_SH])).not.toThrow();
  });

  it.each(ENVS)("%s: runs the documented compose command with APP_VERSION/APP_COMMIT exported", (env) => {
    const sb = sandbox();
    const r = up(sb, [env, VERSION], { APP_COMMIT: COMMIT });
    expect(r.status, r.stderr).toBe(0);
    expect(r.calls[0]).toEqual(["network", "inspect", "tfp-testbed-obs"]);
    expect(composeCalls(r)).toEqual([["compose", "-p", `tfp-testbed-b-${env}`, "-f", "deploy/compose.yaml",
      "--env-file", `deploy/${env}.env`, "up", "-d", "--wait", "--wait-timeout", "120"]]);
    expect(r.env).toEqual({ APP_VERSION: VERSION, APP_COMMIT: COMMIT });
    expect(r.stdout).toContain(`tfp-testbed-b-${env} <- ${VERSION} (${env})`);
  });

  it("runs from the repo root (relative deploy/ paths work from any working directory)", () => {
    const sb = sandbox();
    // This fake docker records only its working directory: up.sh must cd to the repo root.
    writeFileSync(join(sb.bin, "docker"), `#!/bin/sh\npwd >> "$FAKE_DOCKER_LOG"\nexit 0\n`);
    const r = up(sb, ["dev", VERSION]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.calls.map((c) => c[0])).toContain(sb.root);
  });

  it("passes FAULT_* arguments and FAULT_* from its environment through to compose", () => {
    const sb = sandbox();
    const r = up(sb, ["qa", VERSION, "FAULT_ERROR_RATE=1", "FAULT_ROUTES=resolve"], {
      APP_COMMIT: COMMIT, FAULT_LATENCY_MS: "250",
    });
    expect(r.status, r.stderr).toBe(0);
    expect(r.env).toEqual({
      APP_VERSION: VERSION, APP_COMMIT: COMMIT,
      FAULT_ERROR_RATE: "1", FAULT_ROUTES: "resolve", FAULT_LATENCY_MS: "250",
    });
  });

  it("-p overrides the compose project", () => {
    const sb = sandbox();
    const r = up(sb, ["-p", "tbb-example-project", "prod", VERSION]);
    expect(r.status, r.stderr).toBe(0);
    const [call] = composeCalls(r);
    expect(call?.slice(0, 3)).toEqual(["compose", "-p", "tbb-example-project"]);
    expect(call).toContain("deploy/prod.env");
  });

  it("COMPOSE overrides the compose command", () => {
    const sb = sandbox();
    writeFileSync(join(sb.bin, "fake-compose"), `#!/bin/sh\nprintf 'fake-compose\\t%s\\n' "$*" >> "$FAKE_DOCKER_LOG"\n`);
    chmodSync(join(sb.bin, "fake-compose"), 0o755);
    const r = up(sb, ["dev", VERSION], { COMPOSE: "fake-compose" });
    expect(r.status, r.stderr).toBe(0);
    expect(composeCalls(r)).toEqual([]);
    expect(r.calls.find((c) => c[0] === "fake-compose")?.[1]).toBe(
      "-p tfp-testbed-b-dev -f deploy/compose.yaml --env-file deploy/dev.env up -d --wait --wait-timeout 120");
  });

  it("APP_COMMIT is 'unknown' outside a git repo without APP_COMMIT", () => {
    const r = up(sandbox(), ["dev", VERSION]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.env.APP_COMMIT).toBe("unknown");
  });

  it("APP_COMMIT comes from git rev-parse <version> when the version is a commit of the repo", () => {
    const sb = sandbox();
    const git = (...args: string[]): string => execFileSync("git", ["-C", sb.root,
      "-c", "user.name=Test", "-c", "user.email=test@example.test", ...args], { encoding: "utf8" });
    git("init", "-q");
    git("commit", "-q", "--allow-empty", "-m", "fixture");
    const head = git("rev-parse", "HEAD").trim();
    const r = up(sb, ["dev", head.slice(0, 12)]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.env).toEqual({ APP_VERSION: head.slice(0, 12), APP_COMMIT: head });
  });

  it.each([
    ["no arguments", []],
    ["only an env", ["dev"]],
    ["-p without a value", ["-p"]],
    ["-p without env and version", ["-p", "x"]],
    ["unknown env", ["staging", VERSION]],
    ["env in upper case", ["QA", VERSION]],
    ["version too short", ["dev", "0123456789a"]],
    ["version too long", ["dev", "0123456789abc"]],
    ["version in upper case", ["dev", "0123456789AB"]],
    ["version is a branch name", ["dev", "main"]],
    ["non-FAULT extra argument", ["dev", VERSION, "APP_VERSION=fedcba987654"]],
    ["FAULT_ name without a value", ["dev", VERSION, "FAULT_ERROR_RATE"]],
    ["FAULT after a non-FAULT argument", ["dev", VERSION, "FAULT_ERROR_RATE=1", "LOG_LEVEL=debug"]],
    ["an undocumented FAULT_ name", ["dev", VERSION, "FAULT_FOO=1"]],
    ["a FAULT_ name with lower-case letters", ["dev", VERSION, "FAULT_Xabc=1"]],
    ["a FAULT_ name in lower case", ["dev", VERSION, "FAULT_error_rate=1"]],
    ["a FAULT_ name that is a prefix of a documented one", ["dev", VERSION, "FAULT_LATENCY=1"]],
    ["a FAULT_ name that extends a documented one", ["dev", VERSION, "FAULT_ROUTES_X=all"]],
    ["a FAULT_ name that is not a shell identifier", ["dev", VERSION, "FAULT_-X=1"]],
  ])("rejects %s with exit 2, prints the usage and runs nothing", (_name, args) => {
    const r = up(sandbox(), args);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain(USAGE);
    expect(r.calls).toEqual([]);
  });

  it("accepts each of the five documented FAULT_* settings", () => {
    const faults = {
      FAULT_ERROR_RATE: "0.5", FAULT_LATENCY_MS: "100", FAULT_LATENCY_JITTER_MS: "20",
      FAULT_SLOW_QUERY_MS: "300", FAULT_ROUTES: "resolve",
    };
    const r = up(sandbox(), ["qa", VERSION, ...Object.entries(faults).map(([k, v]) => `${k}=${v}`)],
      { APP_COMMIT: COMMIT });
    expect(r.status, r.stderr).toBe(0);
    expect(r.env).toEqual({ APP_VERSION: VERSION, APP_COMMIT: COMMIT, ...faults });
  });

  it("does not pass stray environment settings from its shell to compose (deploy/<env>.env wins)", () => {
    const r = up(sandbox(), ["qa", VERSION], {
      APP_COMMIT: COMMIT,
      APP_ENV: "dev", BASE_URL: "http://localhost:8080", CORS_ORIGINS: "http://localhost:5173",
      LOG_LEVEL: "debug", API_PORT: "8080", WEB_PORT: "5173", DB_PORT: "5432",
      API_BASE_URL: "http://localhost:8080",
    });
    expect(r.status, r.stderr).toBe(0);
    expect(composeCalls(r)[0]).toContain("deploy/qa.env");
    expect(r.env).toEqual({ APP_VERSION: VERSION, APP_COMMIT: COMMIT });
  });

  it("a stray APP_VERSION in its shell is replaced by the version argument", () => {
    const r = up(sandbox(), ["qa", VERSION], { APP_COMMIT: COMMIT, APP_VERSION: "fedcba987654" });
    expect(r.status, r.stderr).toBe(0);
    expect(r.env).toEqual({ APP_VERSION: VERSION, APP_COMMIT: COMMIT });
  });

  it("names the rejected argument and the five accepted FAULT_* names", () => {
    const r = up(sandbox(), ["dev", VERSION, "FAULT_FOO=1"]);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("'FAULT_FOO=1'");
    for (const name of ["FAULT_ERROR_RATE", "FAULT_LATENCY_MS", "FAULT_LATENCY_JITTER_MS",
      "FAULT_SLOW_QUERY_MS", "FAULT_ROUTES"]) expect(r.stderr).toContain(name);
  });

  it("passes the deliberate overrides IMAGE_REGISTRY and OTEL_EXPORTER_OTLP_ENDPOINT through", () => {
    const r = up(sandbox(), ["qa", VERSION], {
      APP_COMMIT: COMMIT, IMAGE_REGISTRY: "registry.example.test:5000",
      OTEL_EXPORTER_OTLP_ENDPOINT: "http://collector.example.test:4318",
    });
    expect(r.status, r.stderr).toBe(0);
    expect(r.env).toEqual({
      APP_VERSION: VERSION, APP_COMMIT: COMMIT, IMAGE_REGISTRY: "registry.example.test:5000",
      OTEL_EXPORTER_OTLP_ENDPOINT: "http://collector.example.test:4318",
    });
  });

  it("CONTAINER_CLI selects the CLI for the network check", () => {
    const sb = sandbox();
    writeFileSync(join(sb.bin, "podman"), `#!/bin/sh\nprintf 'podman\\t%s\\n' "$*" >> "$FAKE_DOCKER_LOG"\nexit 0\n`);
    chmodSync(join(sb.bin, "podman"), 0o755);
    const r = up(sb, ["dev", VERSION], { CONTAINER_CLI: "podman" });
    expect(r.status, r.stderr).toBe(0);
    expect(r.calls[0]).toEqual(["podman", "network inspect tfp-testbed-obs"]);
    expect(r.calls.filter((c) => c[0] === "network")).toEqual([]); // docker not used for the check
    expect(composeCalls(r)).toHaveLength(1); // compose still uses COMPOSE's default
  });

  it("names CONTAINER_CLI in the hint when the network is missing", () => {
    const sb = sandbox();
    writeFileSync(join(sb.bin, "podman"), `#!/bin/sh\nexit 1\n`);
    chmodSync(join(sb.bin, "podman"), 0o755);
    const r = up(sb, ["dev", VERSION], { CONTAINER_CLI: "podman" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("podman network create tfp-testbed-obs");
    expect(composeCalls(r)).toEqual([]);
  });

  it("fails with exit 1 (compose not run) when the network tfp-testbed-obs is missing", () => {
    const r = up(sandbox(), ["dev", VERSION], { FAKE_DOCKER_NO_NETWORK: "1" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("tfp-testbed-obs is missing");
    expect(composeCalls(r)).toEqual([]);
  });

  it("fails when compose fails", () => {
    const sb = sandbox();
    writeFileSync(join(sb.bin, "docker"),
      `#!/bin/sh\nprintf '%s\\n' "$1" >> "$FAKE_DOCKER_LOG"\n[ "$1" = compose ] && exit 3\nexit 0\n`);
    const r = up(sb, ["dev", VERSION]);
    expect(r.status).toBe(3);
  });
});
