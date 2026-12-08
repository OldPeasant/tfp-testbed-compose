# Test Report

Date: 2026-12-08

Task: tbb-deploy - Compose files for three environments

Scope: final revision, re-run after the fixer. Task diff
`git diff 3e1ae894aacd153a4ab0be16cfa2665419b22dab..469294d` (task commits 727d2a4, 59e3625,
4e0414c, 469294d as given by the parent), with focus on the fixer's change
`git diff 4e0414c..469294d` (`scripts/deploy/up.sh`, `api/test/deploy-compose.test.ts`,
`docs/ARCHITECTURE.md`). Changed production files of the task: `deploy/compose.yaml`,
`deploy/dev.env`, `deploy/qa.env`, `deploy/prod.env`, `scripts/deploy/up.sh`; plus
`docs/ARCHITECTURE.md` (documentation, not tested). While this run was in progress the parent
rebased the task commits onto newer main (HEAD became 400ee29 and kept moving); `git diff 469294d`
on `scripts deploy docs api web` shows only my uncommitted test additions, so the tested code is
content-identical to 469294d. The only uncommitted input from me is `api/test/deploy-compose.test.ts`.

Requirements:
- `tasks/tbb-deploy.md` acceptance criteria 1-4 and its recorded assumptions
- `docs/testbed-environments.md` sections 2, 4, 5, 6; `docs/testbed-spec.md` section 5 (FAULT_ROUTES values)
- `reviews/tbb-deploy/review.md` (CR-1, CR-3) and `reviews/tbb-deploy/fixes.md` (fixes CR-1, CR-3, TW-1, RN-1)
- parent instructions for this re-run
- conventions of `api/test/ci-scripts.test.ts` (sandbox copy of the script, fake `docker` on PATH)

## Test files changed

- `api/test/deploy-compose.test.ts` (created in the first run; extended by the fixer; two tests added in this run)

## Tests added or updated

Count: 2 added in this run (file total 64 Vitest cases including `it.each` expansions; 51 after the
first run, 62 after the fixer).

Added in this run:
- `a stray APP_VERSION in its shell is replaced by the version argument` - completes CR-1: an
  exported `APP_VERSION` in the deploying shell must not reach compose; the argument wins.
- `names the rejected argument and the five accepted FAULT_* names` - TW-1: the error for an
  undocumented FAULT_ name quotes the offending argument and lists the five accepted names.

Fixer's tests reviewed against the changed behaviour (all kept unchanged):
- CR-1 unset of APP_ENV, BASE_URL, CORS_ORIGINS, LOG_LEVEL, API_PORT, WEB_PORT, DB_PORT,
  API_BASE_URL: `does not pass stray environment settings ...` sets all eight and asserts compose
  sees only APP_VERSION/APP_COMMIT (the fake docker records every one of these names).
  Deliberate overrides: `passes the deliberate overrides IMAGE_REGISTRY and OTEL_EXPORTER_OTLP_ENDPOINT through`.
- CR-3 CONTAINER_CLI: `CONTAINER_CLI selects the CLI for the network check` (podman used, docker not
  used for the check, compose still default) and `names CONTAINER_CLI in the hint when the network is missing`
  (exit 1, compose not run). Default docker path: `<env>: runs the documented compose command ...` (`calls[0]` is `network inspect`).
- TW-1 strict FAULT names: 6 rejection cases (undocumented, mixed case, lower case, prefix, extension,
  non-identifier) plus `accepts each of the five documented FAULT_* settings`.
- RN-1 usage on bad version: the rejection table now asserts the exact usage line for all 19 cases,
  including the four bad-version cases; `FAULT_ROUTES` values changed to the valid `resolve`.

## Requirement coverage

All rows ran with `cd api && npx vitest run test/deploy-compose.test.ts` (64 passed) and again in
`sh .taskcheck` (all passed).

