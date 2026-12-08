# Test Report

Date: 2026-12-08

Task: tbb-signals - Traces, metrics and JSON logs as specified

Scope (final, round 2): merge-base d04a1c6818b636ab37afaae19d455eeab65dd206 (given by the parent) to HEAD b355e27645d221f10943ae1018b77d26f8d018dc (`git diff d04a1c68..HEAD -- api`). Task commits: f24d71f, f290710, 234a7f1, 17ed765, b355e27 (`git log d04a1c68..HEAD`; all are tbb-signals commits). Round 1 measured an earlier revision (base 7302a5dc, HEAD f89cb09), which was rebased since then. The production files are the same 8 files. The working tree at measurement was HEAD plus this round's uncommitted test changes (`api/test/signals-edge.test.ts`, `api/test/cli.test.ts`). `reviews/tbb-signals/review.md` was also modified in the working tree, by another helper; it is not part of this report.

Requirements:
- `tasks/tbb-signals.md` acceptance criteria and recorded assumptions
- `docs/testbed-spec.md` section 6 (Signals) and section 7 (required tests)
- `reviews/tbb-signals/fixes.md` (fix claims for CR-1/TW-1, CR-2, CR-3 that this round verifies)
- `AGENTS.md`, `docs/QUALITY.md`, existing test conventions (`api/test/signals.test.ts`, `cli.test.ts`, `helpers.ts`)

## Test files changed

- `api/test/signals-edge.test.ts` (round 1: new; round 2: new describe block "framework-error requests (round 2)" with 6 tests)
- `api/test/cli.test.ts` (round 1: 3 tests; round 2: 4 tests, one `it.each` with 2 cases)

No existing test was removed, weakened or skipped.

## Tests added or updated

Count: 33 in round 1 + 10 in round 2 = 43

Round 1 (summary): edge cases that `signals.test.ts` did not cover. HEAD/OPTIONS/405 metrics, logs and spans; excluded paths; `unmatched` routes; query strings left out of the log path and `url.path`; 4xx/5xx levels and span status; trace isolation and malformed `traceparent`; DB span contents; telemetry helpers; log fields and levels; migrate/seed log lines; per-app metrics and query observer wiring; CLI `startup failed` line for an invalid LOG_LEVEL; no DATABASE_URL secrets on failure; the TW-1 framework-error test.

Round 2 (`signals-edge.test.ts` > "framework-error requests (round 2)"):
- `over HTTP: exactly one span, request line, counter and histogram sample, with a real duration`: real listener, `GET /r/%zz?x=1`. The test waits 50 ms extra for a duplicate recording. It checks exactly one request line (level info, route `unmatched`, path without the query string, `duration_ms > 0`, because on this path `reply.elapsedTime` would be 0), exactly one counter series `get/unmatched/400 = 1`, one histogram `_count` = 1, and one server span named `GET` whose trace/span ids match the log line.
- `several framework errors in a row: each recorded exactly once`: 3 different bad URLs give 3 lines, +3 on the counter and 3 spans in 3 distinct traces.
- `the server span of a framework error continues an incoming W3C trace`: `traceparent` is honoured on this path too (trace id and parent span id).
- `HEAD with a bad URL is counted under the lowercase method`: metric method `head`, span `HEAD`.
- `an over-long path parameter (FST_ERR_MAX_PARAM_LENGTH fallback) is a 404 recorded once as unmatched`: the second `frameworkErrors` branch (inject only). 404 `not_found`, one line at level info, +1 counter, one span without `http.route`, not an error span.
- `a normal request after a framework error still gets its own, matched signals`: the framework-error path does not affect the next request's hooks.

Round 2 (`cli.test.ts`):
- `the startup-failure line with empty identity settings uses env/version/project fallbacks` (it.each case 1): CR-2. An invalid LOG_LEVEL with empty APP_ENV/APP_VERSION/TESTBED_PROJECT gives one JSON line with `env: unknown`, `version: unknown`, `project: b` (the loadConfig defaults).
- `... with LOG_LEVEL=error ...` (it.each case 2): CR-2. An invalid PORT (`0x50`) with a valid `LOG_LEVEL=error` still writes the line, with the identity fields from the environment.
- `serve logs an unhandled rejection of a non-Error value as a JSON error line and exits 1`: CR-3. `Promise.reject("tw-plain-reason")` exits 1 with a last line `msg: "unhandled error"`, `error.type: "string"` and `error.message: "tw-plain-reason"`.
- `importing the CLI module installs no uncaughtException/unhandledRejection handler`: CR-3 design guard. A fresh import of `src/cli.ts` adds no listener to the host process, and no listener named `onUnhandled` is present.

