// Tests of the CI wrappers in scripts/ci/ (task tbb-ci) and the thin workflow that calls them.
// The scripts are copied into a throwaway "repo" (they cd to ../.. of themselves) and run with a
// fake `docker` on PATH that only records its arguments: no image is built, nothing is pushed,
// no network is used.
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CI_DIR = join(REPO, "scripts", "ci");
const SHA = "0123456789abcdef0123456789abcdef01234567"; // fictitious 40-char commit sha
const dirs: string[] = [];

// Records every call as one line of tab-separated arguments; `login` also records stdin.
// FAKE_DOCKER_FAIL=<subcommand> makes that subcommand fail; `run` prints a fake Trivy report and
// exits with FAKE_DOCKER_RUN_EXIT (default 0; Trivy's --exit-code status when it finds something);
// FAKE_DOCKER_RUN_EMPTY=1 makes `run` print nothing.
// `manifest inspect <ref>` finds only the refs listed (space-separated) in FAKE_DOCKER_EXISTING.
const FAKE_DOCKER = `#!/bin/sh
sub="$1"
{ printf '%s' "$1"; shift; for a in "$@"; do printf '\\t%s' "$a"; done; printf '\\n'; } >> "$FAKE_DOCKER_LOG"
if [ "$sub" = login ]; then printf 'stdin=%s\\n' "$(cat)" >> "$FAKE_DOCKER_LOG"; fi
if [ "\${FAKE_DOCKER_FAIL:-}" = "$sub" ]; then echo "fake docker: $sub failed" >&2; exit 1; fi
if [ "$sub" = manifest ]; then
  for ref in \${FAKE_DOCKER_EXISTING:-}; do
    if [ "$ref" = "$2" ]; then echo '{"fake":"manifest"}'; exit 0; fi
  done
  echo "no such manifest: $2" >&2; exit 1
fi
if [ "$sub" = run ]; then
  [ "\${FAKE_DOCKER_RUN_EMPTY:-}" = 1 ] || printf '{"SchemaVersion":2,"Results":[]}'
  exit "\${FAKE_DOCKER_RUN_EXIT:-0}"
fi
exit 0
`;

interface Sandbox {
  root: string;
  bin: string;
  log: string;
}

function sandbox(): Sandbox {
  const root = mkdtempSync(join(tmpdir(), "ci-scripts-"));
  dirs.push(root);
  mkdirSync(join(root, "scripts", "ci"), { recursive: true });
  for (const name of ["build.sh", "scan.sh", "test.sh"]) {
    copyFileSync(join(CI_DIR, name), join(root, "scripts", "ci", name));
  }
  const bin = join(root, "fakebin");
  mkdirSync(bin);
  writeFileSync(join(bin, "docker"), FAKE_DOCKER);
  chmodSync(join(bin, "docker"), 0o755);
  return { root, bin, log: join(root, "docker.log") };
}

interface Run {
  status: number | null;
  stdout: string;
  stderr: string;
  calls: string[][];
  log: string;
}

function runScript(sb: Sandbox, script: string, env: Record<string, string>, cwd = sb.root): Run {
  const result = spawnSync("sh", [join(sb.root, "scripts", "ci", script)], {
    cwd,
    encoding: "utf8",
    // Minimal env: no GITHUB_* or registry settings leak in from the machine running the tests.
    env: { PATH: `${sb.bin}:${process.env.PATH ?? ""}`, FAKE_DOCKER_LOG: sb.log, ...env },
  });
  const log = existsSync(sb.log) ? readFileSync(sb.log, "utf8") : "";
  const calls = log.split("\n").filter((l) => l && !l.startsWith("stdin=")).map((l) => l.split("\t"));
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, calls, log };
}

const sub = (r: Run, name: string): string[][] => r.calls.filter((c) => c[0] === name);
/** The value after `flag` in an argv. */
const arg = (argv: string[], flag: string): string | undefined => argv[argv.indexOf(flag) + 1];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("scripts/ci/*.sh", () => {
  it.each(["build.sh", "scan.sh", "test.sh"])("%s is valid sh", (name) => {
    expect(() => execFileSync("sh", ["-n", join(CI_DIR, name)])).not.toThrow();
  });

  it("test.sh runs scripts/check.sh (the same check as .taskcheck)", () => {
    const sb = sandbox();
    writeFileSync(join(sb.root, "scripts", "check.sh"), 'echo "fake check ran in $(pwd)"\nexit 7\n');
    const r = runScript(sb, "test.sh", {}, tmpdir());
    expect(r.stdout).toContain("fake check ran");
    expect(r.status).toBe(7); // its exit status is the check's
  });
});