| Requirement | Tests | Command | Result |
|---|---|---|---|
| AC1: services db, migrate, seed, api, web | `has exactly the services db, migrate, seed, api and web` | vitest (above) | Pass |
| AC1: db Postgres 17, healthcheck, named volume | `db is Postgres 17 with a healthcheck and a named volume` | vitest | Pass |
| AC1: order db healthy -> migrate completed -> seed `--if-empty` completed -> api | `orders db (healthy) -> migrate (completed) -> seed --if-empty (completed) -> api` | vitest | Pass |
| AC1: api on default + external `tfp-testbed-obs` | `api is on its own default network and on the external network tfp-testbed-obs` | vitest | Pass |
| AC2/section 2: ports 818x/819x/548x on 127.0.0.1 only | `<env>: publishes 818x/819x/548x on 127.0.0.1 only` (x3) | vitest | Pass |
| AC2/sections 2+4: per-env settings | `<env>: settings of sections 2 and 4 ...` (x3), `<env>.env holds the env's name, addresses and ports` (x3) | vitest | Pass |
| Section 3: images `localhost:5001/tfp-testbed-b/{api,web}:<version>` | `<env>: images are localhost:5001/...` (x3) | vitest | Pass |
| AC2: all faults off; version only from the deploy | `<env>: all FAULT_* are off by default` (x3), `<env>.env has no APP_VERSION/APP_COMMIT and all faults off` (x3), `fails without APP_VERSION ...`, `APP_COMMIT defaults to 'unknown' ...` | vitest | Pass |
| AC3 (isolation part): separate volume and network per project | `separate compose projects get separate volumes and networks (isolation)` | vitest | Pass |
| AC3: three environments actually up, curl checks | none (live check) | - | Not run: needs real compose projects; parent said not to start/stop projects; parent's live verification covers it |
| AC4/section 6: shell FAULT_* override the env file | `a shell FAULT_ERROR_RATE=1 overrides the env file ...`, `passes FAULT_* arguments and FAULT_* from its environment through to compose`, `accepts each of the five documented FAULT_* settings` | vitest | Pass (config/argument level) |
| AC4: QA answers 500 on `/r/seed-001` with FAULT_ERROR_RATE=1 | none (live check) | - | Not run: live redeploy, out of scope for these tests |
| up.sh: documented compose command, APP_VERSION/APP_COMMIT exported, repo root, `-p`, `COMPOSE`, APP_COMMIT from env/git/unknown | `<env>: runs the documented compose command ...` (x3), `runs from the repo root ...`, `-p overrides ...`, `COMPOSE overrides ...`, two APP_COMMIT tests | vitest | Pass |
| CR-1: per-env settings from the shell never reach compose; APP_VERSION from the argument; IMAGE_REGISTRY/OTEL endpoint pass through | `does not pass stray environment settings ...`, `a stray APP_VERSION in its shell is replaced by the version argument`, `passes the deliberate overrides ...` | vitest | Pass |
| CR-3: CONTAINER_CLI for the network check and hint | `CONTAINER_CLI selects the CLI for the network check`, `names CONTAINER_CLI in the hint when the network is missing` | vitest | Pass |
| TW-1/RN-1: bad arguments (incl. undocumented FAULT_ names, bad version) exit 2 with the usage line, nothing run; error names the argument and accepted names | `rejects %s with exit 2, prints the usage and runs nothing` (19 cases), `names the rejected argument and the five accepted FAULT_* names` | vitest | Pass |
| up.sh: missing network exits 1; compose failure propagates; valid sh | `fails with exit 1 (compose not run) ...`, `fails when compose fails`, `is valid sh` | vitest | Pass |

## Focused test execution

Command:

`cd api && npx vitest run test/deploy-compose.test.ts`

Result:

Pass (1 file, 64 tests, 1.74 s, started 09:56:24).

## Full test execution

Command:

`sh .taskcheck` (board check, ESLint, typecheck, `test` in all workspaces)

Result:

Pass (api: 9 files, 407 tests; web: 5 files, 80 tests).

## .taskcheck

Result:

Pass (`check: ok`, started 09:56:33). The `reports/` lint problem noted in the first run no longer
occurs in this tree.

## Bugs found

None. All tests pass against the final code. The previous observation on the FAULT_ filter was
fixed by the fixer as TW-1.

## Coverage

Status: not applicable - the task's production files are a compose YAML file, env files and a
POSIX sh script. The project's coverage tooling (Vitest v8, `api/vitest.config.ts`, include
`src/**/*.ts`) only instruments TypeScript under `api/src`; no shell or YAML coverage tool is
configured, and adding one is outside my authority.

Metric: whole-file coverage of task-changed production files - not measurable with the configured tooling.
Changed-line coverage: not measured (no instrumentation for sh/YAML).