## Requirement coverage

| Requirement | Tests | Command | Result |
|---|---|---|---|
| AC1: OTel traces, resource attributes, span names/attributes, in-memory exporter test of resolve (server span, `link.resolve`, db spans) | `signals.test.ts` "traces"; `signals-edge.test.ts` "trace context", "telemetry helpers", HEAD/405 span names | `npm run --silent test --workspaces`; `npm run coverage -w api` | Pass |
| AC1: no export without `OTEL_EXPORTER_OTLP_ENDPOINT`; OTLP/HTTP export to `/v1/traces` | `signals.test.ts` "no exporter without ...", "posts spans to ..." | same | Pass |
| AC1: 5xx sets span status error | `signals.test.ts` 5xx test; `signals-edge.test.ts` failing-database tests | same | Pass |
| AC2: `/metrics` with every metric, names, types, labels, buckets, route templates, excluded paths | `signals.test.ts` "GET /metrics"; `signals-edge.test.ts` HEAD/405/OPTIONS/excluded-path/unmatched, "metrics wiring" | same | Pass |
| AC2/AC3: every request is counted and logged, including framework errors (TW-1/CR-1), exactly once | round 1 "an unparseable URL (framework error, also over HTTP) ..."; fixer "a framework error (bad URL) gets one unmatched ..."; round 2 "framework-error requests (round 2)" (6 tests) | `cd api && npx vitest run test/signals-edge.test.ts -t "framework" --repeats 10`; full suite | Pass |
| AC3: JSON logs with exactly the section 6 fields, `trace_id`/`span_id` in requests | `signals.test.ts` "JSON logs"; `signals-edge.test.ts` "log lines"; round 2 trace/span id match on framework errors | full suite | Pass |
| AC3: startup failure / unhandled error lines with `error.type/message/stack` (CR-2, CR-3) | `cli.test.ts` "serve with an invalid LOG_LEVEL ...", "a startup failure with several invalid settings ...", "serve logs an uncaught exception / unhandled rejection ..." (fixer), round 2 fallback and non-Error tests, import guard | `cd api && npx vitest run test/cli.test.ts` -> 40 passed; full suite | Pass |
| AC3: no secrets in logs | `signals.test.ts`, `cli.test.ts` DATABASE_URL tests, failing-database and migrate/seed tests | full suite | Pass |
| AC4: `GET /version` returns APP_VERSION, APP_COMMIT, APP_ENV, TESTBED_PROJECT | `api.test.ts` "/version ..." | full suite | Pass |
| AC5: `sh .taskcheck` passes | eslint, typecheck, both workspace test suites run individually | `npx eslint .`; `npm run --silent typecheck --workspaces`; `npm run --silent test --workspaces` | Pass for these steps. `sh .taskcheck` as a whole: Not run (permission denied in this sub-agent, see ".taskcheck") |
| Section 6 startup line includes the effective fault settings | none: `FAULT_*` is not implemented yet (fault-injection task) | n/a | Not testable in this task |

## Focused test execution

Command:

`cd api && npx vitest run test/signals-edge.test.ts -t "framework" --repeats 10`

Result:

Pass (8 tests, each repeated 10 times; 29 skipped by the filter). The first run failed on a mistake in my own test (I expected a numeric `status` label; prom-client labels are strings). I fixed the test.

Command:

`cd api && npx vitest run test/cli.test.ts`

Result:

Pass (40 tests)

## Full test execution

Command:

`npm run --silent test --workspaces` (repo root), 2026-12-08 09:53:48 +0100

Result:

Pass: api 10 files / 409 tests, web 5 files / 80 tests. In addition, `npx eslint .` passed and `npm run --silent typecheck --workspaces` passed.

## .taskcheck

Result:

Not run as a whole. `sh .taskcheck` (`scripts/check.sh`) was refused by this sub-agent's permission settings, probably because it starts with `python3 tasks.py check`. I ran its other steps one by one (eslint, typecheck of both workspaces, tests of both workspaces), and all passed. `npm ci` was skipped because node_modules was installed. The parent must run `sh .taskcheck` itself before `done`.

## Bugs found

### TW-1: Requests answered by Fastify's frameworkErrors handler produce no span, request log line or metric (round 1)

Finding ID:

`TW-1`

Status:

Fixed in b355e27 (same issue as CR-1). Verified in round 2: the round-1 test passes unchanged, and the 6 round-2 tests confirm exactly-once recording with a real duration, trace context, both `frameworkErrors` branches and the following request. No new defect was found.

Test:

`api/test/signals-edge.test.ts` > "requests other than plain GET/POST" > "an unparseable URL (framework error, also over HTTP) still produces a request log line and metric"

Production source:

`api/src/app.ts:120-137` (`frameworkErrors`), `api/src/app.ts:143-183` (`startSignals`/`finishSignals`)

Requirement:

testbed-spec section 6: `http_server_requests_total` counts "every request except `/metrics`, `/healthz`, `/readyz`", the duration histogram covers "same requests", and there is "one line per HTTP request". Acceptance criteria 2 and 3.

Expected behavior:

`GET /r/%zz` gets a 400 `bad_request` response, exactly one request log line, one counter/histogram sample and one server span.

Actual behavior (round 1, before the fix):

No log line, no metric and no span. After the fix (round 2): it behaves as expected.

Severity:

Low

Fix required:

`No longer: fixed in b355e27 and verified by tests.`

### Round 2

No new production defects found (no TW-2).

## Coverage

Status: verified (passing run of the full API suite on HEAD b355e27 plus this round's tests; no test deselected)

Metric: whole-file coverage of task-changed production files.
Changed-line coverage: not measured (the configured v8 provider writes text/HTML/json-summary reports only, and the project has no diff-coverage tool).

Evidence:
- Task id, immutable base, measured HEAD, and task-owned commits/file-scope source: tbb-signals. Base d04a1c6818b636ab37afaae19d455eeab65dd206 (from the parent). HEAD b355e27645d221f10943ae1018b77d26f8d018dc. Task commits f24d71f, f290710, 234a7f1, 17ed765, b355e27 (`git log d04a1c68..HEAD`). File scope from `git diff --stat d04a1c68..HEAD -- api`.
- Source/test snapshot identifier (including uncommitted inputs): `sha256sum api/src/*.ts api/test/*.ts | sha256sum` = 28f9e502ce2f7f49704ce19f8e5829a46114ea9800a4b2ce9e541f88039ac3df, the same before and after the coverage run. `api/test/signals-edge.test.ts` sha256 65464566191617a797667266f7563e3c79e1d6be6f57d19ffe2cd0e5d9ffed39. `api/test/cli.test.ts` sha256 64ee3589c742aaf672e406f3653c510953d1a4238be4a06291c15573a99138a2.
- Exact included files: `api/src/telemetry.ts`, `api/src/metrics.ts`, `api/src/log.ts` (new); `api/src/app.ts`, `api/src/db.ts`, `api/src/links.ts`, `api/src/config.ts`, `api/src/cli.ts` (modified). Excluded: `api/package.json` (dependency configuration, no executable behavior). There are no renames or deletions, and all 8 files are in the report.
- Provider/version, command, working directory, and test selection: vitest 5.1.2 with `@vitest/coverage-v8` (provider `v8`, `api/vitest.config.ts`), node v24.21.0. Command `npm run coverage -w api` (= `vitest run --coverage`), run from the repo root (vitest root `api`). Selection: all 10 API test files, 409 tests, none skipped.
- Run start/completion time and exit status: started 2026-12-08 09:54:06 +0100 (vitest start 09:54:08), report written 09:54:14 +0100. 409 passed, exit 0.
- Generated report paths and report hashes/run identifier: `api/coverage/coverage-summary.json` sha256 c843560a29de94d42ed971a62e56fcffff40b0e2f8a69a15791faa4f2baf11cf, plus the HTML report in `api/coverage/` (Git-ignored).
- Evidence outputs are fresh and inputs stayed unchanged: every file in `api/coverage/` has a timestamp of 09:54:14 from this run (the provider cleans the directory), and the snapshot hash matched before and after.
- Final run after latest test additions and production fixes: yes. It ran after the b355e27 fixes and after all round-2 tests. The round-1 coverage numbers (HEAD f89cb09) are superseded.

Values below use covered/total (percentage).

| Changed file | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| `api/src/telemetry.ts` | 45/45 (100%) | 20/21 (95.23%) | 11/11 (100%) | 42/42 (100%) |
| `api/src/metrics.ts` | 33/33 (100%) | 2/2 (100%) | 3/3 (100%) | 28/28 (100%) |
| `api/src/log.ts` | 7/7 (100%) | 4/4 (100%) | 5/5 (100%) | 6/6 (100%) |
| `api/src/app.ts` | 187/193 (96.89%) | 103/113 (91.15%) | 42/45 (93.33%) | 160/164 (97.56%) |
| `api/src/db.ts` | 17/18 (94.44%) | 5/5 (100%) | 7/8 (87.50%) | 14/14 (100%) |
| `api/src/links.ts` | 61/62 (98.38%) | 30/32 (93.75%) | 13/14 (92.85%) | 55/55 (100%) |
| `api/src/config.ts` | 15/15 (100%) | 23/23 (100%) | 6/6 (100%) | 13/13 (100%) |
| `api/src/cli.ts` | 67/86 (77.90%) | 36/53 (67.92%) | 13/19 (68.42%) | 65/82 (79.26%) |
| **Aggregate (8 files, summed counters)** | 432/459 (94.12%) | 223/253 (88.14%) | 100/111 (90.09%) | 383/404 (94.80%) |

The aggregate covers all 8 scoped files. No file is unmeasured or excluded.

| File and uncovered lines/branch locations | Required behavior or risk | Action/test added or reason left uncovered |
|---|---|---|
| `api/src/cli.ts:146-161` (`fatalLogger`, `onUnhandled`), `170`, `176-183` (entrypoint handler registration and `startup failed` path) | CR-2/CR-3: the JSON `startup failed` and `unhandled error` lines, exit 1 | Exercised by child-process tests (fixer's 3 tests plus the 3 new round-2 process tests: fallbacks, LOG_LEVEL=error, non-Error rejection). The v8 provider does not instrument child processes, so this is a measurement gap, not a test gap. Because of these new branches the cli.ts percentage fell compared with round 1. |
| `api/src/cli.ts:53` (`shutdown failed` log) | logging when close fails | Left uncovered (it would need mocking app internals). Low risk. Unchanged since round 1. |
| `api/src/app.ts:203-204` (`onRequestAbort` ends the span) | the span of a request the client aborted | Left uncovered. A deterministic abort mid-handler is not feasible without real delays. Low risk (span cleanup only). |
| `api/src/app.ts:126` close-without-finish case (aborted framework-error request ends the span only) | span cleanup for an aborted bad-URL request | The listener runs (after `finish`, as a no-op) in the tests. A client abort before `finish` on a response that is sent synchronously cannot be triggered deterministically. Low risk. |
| `api/src/app.ts:135` branch (`frameworkErrors` with a non-4xx status falls back to 400) | defensive fallback | Not reachable with the current Fastify framework errors (FST_ERR_BAD_URL is 400; MAX_PARAM_LENGTH has its own branch). |
| `api/src/app.ts:166` (`finishSignals` without state returns) | defensive: a request is recorded at most once | No path calls `finishSignals` twice in the tests. Exactly-once is asserted at behavior level by the round-2 tests. |
| `api/src/app.ts:275, 290` (unreachable 405/OPTIONS route handlers) | defensive throw | Not reachable: those routes answer in onRequest (code from before this task). |
| `api/src/db.ts` pool `error` listener; `api/src/links.ts:102, 215` branches; `api/src/telemetry.ts:135` non-Error branch | code from before this task, or low risk | Unchanged since round 1; the justification there still applies. |

## Unable to test

- Startup line "including faults": `FAULT_*` settings do not exist yet in `api/src`. Follow-up belongs to the fault-injection task.
- Export to the real harness collector and Loki ingestion: not run (the harness stack is not available here). A local OTLP/HTTP receiver test covers the export instead.
- Aborted requests (`onRequestAbort`, and the framework-error `close` without `finish`): not tested deterministically. Low risk.
- `sh .taskcheck` as one command: refused by this sub-agent's permissions. Its steps other than `tasks.py check` passed individually. The parent must run it.

## Summary

Tests added and all validation passed. The fixes for TW-1/CR-1, CR-2 and CR-3 (b355e27) are verified by the fixer's tests and 10 new round-2 tests. Framework-error requests get exactly one span, request line, counter and histogram sample, with a real duration and the incoming trace context. The fatal logger falls back to the defaults and writes its line at any LOG_LEVEL. Unhandled non-Error rejections are logged as JSON, and importing `cli.ts` installs no process handlers. No new production defects were found. Lint, typecheck, api 409 / web 80 tests and coverage passed. `sh .taskcheck` as a single command was not run here (permission), so the parent must run it. Task-scoped coverage over the 8 changed files: 94.12% statements, 88.14% branches, 90.09% functions, 94.80% lines (summed counters). The cli.ts gaps are child-process code paths that the tests do exercise but the provider cannot measure.