describe("scripts/ci/build.sh", () => {
  const ghEnv = { GITHUB_SHA: SHA, GITHUB_REPOSITORY: "Example-Org/Short-Links", PUSH: "0" };

  it("builds api and web once, tagged with the first 12 characters of the commit sha", () => {
    const r = runScript(sandbox(), "build.sh", ghEnv);
    expect(r.status, r.stderr).toBe(0);
    const builds = sub(r, "build");
    expect(builds).toHaveLength(2);
    expect(builds.map((b) => arg(b, "-t"))).toEqual([
      "ghcr.io/example-org/short-links/api:0123456789ab",
      "ghcr.io/example-org/short-links/web:0123456789ab",
    ]);
    expect(builds.map((b) => arg(b, "-f"))).toEqual(["api/Dockerfile", "web/Dockerfile"]);
    for (const b of builds) {
      expect(b.at(-1)).toBe("."); // build context is the repo root
      expect(b).toContain(`org.opencontainers.image.revision=${SHA}`);
      expect(b).toContain("org.opencontainers.image.version=0123456789ab");
    }
    expect(r.stdout).toContain("build: ok (0123456789ab)");
  });

  it("PUSH=0 only builds: no login and no push, even with a token", () => {
    const r = runScript(sandbox(), "build.sh", { ...ghEnv, GITHUB_TOKEN: "fake-token" });
    expect(r.status, r.stderr).toBe(0);
    expect(sub(r, "login")).toEqual([]);
    expect(sub(r, "push")).toEqual([]);
  });

  it("pushes both images by default after logging in to the registry with the token on stdin", () => {
    const r = runScript(sandbox(), "build.sh", {
      GITHUB_SHA: SHA, GITHUB_REPOSITORY: "example-org/short-links",
      GITHUB_TOKEN: "fake-token-123", GITHUB_ACTOR: "example-bot",
    });
    expect(r.status, r.stderr).toBe(0);
    expect(sub(r, "login")).toEqual([["login", "ghcr.io", "-u", "example-bot", "--password-stdin"]]);
    expect(r.log).toContain("stdin=fake-token-123");
    expect(r.calls.flat().join(" ")).not.toContain("fake-token-123"); // never on the command line
    expect(sub(r, "push")).toEqual([
      ["push", "ghcr.io/example-org/short-links/api:0123456789ab"],
      ["push", "ghcr.io/example-org/short-links/web:0123456789ab"],
    ]);
    expect(r.calls.map((c) => c[0])).toEqual([
      "login", "manifest", "build", "push", "manifest", "build", "push",
    ]);
    expect(sub(r, "manifest")).toEqual([
      ["manifest", "inspect", "ghcr.io/example-org/short-links/api:0123456789ab"],
      ["manifest", "inspect", "ghcr.io/example-org/short-links/web:0123456789ab"],
    ]);
  });

  it("build once: a version tag that already exists in the registry is neither rebuilt nor pushed", () => {
    const r = runScript(sandbox(), "build.sh", {
      COMMIT: SHA, IMAGE_PREFIX: "ghcr.io/example-org/x",
      FAKE_DOCKER_EXISTING: "ghcr.io/example-org/x/api:0123456789ab",
    });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("build: ghcr.io/example-org/x/api:0123456789ab exists, skipped");
    expect(sub(r, "build").map((b) => arg(b, "-t"))).toEqual(["ghcr.io/example-org/x/web:0123456789ab"]);
    expect(sub(r, "push")).toEqual([["push", "ghcr.io/example-org/x/web:0123456789ab"]]);
    expect(r.stdout).toContain("build: ok (0123456789ab)");
  });

  it("build once: nothing is built or pushed when both tags exist", () => {
    const r = runScript(sandbox(), "build.sh", {
      COMMIT: SHA, IMAGE_PREFIX: "ghcr.io/example-org/x",
      FAKE_DOCKER_EXISTING: "ghcr.io/example-org/x/api:0123456789ab ghcr.io/example-org/x/web:0123456789ab",
    });
    expect(r.status, r.stderr).toBe(0);
    expect(sub(r, "build")).toEqual([]);
    expect(sub(r, "push")).toEqual([]);
  });

  it("PUSH=0 does not query the registry: it always builds", () => {
    const r = runScript(sandbox(), "build.sh", {
      ...ghEnv, FAKE_DOCKER_EXISTING: "ghcr.io/example-org/short-links/api:0123456789ab",
    });
    expect(r.status, r.stderr).toBe(0);
    expect(sub(r, "manifest")).toEqual([]);
    expect(sub(r, "build")).toHaveLength(2);
  });

  it.each(["true", "yes", "2", "01"])("refuses PUSH=%s (exit 2, nothing run)", (push) => {
    const r = runScript(sandbox(), "build.sh", { ...ghEnv, PUSH: push });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("PUSH must be 0 or 1");
    expect(r.calls).toEqual([]);
  });

  it("REGISTRY_TOKEN/REGISTRY_USER win over the GitHub defaults; the registry comes from IMAGE_PREFIX", () => {
    const r = runScript(sandbox(), "build.sh", {
      COMMIT: SHA, IMAGE_PREFIX: "registry.example.test:5000/team/app",
      REGISTRY_USER: "ci-user", REGISTRY_TOKEN: "fake-reg-token",
      GITHUB_TOKEN: "fake-gh-token", GITHUB_ACTOR: "example-bot",
    });
    expect(r.status, r.stderr).toBe(0);
    expect(sub(r, "login")).toEqual([
      ["login", "registry.example.test:5000", "-u", "ci-user", "--password-stdin"],
    ]);
    expect(r.log).toContain("stdin=fake-reg-token");
    expect(sub(r, "push").map((p) => p[1])).toEqual([
      "registry.example.test:5000/team/app/api:0123456789ab",
      "registry.example.test:5000/team/app/web:0123456789ab",
    ]);
  });

  it("without a token it does not log in (but still pushes)", () => {
    const r = runScript(sandbox(), "build.sh", { COMMIT: SHA, IMAGE_PREFIX: "ghcr.io/example-org/x" });
    expect(r.status, r.stderr).toBe(0);
    expect(sub(r, "login")).toEqual([]);
    expect(sub(r, "push")).toHaveLength(2);
  });

  it("COMMIT wins over GITHUB_SHA", () => {
    const other = "fedcba9876543210fedcba9876543210fedcba98";
    const r = runScript(sandbox(), "build.sh", { ...ghEnv, COMMIT: other });
    expect(r.status, r.stderr).toBe(0);
    expect(sub(r, "build").map((b) => arg(b, "-t"))).toEqual([
      "ghcr.io/example-org/short-links/api:fedcba987654",
      "ghcr.io/example-org/short-links/web:fedcba987654",
    ]);
  });

  it("accepts a sha of exactly 12 characters", () => {
    const r = runScript(sandbox(), "build.sh", { ...ghEnv, GITHUB_SHA: "abcdef012345" });
    expect(r.status, r.stderr).toBe(0);
    expect(arg(sub(r, "build")[0] ?? [], "-t")).toBe("ghcr.io/example-org/short-links/api:abcdef012345");
  });

  it("falls back to git rev-parse HEAD without COMMIT/GITHUB_SHA", () => {
    const sb = sandbox();
    execFileSync("git", ["init", "-q", sb.root]);
    execFileSync("git", ["-C", sb.root, "-c", "user.name=Test", "-c", "user.email=test@example.test",
      "commit", "-q", "--allow-empty", "-m", "fixture"]);
    const head = execFileSync("git", ["-C", sb.root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const r = runScript(sb, "build.sh", { IMAGE_PREFIX: "ghcr.io/example-org/x", PUSH: "0" });
    expect(r.status, r.stderr).toBe(0);
    expect(arg(sub(r, "build")[0] ?? [], "-t")).toBe(`ghcr.io/example-org/x/api:${head.slice(0, 12)}`);
  });

  /** Makes the sandbox a git repo with one commit; `clean` ignores every file. Returns HEAD. */
  function gitRepo(sb: Sandbox, clean: boolean): string {
    const git = (...args: string[]): string => execFileSync("git", ["-C", sb.root,
      "-c", "user.name=Test", "-c", "user.email=test@example.test", ...args], { encoding: "utf8" });
    git("init", "-q");
    if (clean) {
      writeFileSync(join(sb.root, ".gitignore"), "*\n");
      git("add", "-f", ".gitignore");
    }
    git("commit", "-q", "--allow-empty", "-m", "fixture");
    return git("rev-parse", "HEAD").trim();
  }

  it("PUSH=1 with the sha from git rev-parse HEAD refuses a dirty working tree (exit 2)", () => {
    const sb = sandbox();
    gitRepo(sb, false); // the copied scripts/ and fakebin/ are untracked: dirty
    const r = runScript(sb, "build.sh", { IMAGE_PREFIX: "ghcr.io/example-org/x" });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("working tree is dirty");
    expect(r.calls).toEqual([]);
  });

  it("PUSH=1 with the sha from git rev-parse HEAD builds and pushes a clean working tree", () => {
    const sb = sandbox();
    const head = gitRepo(sb, true);
    const r = runScript(sb, "build.sh", { IMAGE_PREFIX: "ghcr.io/example-org/x" });
    expect(r.status, r.stderr).toBe(0);
    expect(sub(r, "push").map((p) => p[1])).toEqual([
      `ghcr.io/example-org/x/api:${head.slice(0, 12)}`,
      `ghcr.io/example-org/x/web:${head.slice(0, 12)}`,
    ]);
  });

  it("PUSH=0 with the sha from git rev-parse HEAD builds a dirty working tree (nothing is published)", () => {
    const sb = sandbox();
    const head = gitRepo(sb, false); // dirty
    const r = runScript(sb, "build.sh", { IMAGE_PREFIX: "ghcr.io/example-org/x", PUSH: "0" });
    expect(r.status, r.stderr).toBe(0);
    expect(sub(r, "build").map((b) => arg(b, "-t"))).toEqual([
      `ghcr.io/example-org/x/api:${head.slice(0, 12)}`,
      `ghcr.io/example-org/x/web:${head.slice(0, 12)}`,
    ]);
    expect(sub(r, "push")).toEqual([]);
  });

  it("an empty PUSH means the default (1): it pushes", () => {
    const r = runScript(sandbox(), "build.sh", { COMMIT: SHA, IMAGE_PREFIX: "ghcr.io/example-org/x", PUSH: "" });
    expect(r.status, r.stderr).toBe(0);
    expect(sub(r, "push")).toHaveLength(2);
  });

  it("fails without COMMIT/GITHUB_SHA outside a git repository (nothing built)", () => {
    const sb = sandbox();
    const r = runScript(sb, "build.sh", {
      IMAGE_PREFIX: "ghcr.io/example-org/x", PUSH: "0", GIT_CEILING_DIRECTORIES: dirname(sb.root),
    });
    expect(r.status).not.toBe(0);
    expect(r.calls).toEqual([]);
    expect(r.stdout).not.toContain("build: ok");
  });

  it.each(["COMMIT", "GITHUB_SHA"])("does not check the working tree when %s is set", (name) => {
    const sb = sandbox();
    gitRepo(sb, false); // dirty
    const r = runScript(sb, "build.sh", { [name]: SHA, IMAGE_PREFIX: "ghcr.io/example-org/x" });
    expect(r.status, r.stderr).toBe(0);
    expect(sub(r, "push")).toHaveLength(2);
  });

  it.each([
    ["shorter than 12 characters", "0123456789a", "shorter than 12"],
    ["upper-case hex", "0123456789ABCDEF0123456789ABCDEF01234567", "not a hex sha"],
    ["a non-hex character", "0123456789abcdeg0123456789abcdef01234567", "not a hex sha"],
    ["a ref name", "main", "not a hex sha"],
    ["a trailing newline", `${SHA}\n`, "not a hex sha"],
    ["shell metacharacters", "0123456789ab;rm -rf /", "not a hex sha"],
  ])("refuses a COMMIT with %s (exit 2, nothing built)", (_name, commit, message) => {
    const r = runScript(sandbox(), "build.sh", { ...ghEnv, COMMIT: commit });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain(message);
    expect(r.calls).toEqual([]);
  });

  it("refuses to run without IMAGE_PREFIX or GITHUB_REPOSITORY", () => {
    const r = runScript(sandbox(), "build.sh", { COMMIT: SHA, PUSH: "0" });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("set IMAGE_PREFIX");
    expect(r.calls).toEqual([]);
  });

  it("stops at the first failed build: nothing is pushed", () => {
    const r = runScript(sandbox(), "build.sh", { ...ghEnv, PUSH: "1", FAKE_DOCKER_FAIL: "build" });
    expect(r.status).not.toBe(0);
    expect(sub(r, "build")).toHaveLength(1);
    expect(sub(r, "push")).toEqual([]);
    expect(r.stdout).not.toContain("build: ok");
  });

  it("fails when the push fails", () => {
    const r = runScript(sandbox(), "build.sh", { ...ghEnv, PUSH: "1", FAKE_DOCKER_FAIL: "push" });
    expect(r.status).not.toBe(0);
    expect(r.stdout).not.toContain("build: ok");
  });

  it("fails before building when the registry login fails", () => {
    const r = runScript(sandbox(), "build.sh", {
      ...ghEnv, PUSH: "1", GITHUB_TOKEN: "fake-token", GITHUB_ACTOR: "example-bot", FAKE_DOCKER_FAIL: "login",
    });
    expect(r.status).not.toBe(0);
    expect(sub(r, "build")).toEqual([]);
  });
});

describe("scripts/ci/scan.sh", () => {
  it("runs pinned Trivy on the read-only repo and writes its JSON report to reports/trivy-deps.json", () => {
    const sb = sandbox();
    const r = runScript(sb, "scan.sh", {}, tmpdir());
    expect(r.status, r.stderr).toBe(0);
    const runs = sub(r, "run");
    expect(runs).toHaveLength(1);
    const argv = runs[0] ?? [];
    expect(argv).toContain(`${sb.root}:/src:ro`);
    expect(argv.find((a) => a.startsWith("aquasec/trivy:"))).toMatch(/^aquasec\/trivy:[\w.]+@sha256:[0-9a-f]{64}$/);
    expect(argv.slice(argv.findIndex((a) => a.startsWith("aquasec/trivy:")) + 1)[0]).toBe("fs");
    expect(arg(argv, "--scanners")).toBe("vuln");
    expect(arg(argv, "--format")).toBe("json");
    expect(arg(argv, "--exit-code")).toBe("0"); // report only by default
    expect(arg(argv, "--severity")).toBe("UNKNOWN,LOW,MEDIUM,HIGH,CRITICAL");
    expect(argv.at(-1)).toBe("/src");
    const report = join(sb.root, "reports", "trivy-deps.json");
    expect(JSON.parse(readFileSync(report, "utf8"))).toEqual({ SchemaVersion: 2, Results: [] });
    expect(existsSync(`${report}.tmp`)).toBe(false);
  });

  it("honours SCAN_REPORT, SCAN_SEVERITY, SCAN_EXIT_CODE, TRIVY_IMAGE and CONTAINER_CLI", () => {
    const sb = sandbox();
    writeFileSync(join(sb.bin, "podman"), FAKE_DOCKER);
    chmodSync(join(sb.bin, "podman"), 0o755);
    rmSync(join(sb.bin, "docker"));
    const r = runScript(sb, "scan.sh", {
      SCAN_REPORT: "out/nested/deps.json", SCAN_SEVERITY: "HIGH,CRITICAL", SCAN_EXIT_CODE: "1",
      TRIVY_IMAGE: "registry.example.test/trivy:test", CONTAINER_CLI: "podman",
    });
    expect(r.status, r.stderr).toBe(0);
    const argv = sub(r, "run")[0] ?? [];
    expect(argv).toContain("registry.example.test/trivy:test");
    expect(arg(argv, "--severity")).toBe("HIGH,CRITICAL");
    expect(arg(argv, "--exit-code")).toBe("1");
    expect(existsSync(join(sb.root, "out", "nested", "deps.json"))).toBe(true);
  });

  it.each(["/tmp/trivy.json", "../outside.json", "reports/../../outside.json"])(
    "refuses SCAN_REPORT=%s outside the repo (exit 2, no scan)",
    (path) => {
      const r = runScript(sandbox(), "scan.sh", { SCAN_REPORT: path });
      expect(r.status).toBe(2);
      expect(r.stderr).toContain("must be a path inside the repo");
      expect(r.calls).toEqual([]);
    },
  );

  it("SCAN_EXIT_CODE!=0 with findings: keeps the report and exits with Trivy's status", () => {
    const sb = sandbox();
    const r = runScript(sb, "scan.sh", { SCAN_EXIT_CODE: "3", FAKE_DOCKER_RUN_EXIT: "3" });
    expect(r.status).toBe(3);
    const report = join(sb.root, "reports", "trivy-deps.json");
    expect(JSON.parse(readFileSync(report, "utf8"))).toEqual({ SchemaVersion: 2, Results: [] });
    expect(existsSync(`${report}.tmp`)).toBe(false);
    expect(r.stdout).not.toContain("scan: ok");
  });

  it("fails (status 1) when Trivy exits 0 but writes no report, and leaves no file behind", () => {
    const sb = sandbox();
    const r = runScript(sb, "scan.sh", { FAKE_DOCKER_RUN_EMPTY: "1" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("Trivy wrote no report");
    expect(existsSync(join(sb.root, "reports", "trivy-deps.json"))).toBe(false);
    expect(existsSync(join(sb.root, "reports", "trivy-deps.json.tmp"))).toBe(false);
    expect(r.stdout).not.toContain("scan: ok");
  });

  it("keeps Trivy's non-zero status when it exits without writing a report", () => {
    const sb = sandbox();
    const r = runScript(sb, "scan.sh", { FAKE_DOCKER_RUN_EMPTY: "1", FAKE_DOCKER_RUN_EXIT: "5" });
    expect(r.status).toBe(5);
    expect(r.stderr).toContain("Trivy wrote no report");
    expect(r.stderr).toContain("status 5");
    expect(existsSync(join(sb.root, "reports", "trivy-deps.json.tmp"))).toBe(false);
  });

  it("fails when Trivy fails and does not leave a report behind", () => {
    const sb = sandbox();
    const r = runScript(sb, "scan.sh", { FAKE_DOCKER_FAIL: "run" });
    expect(r.status).not.toBe(0);
    expect(existsSync(join(sb.root, "reports", "trivy-deps.json"))).toBe(false);
    expect(existsSync(join(sb.root, "reports", "trivy-deps.json.tmp"))).toBe(false);
    expect(r.stdout).not.toContain("scan: ok");
  });
});

describe(".github/workflows/ci.yml (thin)", () => {
  const workflow = readFileSync(join(REPO, ".github", "workflows", "ci.yml"), "utf8");

  it("has the jobs test, build and scan", () => {
    const jobsBlock = workflow.slice(workflow.search(/^jobs:\s*$/m));
    const jobs = [...jobsBlock.matchAll(/^ {2}([\w-]+):\s*$/gm)].map((m) => m[1]);
    expect(jobs).toEqual(["test", "build", "scan"]);
  });

  it("every run step calls exactly one script in scripts/ci/ and nothing else", () => {
    const runs = [...workflow.matchAll(/^\s*(?:- )?run:\s*(.*)$/gm)].map((m) => m[1]?.trim());
    expect(runs).toEqual(["sh scripts/ci/test.sh", "sh scripts/ci/build.sh", "sh scripts/ci/scan.sh"]);
  });

  it("pins every action by full commit sha", () => {
    const uses = [...workflow.matchAll(/^\s*(?:- )?uses:\s*(\S+)/gm)].map((m) => m[1]);
    expect(uses).toHaveLength(5); // checkout x3, setup-node, upload-artifact
    for (const u of uses) expect(u).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
  });

  it("serialises the build job per commit sha (wip/<id> and main runs of one sha do not race)", () => {
    const build = workflow.slice(workflow.search(/^ {2}build:\s*$/m), workflow.search(/^ {2}scan:\s*$/m));
    expect(build).toMatch(/concurrency:\s*\n\s+group:\s*build-\$\{\{ github\.sha \}\}/);
    expect(build).toMatch(/cancel-in-progress:\s*false/);
  });

  it("build needs test, and only the build job may write packages", () => {
    const build = workflow.slice(workflow.search(/^ {2}build:\s*$/m), workflow.search(/^ {2}scan:\s*$/m));
    expect(build).toMatch(/^ {4}needs:\s*test\s*$/m);
    expect(build).toMatch(/packages:\s*write/);
    expect(workflow.match(/packages:\s*write/g)).toHaveLength(1);
    expect(workflow).toMatch(/^permissions:\s*\n {2}contents:\s*read\s*$/m);
  });

  it("uses Node from .nvmrc, the same as the check", () => {
    expect(workflow).toMatch(/node-version-file:\s*\.nvmrc/);
    expect(readFileSync(join(REPO, ".nvmrc"), "utf8").trim()).toBe("24");
  });

  it("uploads the scan report that scan.sh writes by default", () => {
    expect(workflow).toMatch(/path:\s*reports\/trivy-deps\.json/);
    expect(readFileSync(join(CI_DIR, "scan.sh"), "utf8")).toContain(
      'SCAN_REPORT="${SCAN_REPORT:-reports/trivy-deps.json}"',
    );
  });
});
