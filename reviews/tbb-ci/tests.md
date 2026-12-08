# Test Report

Date: 2026-12-08

Task: tbb-ci - GitHub Actions workflow (thin)

Scope: base 44a5f57d7d3fdb87de541389b8da57ba9de4b1dc .. HEAD ac83781e2d3f15fb263189716cf760e22c8c817d
(task commit ac83781 "tbb-ci: thin GitHub Actions workflow and scripts/ci (test, build, scan)",
given by the parent worker; it matches the task's `touches` list `.github/workflows`, `scripts/ci`).
Branch: main. Changed files: `.github/workflows/ci.yml`, `scripts/ci/test.sh`,
`scripts/ci/build.sh`, `scripts/ci/scan.sh`, `.gitignore` (`reports/`).
Uncommitted inputs at measurement time: the new test file below (untracked) and a mode-only change
(100755 -> 100644, no content change) on the three `scripts/ci/*.sh` files that was already in the
working tree before this run (not made by the test-writer; see Observations).

Requirements:
- `tasks/tbb-ci.md` acceptance criteria and its recorded assumptions (wip/** pushes, report-only
  Trivy pinned by digest, build needs test)
- `docs/testbed-environments.md` section 3 via the task (version = 12-character commit sha)
- `AGENTS.md` / `docs/ARCHITECTURE.md` conventions (Vitest, tests run by `scripts/check.sh`, keep it fast)
- parent worker instructions (fake `docker` on PATH, no network, no real image builds)

## Test files changed

- `api/test/ci-scripts.test.ts` (new)

It lives in the `api` workspace so it runs under `npm test --workspaces`, i.e. in `scripts/check.sh`
/ `.taskcheck` and CI, without adding a root test setup. The scripts are copied into a temporary
directory laid out like the repo (they `cd` to `../..` of themselves) and run with `sh`; a fake
`docker` (and `podman`) executable on PATH records its arguments and stdin. No image is built or
pushed and no network is used. It runs in about 0.2 s. No existing test was changed, weakened or
skipped. No production code or configuration was changed.

## Tests added or updated

Count: 32 (Vitest cases, `it.each` expanded)

## Requirement coverage

Command for every row marked Pass: `cd api && npx vitest run test/ci-scripts.test.ts` (32 passed),
and again inside `npm test` (all workspaces).

| Requirement | Tests | Command | Result |
|---|---|---|---|
| AC1: ci.yml has jobs test, build, scan | `ci.yml (thin) > has the jobs test, build and scan` | see above | Pass |
| AC1: each step calls one script in `scripts/ci/`, nothing else | `every run step calls exactly one script in scripts/ci/ and nothing else` (the only `run:` steps are `sh scripts/ci/{test,build,scan}.sh`; the other steps are the checkout/setup-node/upload-artifact wiring allowed by the task's assumption) | see above | Pass |
| AC1: `test.sh` runs `scripts/check.sh` | `test.sh runs scripts/check.sh (the same check as .taskcheck)` (stub check.sh; output and exit status propagate, from any cwd) | see above | Pass |
| AC1: scripts are valid sh | `%s is valid sh` x3 (`sh -n`) | see above | Pass |
| AC2: builds `api` and `web` once, tag = first 12 chars of the commit sha | `builds api and web once, tagged with the first 12 characters of the commit sha`, `COMMIT wins over GITHUB_SHA`, `accepts a sha of exactly 12 characters`, `falls back to git rev-parse HEAD without COMMIT/GITHUB_SHA` | see above | Pass |
| AC2: GHCR prefix from GITHUB_REPOSITORY, lower-cased | `builds api and web once ...` (`Example-Org/Short-Links` -> `ghcr.io/example-org/short-links`) | see above | Pass |
| AC2: pushes to the registry; token only via stdin | `pushes both images by default after logging in to the registry with the token on stdin`, `REGISTRY_TOKEN/REGISTRY_USER win over the GitHub defaults; the registry comes from IMAGE_PREFIX`, `without a token it does not log in (but still pushes)` | see above | Pass |
| AC2: PUSH=0 only builds | `PUSH=0 only builds: no login and no push, even with a token` | see above | Pass |
| AC2: invalid COMMIT is refused before anything runs | `refuses a COMMIT with %s` x6 (short, upper-case, non-hex, ref name, trailing newline, shell metacharacters), `refuses to run without IMAGE_PREFIX or GITHUB_REPOSITORY` | see above | Pass |
| AC2: failures stop the job | `stops at the first failed build: nothing is pushed`, `fails when the push fails`, `fails before building when the registry login fails` | see above | Pass |
| AC3: Trivy dependency scan, pinned image, JSON report at the path the workflow uploads | `runs pinned Trivy on the read-only repo and writes its JSON report to reports/trivy-deps.json`, `uploads the scan report that scan.sh writes by default` | see above | Pass |
| AC3: settings (report path, severity, exit code, image, podman) | `honours SCAN_REPORT, SCAN_SEVERITY, SCAN_EXIT_CODE, TRIVY_IMAGE and CONTAINER_CLI` | see above | Pass |
| AC3: SCAN_REPORT must stay inside the repo | `refuses SCAN_REPORT=%s outside the repo` x3 (`/tmp/...`, `../...`, `reports/../../...`) | see above | Pass |
| AC3: Trivy failure fails the job, no half report | `fails when Trivy fails and does not leave a report behind` | see above | Pass |
| AC3: report uploaded as a workflow artifact (real upload) | - | - | Not run: needs a GitHub Actions run (parent handles AC4) |
| AC4: a workflow run on GitHub went green | - | - | Not testable here: needs GitHub Actions; the parent records the run link |
| AC5: Node in CI = the check's Node | `uses Node from .nvmrc, the same as the check` | see above | Pass |
| AC5: Postgres for tests in CI = the check's | - (CI runs the same `scripts/check.sh`, whose `api/test/setup.ts` starts `postgres:17-alpine`; no separate CI Postgres exists to compare) | - | Not testable separately: holds by construction |
| Real Trivy / real docker build of the images | - | - | Not run: would need network and real image builds, excluded by the parent's instructions; the GitHub run covers it |

## Focused test execution

Command:

`cd api && npx vitest run test/ci-scripts.test.ts`

Result:

Pass (1 file, 32 tests, 1.66 s; started 09:34:48 local / 2026-12-08). The first run had 1 failure
caused by the test itself (the job-name regex also matched the `on:` keys); fixed in the test.

Also: `npx eslint api/test/ci-scripts.test.ts` -> no errors; `cd api && npx tsc --noEmit -p tsconfig.json` -> ok.

## Full test execution

Command:

`npm test` (both workspaces, with the disposable Postgres), `npx eslint .`, `npm run --silent typecheck --workspaces`

Result:

Pass: api 4 files / 65 tests, web 5 files / 80 tests; ESLint and typecheck clean.

## .taskcheck

Result:

Not run by the test-writer: executing `sh .taskcheck` (and `python3 tasks.py check`) was denied by
the sandbox's permission settings. Its lint, typecheck and test steps were run individually above and
passed. The parent must run `.taskcheck` itself.

## Bugs found

None. No test exposed behavior that contradicts the acceptance criteria.

## Observations (not defects, no fix required for the acceptance criteria)

- TW-1 (Low): the working tree has an uncommitted mode change 100755 -> 100644 on
  `scripts/ci/build.sh`, `scan.sh`, `test.sh` (content unchanged). The workflow calls them with
  `sh`, so behavior is unaffected; the parent should decide deliberately whether to commit or discard
  it rather than commit it by accident.
- TW-2 (Low): `scan.sh` with a non-default `SCAN_EXIT_CODE` (e.g. 1) and findings exits before the
  `mv`, so the report stays at `$SCAN_REPORT.tmp` and `SCAN_REPORT` is not written. With the default
  (0, report only, as the task assumes) this cannot happen. No test asserts either behavior, since no
  requirement defines it.
- TW-3 (Low): `build.sh` treats any `PUSH` value other than `1` (e.g. `true`) as "do not push",
  silently. Documented as `1`/`0`; CI uses the default.

## Coverage

Status: unavailable - the task's executable code is POSIX shell (`scripts/ci/*.sh`); the project's
only coverage tooling is `@vitest/coverage-v8` over `api/src/**`/`web/src/**` TypeScript, which
cannot instrument shell scripts. No shell coverage tool (kcov, bashcov) is configured, and adding one
is outside the test-writer's authority. `.github/workflows/ci.yml` and `.gitignore` are configuration
without measurable lines.

Metric: whole-file coverage of task-changed production files - not measured (reason above).
Changed-line coverage: not measured (same reason).

Evidence:
- Task id, immutable base, measured HEAD, and task-owned commits/file-scope source: `tbb-ci`, base
  44a5f57d7d3fdb87de541389b8da57ba9de4b1dc, HEAD ac83781e2d3f15fb263189716cf760e22c8c817d, task
  commit ac83781 (from the parent; `git diff --stat 44a5f57..HEAD` lists exactly the five files above).
- Source/test snapshot identifier (including uncommitted inputs): sha256
  `api/test/ci-scripts.test.ts` 58b43a5a5520b1aab59b8c5efd5b31144fbe7d47b4773250192111dc3e17410a,
  `scripts/ci/build.sh` 598e818f0ca31ee2206f60ba978aae157c1fe5eef2e694a222c85205f8c9ccfe,
  `scripts/ci/scan.sh` 015472386d7914660e56f373a6f752a7c934cbd3d8213382278937f5353aa9f5,
  `scripts/ci/test.sh` dfdb19b298f89ab29ac8324f83d755bdfb28471752a75b1907e4a88342a4c113,
  `.github/workflows/ci.yml` ab819bf3236b114e61f82c3e3ded2f677fa908de586a4dad02f66e216645df6f
  (scripts identical in content to HEAD; only their file mode differs in the working tree).
- Exact included files; renamed/deleted/excluded files and reasons: in scope `scripts/ci/build.sh`,
  `scripts/ci/scan.sh`, `scripts/ci/test.sh` (all unmeasurable, shell); excluded
  `.github/workflows/ci.yml`, `.gitignore` (configuration, no executable lines). No renames or deletions.
- Provider/version, command, working directory, and test selection: none run for coverage
  (`npm run coverage` would only report `src/**` TypeScript files, none of which the task changed).
- Run start/completion time and exit status: N/A (no coverage run).
- Generated report paths and report hashes/run identifier: N/A.
- Evidence outputs are fresh and inputs stayed unchanged: N/A for coverage; the test runs above were
  on the snapshot listed.
- Final run after latest test additions and production fixes: yes for tests (no production fixes
  were made); no coverage run (unavailable).

| Changed file | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| `scripts/ci/build.sh` | N/A | N/A | N/A | N/A |
| `scripts/ci/scan.sh` | N/A | N/A | N/A | N/A |
| `scripts/ci/test.sh` | N/A | N/A | N/A | N/A |

No aggregate: zero measurable files.

Behavioral coverage instead (by inspection against the tests): every branch in `build.sh` is
exercised (COMMIT source: COMMIT / GITHUB_SHA / git; hex check; length check; IMAGE_PREFIX given /
derived / missing; login with and without token, PUSH 1/0; push; failures of login, build, push).
In `scan.sh` every branch is exercised (default and overridden settings, both SCAN_REPORT rejection
patterns, Trivy failure). `test.sh` has one line, exercised.

| File and uncovered lines/branch locations | Required behavior or risk | Action/test added or reason left uncovered |
|---|---|---|
| `scripts/ci/scan.sh` (real Trivy invocation and report content) | AC3 real scan | Not run locally (network, real image); covered by the GitHub Actions run the parent records for AC4 |
| `scripts/ci/build.sh` (real `docker build`/`push` to GHCR) | AC2 real images in GHCR | Not run locally (no real builds/pushes allowed); covered by the GitHub Actions run |

## Unable to test

- AC4 (green GitHub Actions run) and the real artifact upload / GHCR push: need GitHub; the parent
  handles and records them.
- Real Trivy and real image builds: excluded by instruction (network, image builds); exercised by the
  GitHub run.
- `.taskcheck` end-to-end: execution denied by the sandbox; its components passed individually. The
  parent must run it.

## Summary

Tests added and all validation passed (32 new tests; `npm test`, ESLint and typecheck pass);
`.taskcheck` itself must be run by the parent. No production defects found; task-scoped line
coverage is unavailable for shell scripts (reason above).
