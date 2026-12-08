# Test Report

Date: 2026-12-08

Task: tbb-scaffold - TypeScript workspaces skeleton, check with lint, typecheck and tests against Postgres

Scope: base 6fa712778a0eb189309bdc065378b5d2345a7181 .. HEAD 5b8469f2a336c9cac1c7ea72f32233f65755fd6d
(task commits 2acf55d, 5b8469f, given by the parent worker and matching the task's `touches` list),
plus the uncommitted test files added by this report (listed below). Branch: main.

Requirements:
- `tasks/tbb-scaffold.md` acceptance criteria
- `SPEC.md` "Commands" (via `api/src/cli.ts` comments), `docs/testbed-spec.md` section 6 (`PORT`, default 8080)
- `docs/ARCHITECTURE.md` (test and coverage commands)
- parent worker instructions (parsePort edge cases, `serve` on PORT answering /healthz, createTestDatabase isolation/drop, keep the check fast, leave no servers/containers)

## Test files changed

- `api/test/cli.test.ts` (new)
- `api/test/db.test.ts` (new)
- `web/test/mount.test.ts` (new)

No existing test was changed, weakened or skipped. No production code or configuration was changed.

## Tests added or updated

Count: 30 (26 in `api/test/cli.test.ts`, 3 in `api/test/db.test.ts`, 1 in `web/test/mount.test.ts`)

## Requirement coverage

| Requirement | Tests | Command | Result |
|---|---|---|---|
| AC1: workspaces, Node 24, TS strict, ESLint, Vitest + coverage-v8 | whole suite runs through `eslint`, `tsc --noEmit` and `vitest run --coverage` in both workspaces | `sh .taskcheck`; `npm run coverage` | Pass |
| AC2: `serve` answers `/healthz` on Fastify (in process, on PORT) | `serve (in process) > listens on PORT, answers /healthz and closes on SIGTERM with exit code 0` | `sh .taskcheck` | Pass |
| AC2: `serve` as a real process (entrypoint path), PORT honoured, clean exit 0 on SIGTERM | `shortlinks CLI process > serve listens on PORT, answers /healthz and exits 0 on SIGTERM` | `sh .taskcheck` | Pass |
| AC2: entrypoint works through a symlink (image's `/usr/local/bin/shortlinks`) | `shortlinks CLI process > runs when started through a symlink ...` | `sh .taskcheck` | Pass |
| AC2: `migrate`/`seed` stubs exit non-zero with "not implemented" | `main command dispatch > %s is a stub ...` (migrate, seed); `shortlinks CLI process > migrate exits 1 ...` | `sh .taskcheck` | Pass |
| AC2: unknown/missing command -> usage, exit 2 (case-sensitive) | `main command dispatch > prints usage and returns 2 for %j` ([], bogus, SERVE); `shortlinks CLI process > an unknown command exits 2 with usage` | `sh .taskcheck` | Pass |
| testbed-spec s6: PORT default 8080, valid range 1..65535 | `parsePort > defaults to 8080 ...` (unset, empty); `accepts the bounds 1 and 65535`; `rejects out-of-range port` (0, 65536, 70000); `rejects non-decimal-integer value` (abc, -1, +80, 80.5, 1e3, 0x50, leading/trailing space, 80abc) | `sh .taskcheck` | Pass |
| Invalid PORT fails `serve` without listening (exit 1, reason on stderr) | `main command dispatch > serve rejects an invalid PORT without listening`; `shortlinks CLI process > serve with an invalid PORT exits 1 ...` | `sh .taskcheck` | Pass |
| AC3: disposable Postgres 17 once per run, empty DB per test | existing `smoke.test.ts > test database > is a Postgres 17 database without tables`; `createTestDatabase > gives each call its own database, isolated from the others`; `keeps the credentials and host of the admin URL` | `sh .taskcheck` | Pass |
| AC3: test DB is dropped (even with open connections), drop idempotent | `createTestDatabase > drop removes the database even while a connection is still open, and is idempotent` | `sh .taskcheck` | Pass |
| AC3: container removed after the run | checked after every run: `docker ps -q --filter label=tfp-testbed-b=test-postgres` | (manual check) | Pass (empty output) |
| AC4: `scripts/check.sh` runs lint, typecheck, tests of both workspaces; < 2 min | the check itself | `time sh .taskcheck` | Pass, real 7.5 s (was ~5.8 s before the new tests) |
| AC5: Dockerfiles build | none | - | Not run: build verification is the parent's evidence for this criterion; not exercised by the test suite |
| AC6: `docs/ARCHITECTURE.md` content | none | - | Not testable by automated tests (documentation); coverage command and report paths in it were used as documented and work |
| Web placeholder mounts the title into `#app` | `web entry point mount > writes the title into #app when the page has it` | `sh .taskcheck` | Pass |

## Focused test execution

Command:

`npx vitest run --root api`, then `npx eslint api/test web/test`, `npm run --silent typecheck -w api`, `npm run --silent typecheck -w web`, `npm run coverage -w web`

Result:

Pass (api: 3 files, 33 tests; web: 2 files, 2 tests; lint and typecheck clean)

## Full test execution

Command:

`sh .taskcheck` (runs `scripts/check.sh`: `tasks.py check`, eslint, `tsc --noEmit` in both workspaces, `vitest run` in both workspaces)

Result:

Pass - api 33 tests, web 2 tests, `check: ok`, real 7.524 s.

## .taskcheck

Result:

Pass (7.5 s, well below the 2 min budget). No Postgres test container and no CLI server were left running afterwards.

## Bugs found

None. All new tests passed on the first correct run; no production defect was found.

## Coverage

Status: verified (whole-file coverage of the task's production source files; final run after all test additions; no production change during this work).

Metric: whole-file coverage of task-changed production files.
Changed-line coverage: not measured separately. All measured production files (`api/src/app.ts`, `api/src/cli.ts`, `web/src/main.ts`) are new in this task, so whole-file coverage equals changed-line coverage for them.

Evidence:
- Task id, immutable base, measured HEAD, and task-owned commits/file-scope source: tbb-scaffold; base 6fa712778a0eb189309bdc065378b5d2345a7181; HEAD 5b8469f2a336c9cac1c7ea72f32233f65755fd6d; task commits 2acf55d and 5b8469f given by the parent and cross-checked against `git diff --stat 6fa7127..HEAD` and the task's `touches` list.
- Source/test snapshot identifier (including uncommitted inputs): HEAD 5b8469f (clean apart from the new tests); sha256 `api/test/cli.test.ts` 756cecb57c924f4ca609a7ef274f266a73d9348b5af5e60fd4af6c8cc8d09ce8, `api/test/db.test.ts` c3d747994bbf2139d8c918775aedc529f834bbb656c58529714b8400b7e0b2e2, `web/test/mount.test.ts` 427bc2156e38cb7a1589c182b82e9ddadbfdbcaa7c0c3dd3bc97185ef323b435 (identical before and after the final runs).
- Exact included files; renamed/deleted/excluded files and reasons: included `api/src/app.ts`, `api/src/cli.ts`, `web/src/main.ts` (the configured coverage `include: src/**/*.ts` of both workspaces; these are all production TypeScript files of the task). Excluded: `api/test/setup.ts`, `api/test/db.ts` (test infrastructure, not production; exercised by every API test run), `scripts/check.sh` (shell, exercised by `.taskcheck`), Dockerfiles, `package.json`/lockfile/tsconfig/eslint/vitest/vite configs, `web/index.html`, `docs/ARCHITECTURE.md`, `api/migrations/README.md` (configuration, build or documentation; not instrumentable by v8). No renamed or deleted files.
- Provider/version, command, working directory, and test selection: `@vitest/coverage-v8` 5.1.2, vitest 5.1.2, Node v24.21.0; `npm run coverage` (= `vitest run --coverage` in each workspace) from the repo root; all tests of both workspaces.
- Run start/completion time and exit status: api run started 08:56:38 (+0100), summary written 08:56:41; web run started 08:56:42, summary written 08:56:42; both passed (api 33 tests, web 2 tests), npm exit status 0.
- Generated report paths and report hashes/run identifier: `api/coverage/coverage-summary.json` sha256 cefc23434aca453384db480f28c3f0987a63749874f0dcaf33ca70c526b59446; `web/coverage/coverage-summary.json` sha256 075d1068c5dec168b8964382939228825a3de343974708edc0422503c300b542 (HTML in the same directories; Git-ignored).
- Evidence outputs are fresh and inputs stayed unchanged: summary file mtimes 2026-12-08 08:56:41/08:56:42 match the run's start times; test file hashes unchanged before/after; no production file changed.
- Final run after latest test additions and production fixes: yes (no production fixes were made).

Values below use covered/total (percentage); zero-denominator or unsupported metrics are N/A.

| Changed file | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| `api/src/app.ts` | 4/4 (100%) | N/A (0/0) | 2/2 (100%) | 3/3 (100%) |
| `api/src/cli.ts` | 28/34 (82.35%) | 16/20 (80%) | 7/9 (77.78%) | 26/31 (83.87%) |
| `web/src/main.ts` | 4/4 (100%) | 2/2 (100%) | 1/1 (100%) | 3/3 (100%) |
| **Total (summed counters, 3 files; exclusions listed above)** | 36/42 (85.71%) | 18/22 (81.82%) | 10/12 (83.33%) | 32/37 (86.49%) |

Before the new tests: `api/src/cli.ts` was not exercised for `serve` at all, and `web/src/main.ts` branches were 1/2 (line 7 uncovered).

| File and uncovered lines/branch locations | Required behavior or risk | Action/test added or reason left uncovered |
|---|---|---|
| `api/src/cli.ts:55` (`process.argv[1] === undefined` in `isEntrypoint`) | defensive guard; not reachable when started as a script | Justified gap: no meaningful way to trigger in a test |
| `api/src/cli.ts:60-64` (entrypoint block: `main(...)` then `process.exit(code)`, error -> `shortlinks: ` plus the error message, exit 1) | CLI exit codes and error output as a real process | Covered behaviourally by the subprocess tests in `api/test/cli.test.ts` (`shortlinks CLI process > ...`: serve/SIGTERM exit 0, invalid PORT exit 1 with message, migrate 1, unknown 2, symlinked entry). v8 does not instrument child processes, so these lines stay at 0 hits in the report. |
| `api/src/cli.ts` 2 uncovered functions | the entrypoint `.then` callbacks of lines 61-64 | same as above (exercised only in child processes) |

## Unable to test

- AC5 (`docker build` of `api/Dockerfile` and `web/Dockerfile`): not part of the test suite and not run by the test-writer; the parent must record the actual build as evidence. The symlinked-entrypoint test covers the CLI side of the image's `/usr/local/bin/shortlinks` symlink only.
- `TEST_DATABASE_URL` and `CONTAINER_CLI=podman` branches of `api/test/setup.ts`: these need a second Postgres server or Podman; they are test infrastructure, not task production code. No follow-up needed for this task.
- AC6 (documentation content): not automatically testable; the documented `npm run coverage` command and report paths were used and worked.

## Summary

Tests added and all validation passed. Tests and task-scoped coverage are sufficient; no production defects found.
