# Test Report

Date: 2026-12-08

Task: tbb-deploy - Compose files for three environments

Scope: `git diff 3e1ae894aacd153a4ab0be16cfa2665419b22dab..59e3625ec6864e94f0f0b31b53f1cbeeaf6603ab`
(task commits 727d2a4 and 59e3625, branch main). Changed production files: `deploy/compose.yaml`,
`deploy/dev.env`, `deploy/qa.env`, `deploy/prod.env`, `scripts/deploy/up.sh`; plus
`docs/ARCHITECTURE.md` (documentation, not tested). No uncommitted production changes; the only
uncommitted input is the new test file below.

Requirements:
- `tasks/tbb-deploy.md` acceptance criteria 1-4 and its recorded assumptions
- `docs/testbed-environments.md` sections 2, 4, 5, 6
- parent instructions (test list for the compose render and for `scripts/deploy/up.sh`)
- conventions of `api/test/ci-scripts.test.ts` (sandbox copy of the script, fake `docker` on PATH)

## Test files changed

- `api/test/deploy-compose.test.ts` (new)

## Tests added or updated

Count: 51 (Vitest cases including `it.each` expansions; added run time about 1.7 s)

How they work: the compose file is rendered with
`docker compose -p tbb-config-test-<env> -f deploy/compose.yaml --env-file deploy/<env>.env config --format json`
with a minimal child env (PATH, HOME, plus APP_VERSION/APP_COMMIT/FAULT_* of the case). This is
read-only: nothing is started, pulled or stopped, and the real projects (tfp-testbed-b-*,
tbb-verify-*) are never named. `up.sh` is copied into a temp sandbox and run with a fake `docker`
that records its arguments and the APP_*/FAULT_* variables it sees.

## Requirement coverage

All rows ran with `cd api && npx vitest run test/deploy-compose.test.ts` (51 passed) and again in
`npm run --silent test --workspaces` (all passed).

| Requirement | Tests | Command | Result |
|---|---|---|---|
| AC1: services db, migrate, seed, api, web | `has exactly the services db, migrate, seed, api and web` | vitest (above) | Pass |
| AC1: db Postgres 17, healthcheck, named volume | `db is Postgres 17 with a healthcheck and a named volume` (image `postgres:17-alpine` matches `^postgres:17`) | vitest | Pass |
| AC1: order db healthy -> migrate completed -> seed `--if-empty` completed -> api; web no deps | `orders db (healthy) -> migrate (completed) -> seed --if-empty (completed) -> api` | vitest | Pass |
| AC1: api on default + external `tfp-testbed-obs`, `default: {}` declared, OTLP endpoint | `api is on its own default network and on the external network tfp-testbed-obs` | vitest | Pass |
| AC2/section 2: ports 818x/819x/548x on 127.0.0.1 only, none for migrate/seed | `<env>: publishes 818x/819x/548x on 127.0.0.1 only` (x3) | vitest | Pass |
| AC2/section 2+4: APP_ENV, BASE_URL, CORS_ORIGINS, API_BASE_URL, LOG_LEVEL, DATABASE_URL, TESTBED_PROJECT per env; no `env_file:` | `<env>: settings of sections 2 and 4 ...` (x3) | vitest | Pass |
| Section 3: images `localhost:5001/tfp-testbed-b/{api,web}:<version>` | `<env>: images are localhost:5001/...` (x3) | vitest | Pass |
| AC2: all faults off | `<env>: all FAULT_* are off by default` (x3), `<env>.env has no APP_VERSION/APP_COMMIT and all faults off` (x3) | vitest | Pass |
| AC2: version only from the deploy | `fails without APP_VERSION ...`, `<env>.env has no APP_VERSION/APP_COMMIT ...`, `APP_COMMIT defaults to 'unknown' ...` | vitest | Pass |
| AC2: env files hold the per-env addresses and ports | `<env>.env holds the env's name, addresses and ports` (x3) | vitest | Pass |
| AC3 (isolation part): separate projects get separate volume and network | `separate compose projects get separate volumes and networks (isolation)` | vitest | Pass |
| AC3: three environments actually up, curl /version, /r/seed-001, frontend | none (live check) | - | Not run: needs real compose projects; the parent's live verification covers it and the parent said not to start/stop projects |
| AC4/section 6: shell FAULT_* override the env file | `a shell FAULT_ERROR_RATE=1 overrides the env file for that deploy only`, `passes FAULT_* arguments and FAULT_* from its environment through to compose` | vitest | Pass (config/argument level) |
| AC4: QA answers 500 on `/r/seed-001` with FAULT_ERROR_RATE=1 | none (live check) | - | Not run: live redeploy, out of scope for these tests |
| up.sh: documented compose command with `-p tfp-testbed-b-<env> ... up -d --wait`, APP_VERSION/APP_COMMIT exported | `<env>: runs the documented compose command ...` (x3) | vitest | Pass |
| up.sh: runs from the repo root regardless of cwd | `runs from the repo root ...` | vitest | Pass |
| up.sh: `-p` override, `COMPOSE` override | `-p overrides the compose project`, `COMPOSE overrides the compose command` | vitest | Pass |
| up.sh: APP_COMMIT from env, git rev-parse, else `unknown` | `APP_COMMIT is 'unknown' outside a git repo ...`, `APP_COMMIT comes from git rev-parse <version> ...` | vitest | Pass |
| up.sh: bad args exit 2, nothing run (13 cases: missing args, `-p` without value, unknown/upper-case env, version 11/13 chars, upper-case hex, branch name, non-FAULT extra, FAULT without `=`, mixed) | `rejects %s with exit 2 and runs nothing` | vitest | Pass |
| up.sh: missing network `tfp-testbed-obs` exits 1, compose not run | `fails with exit 1 (compose not run) when the network tfp-testbed-obs is missing` | vitest | Pass |
| up.sh: compose failure propagates | `fails when compose fails` (exit 3 from fake compose) | vitest | Pass |
| up.sh is valid sh | `is valid sh` | vitest | Pass |