Evidence:
- Task id, immutable base, measured HEAD, and task-owned commits/file-scope source: tbb-deploy; base 3e1ae894aacd153a4ab0be16cfa2665419b22dab; reviewed revision 469294d (as given by the parent; during the run the parent rebased it to 400ee293152263c96026e840a77e40d5b2052c93 with identical code, `git diff 469294d` on `scripts deploy docs api web` = only my test additions); task commits 727d2a4, 59e3625, 4e0414c, 469294d.
- Source/test snapshot identifier (including uncommitted inputs): sha256 `deploy/compose.yaml` 1ab70c03ce5f25cf..., `deploy/dev.env` 27cce53fa776d106..., `deploy/qa.env` cdc9a089d8ed0da9..., `deploy/prod.env` c56318aed7bba0e6..., `scripts/deploy/up.sh` 4e5a0571e9607846... (= `git show 469294d:scripts/deploy/up.sh`); uncommitted test file `api/test/deploy-compose.test.ts` 9b1ec54825eaecc2... (final version, used for both runs).
- Exact included files; renamed/deleted/excluded files and reasons: functionally tested `deploy/compose.yaml`, `deploy/{dev,qa,prod}.env`, `scripts/deploy/up.sh`; excluded `docs/ARCHITECTURE.md` (documentation). No renames or deletions.
- Provider/version, command, working directory, and test selection: no coverage provider applies; tests ran with Vitest 5.1.2 in `api/`.
- Run start/completion time and exit status: focused run 2026-12-08 09:56:24, exit 0; `.taskcheck` 09:56:33, exit 0.
- Generated report paths and report hashes/run identifier: none (no coverage report generated).
- Evidence outputs are fresh and inputs stayed unchanged: production files unchanged by me; hashes taken after the runs match the reviewed revision.
- Final run after latest test additions and production fixes: yes (after the fixer's changes and my two additions).

Values below use covered/total (percentage); zero-denominator or unsupported metrics are N/A.

| Changed file | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| `deploy/compose.yaml` | N/A | N/A | N/A | N/A |
| `deploy/dev.env`, `deploy/qa.env`, `deploy/prod.env` | N/A | N/A | N/A | N/A |
| `scripts/deploy/up.sh` | N/A | N/A | N/A | N/A |

No aggregate: no file in scope is measurable. What the tests cover instead:

| File and uncovered lines/branch locations | Required behavior or risk | Action/test added or reason left uncovered |
|---|---|---|
| `deploy/compose.yaml`: services, depends_on, commands, db healthcheck, ports, networks, volumes, image refs, interpolation | AC1, AC2, sections 2-6 | covered by the render tests. Not covered: api/web wget healthchecks (runtime only) and the rendered effect of `IMAGE_REGISTRY`/`OTEL_EXPORTER_OTLP_ENDPOINT` overrides (only defaults rendered; pass-through checked at up.sh level) |
| `deploy/*.env`: every key | AC2 | covered |
| `scripts/deploy/up.sh`: every branch (usage paths incl. bad version, env check, five FAULT names, APP_COMMIT env/git/unknown, unset of per-env settings, CONTAINER_CLI network check and hint, COMPOSE override, compose exit status) | deploy script, CR-1, CR-3, TW-1, RN-1 | covered by the sandbox tests. Not tested: that real `docker compose` gives shell variables precedence over `--env-file` (the premise of CR-1); it would need running compose `up`, which up.sh hard-codes |
| Runtime behavior (three envs up, `/version`, `/r/seed-001`, frontend, 500 under FAULT_ERROR_RATE=1 on QA) | AC3, AC4 | not covered by automated tests: needs live compose projects; parent's live verification |

## Unable to test

- AC3 and AC4 at runtime (three environments up concurrently, curl checks, QA-only 500 with
  FAULT_ERROR_RATE=1): needs starting and redeploying real compose projects, which the parent
  excluded; the parent's live verification is the evidence for these.
- Fixer's regression note still holds: the new tests were not executed against the pre-fix `up.sh`
  (swapping production files is not permitted); by inspection they fail on it.

## Summary

Tests added and all validation passed. The fixer's changes (CR-1, CR-3, TW-1, RN-1) are covered;
two small tests were added. No production defects found. v8 coverage does not apply to these
sh/YAML/env files.