## Focused test execution

Command:

`cd api && npx vitest run test/deploy-compose.test.ts`

Result:

Pass (1 file, 51 tests, 1.69 s). `npx eslint api/test/deploy-compose.test.ts` and
`npm run --silent typecheck --workspaces`: Pass.

## Full test execution

Command:

`npm run --silent test --workspaces`

Result:

Pass (api: 9 files, 394 tests, 2.95 s; web: 5 files, 80 tests).

## .taskcheck

Result:

Fail in this working tree, for reasons outside the task's code. `sh .taskcheck` stops at
`npx eslint .` with 40 `no-undef` errors in `reports/ffprof/prefs.js` and `reports/pp/check-web.mjs`:
git-ignored, untracked scratch files (a browser profile and a check script) left from the parent's
live verification. They are not part of any commit and I did not delete them (not my files).
The remaining steps pass on the same tree: `python3 tasks.py check` -> ok;
`npx eslint . --ignore-pattern 'reports/**'` -> no errors; typecheck -> ok; tests -> pass.
The parent must remove `reports/ffprof/` and `reports/pp/` (or run in a clean tree) and rerun
`sh .taskcheck` before `done`. Side note for a chore, not a task bug: `eslint.config` does not
ignore the git-ignored `reports/` directory.

## Bugs found

None in the task's production files. All tests pass against the committed code.

Observation (not verified, not a finding): the `up.sh` argument filter `FAULT_[A-Z_]*=*` is a shell
glob, so it accepts names such as `FAULT_Xabc=1`; a name that is not a valid shell identifier would
fail inside `export` with a shell error rather than the usage message. Harmless for the harness,
which passes only the documented FAULT_* names.

## Coverage

Status: not applicable - the task's production files are a compose YAML file, env files and a
POSIX sh script. The project's coverage tooling (Vitest v8, `api/vitest.config.ts`, include
`src/**/*.ts`) only instruments TypeScript under `api/src`; no shell or YAML coverage tool is
configured, and adding one is outside my authority.

Metric: whole-file coverage of task-changed production files - not measurable with the configured tooling.
Changed-line coverage: not measured (no instrumentation for sh/YAML).

Evidence:
- Task id, immutable base, measured HEAD, and task-owned commits/file-scope source: tbb-deploy; base 3e1ae894aacd153a4ab0be16cfa2665419b22dab; HEAD 59e3625ec6864e94f0f0b31b53f1cbeeaf6603ab; commits 727d2a4, 59e3625 as given by the parent and confirmed with `git diff --stat 3e1ae894..HEAD`.
- Source/test snapshot identifier (including uncommitted inputs): sha256 `deploy/compose.yaml` 1ab70c03ce5f25cf..., `deploy/dev.env` 27cce53fa776d106..., `deploy/qa.env` cdc9a089d8ed0da9..., `deploy/prod.env` c56318aed7bba0e6..., `scripts/deploy/up.sh` a143ee1ff4d4de8b...; uncommitted test file `api/test/deploy-compose.test.ts` 276d5fdf7845cf24... (final version; the focused run, lint, typecheck and full test run above were all on it).
- Exact included files; renamed/deleted/excluded files and reasons: included (functionally tested) `deploy/compose.yaml`, `deploy/{dev,qa,prod}.env`, `scripts/deploy/up.sh`; excluded `docs/ARCHITECTURE.md` (documentation). No renames or deletions.
- Provider/version, command, working directory, and test selection: no coverage provider applies; tests ran with Vitest 5.1.2 in `api/`, Docker Compose 5.8.0 for rendering.
- Run start/completion time and exit status: focused run 2026-12-08 09:52:10, exit 0.
- Generated report paths and report hashes/run identifier: none (no coverage report generated).
- Evidence outputs are fresh and inputs stayed unchanged: production files unchanged (no production edits); test results are from the final test file.
- Final run after latest test additions and production fixes: yes (no production fixes were made).

Values below use covered/total (percentage); zero-denominator or unsupported metrics are N/A.

| Changed file | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| `deploy/compose.yaml` | N/A | N/A | N/A | N/A |
| `deploy/dev.env`, `deploy/qa.env`, `deploy/prod.env` | N/A | N/A | N/A | N/A |
| `scripts/deploy/up.sh` | N/A | N/A | N/A | N/A |

No aggregate: no file in scope is measurable. What the tests cover instead:

| File and uncovered lines/branch locations | Required behavior or risk | Action/test added or reason left uncovered |
|---|---|---|
| `deploy/compose.yaml`: all services, depends_on, commands, healthchecks (db only by content), ports, networks, volumes, image refs, `${...:?}` / `${...:-}` interpolation | AC1, AC2, sections 2-6 | covered by the render tests. Not covered: the api/web wget healthchecks and `IMAGE_REGISTRY`/`OTEL_EXPORTER_OTLP_ENDPOINT` overrides (only defaults checked); the healthchecks only work at runtime (live check) |
| `deploy/*.env`: every key | AC2 | covered (values per env, faults off, no APP_VERSION/APP_COMMIT) |
| `scripts/deploy/up.sh`: every branch (usage paths, env/version checks, FAULT filter, APP_COMMIT from env/git/unknown, network check, COMPOSE override, compose exit status) | deploy script | covered by the sandbox tests |
| Runtime behavior (three envs up, `/version`, `/r/seed-001`, frontend, 500 under FAULT_ERROR_RATE=1 on QA) | AC3, AC4 | not covered by automated tests: needs live compose projects; parent's live verification |

## Unable to test

- AC3 and AC4 at runtime (three environments up concurrently, curl checks, QA-only 500 with
  FAULT_ERROR_RATE=1): needs starting and redeploying real compose projects, which the parent
  excluded; the parent's live verification is the evidence for these. No follow-up from tests.
- The full `sh .taskcheck` could not pass in this working tree because of untracked scratch files
  in `reports/` (see .taskcheck); needs the parent to clean them and rerun.

## Summary

Tests added and all validation passed, except `sh .taskcheck`, which fails only on lint of
untracked, git-ignored scratch files in `reports/` outside the task; the parent must remove them
and rerun the check. No production defects found. v8 coverage does not apply to these sh/YAML/env
files.
