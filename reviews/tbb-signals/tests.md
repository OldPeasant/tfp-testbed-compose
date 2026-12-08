# Test Report

Date: 2026-12-08

Task: tbb-signals - Traces, metrics and JSON logs as specified

Scope: base 7302a5dc2a44f79cc3333b62c73caf0b5969bc87 (merge-base with origin/main, given by the parent) to HEAD f89cb0988f36949f20a2ab8df80aba40f50195a3, task commits 75b7ff4, cd792a6, f89cb09 (`git diff 7302a5dc..HEAD -- api`). The parent listed the commits as ad3da45, aa8d2f9, 68b5c9a. Those hashes are not in `git log 7302a5dc..HEAD`, which shows exactly the three tbb-signals commits above (probably rewritten by a rebase). The diff covers the production files the parent named. Working tree at measurement: the committed HEAD plus this report's uncommitted test changes (`api/test/cli.test.ts` modified, `api/test/signals-edge.test.ts` new).

Requirements:
- `tasks/tbb-signals.md` acceptance criteria and recorded assumptions
- `docs/testbed-spec.md` section 6 (Signals) and section 7 (required tests)
- `AGENTS.md`, `docs/QUALITY.md`, existing test conventions (`api/test/signals.test.ts`, `cli.test.ts`, `helpers.ts`)

## Test files changed

- `api/test/signals-edge.test.ts` (new)
- `api/test/cli.test.ts` (3 tests added, nothing removed or weakened)

## Tests added or updated

Count: 33 (30 in `signals-edge.test.ts`, 3 in `cli.test.ts`, one of which is an `it.each` with 2 cases)

Added coverage of edge cases that the existing `signals.test.ts` did not cover:
- HEAD, OPTIONS (preflight 204) and 405 requests: counted with lowercase metric method and route template, logged, span named by method and route template (e.g. `HEAD /r/{slug}`).
- HEAD/OPTIONS/POST on `/metrics`, `/healthz`, `/readyz`: neither counted nor logged.
- Unknown sub-paths of known prefixes are `unmatched` (never the raw path). The query string is left out of the log `path` and the span `url.path`.
- 4xx logs at level `info` and is not an error span. 5xx from a failing database: `link.resolve`, the server span and the DB client span get error status, the request line is `level: error`, and the password from DATABASE_URL is not logged.
- Trace isolation under 3 concurrent requests: each request line carries its own trace id, and every child span's parent is in the same trace. Malformed and all-zero `traceparent` start a new root trace.
- Not-found resolve: `link.found=false`, BEGIN/UPDATE/ROLLBACK spans, no INSERT. `db.query.text` holds the statement without its parameter values.
- `withSpan`/`withDbSpan` rethrow and set error status. A statement without a keyword is named `QUERY`. `traceFields` returns nothing for an invalid context. `tracer()` is a no-op without a provider.
- Logs: no `trace_id`/`span_id` outside a request, the active span's ids inside one. Levels are words. `LOG_LEVEL` debug/info/warn/error filtering is case-insensitive. `LOG_LEVEL=warn` hides request lines. The exact key set of a plain line has no pino `pid`/`hostname`/`time`. `errorFields` handles non-Error values. `duration_ms` is numeric.
- `migrate`/`seed --if-empty`/`seed --reset` write JSON lines (`msg` migrate/seed, `applied`, `mode`, `loaded`) with the base fields and without the DATABASE_URL.
- Metrics wiring: a registry per app; the histogram records seconds. The process-wide DB query observer follows the newest app and goes back to the previous one on close, and `setQueryObserver(..., only)` does not overwrite a newer observer.
- CLI process: an invalid `LOG_LEVEL` exits 1 with a JSON `startup failed` line (`error.type: ConfigError`, message names LOG_LEVEL). `migrate` with an unreachable or malformed DATABASE_URL does not print the password on stdout or stderr.
- Framework-error request (malformed percent escape in the path) over real HTTP: TW-1, fails.

## Requirement coverage

| Requirement | Tests | Command | Result |
|---|---|---|---|
| AC1: OTel traces, resource attributes, span names/attributes, in-memory exporter test of resolve (server span, `link.resolve`, db spans) | `signals.test.ts` "traces" (existing); `signals-edge.test.ts` "trace context", "telemetry helpers", HEAD/405 span names | `sh .taskcheck` (api `vitest run`) | Pass |
| AC1: no export without `OTEL_EXPORTER_OTLP_ENDPOINT`; OTLP/HTTP export to `/v1/traces` | `signals.test.ts` "no exporter without ...", "posts spans to ..." (existing) | `sh .taskcheck` | Pass |
| AC1: 5xx sets span status error | `signals.test.ts` "5xx sets ..."; `signals-edge.test.ts` "a failing database: ...", "a failing statement ..." | `sh .taskcheck` | Pass |
| AC2: `/metrics` has every metric with names, types, labels, buckets, route templates, excluded paths | `signals.test.ts` "GET /metrics" (existing); `signals-edge.test.ts` HEAD/405/OPTIONS/excluded-path/unmatched tests, "metrics wiring" | `sh .taskcheck` | Pass |
| AC2/AC3: "every request" is counted and logged (except `/metrics`, `/healthz`, `/readyz`) | `signals-edge.test.ts` "an unparseable URL (framework error, also over HTTP) still produces a request log line and metric" | `npx vitest run --root api test/signals-edge.test.ts` and `sh .taskcheck` | Fail (TW-1) |
| AC3: JSON logs with exactly the section 6 fields, `trace_id`/`span_id` in requests, request log line | `signals.test.ts` "JSON logs" (existing); `signals-edge.test.ts` "log lines" | `sh .taskcheck` | Pass |
| AC3: request line level `error` for 5xx, `info` otherwise | `signals.test.ts` 5xx test; `signals-edge.test.ts` 4xx and failing-database tests | `sh .taskcheck` | Pass |
| AC3: startup, migrate, seed lines; unhandled error with `error.type/message/stack` | `cli.test.ts` "serve writes only JSON log lines ..." (existing), "serve with an invalid LOG_LEVEL ..." (new); `signals-edge.test.ts` "migrate and seed write JSON lines ..." | `sh .taskcheck` | Pass |
| AC3: no secrets in logs | `signals.test.ts`, `cli.test.ts` (existing); new: failing-database test, migrate/seed test, `cli.test.ts` "migrate with an unreachable/malformed port DATABASE_URL ..." | `sh .taskcheck` | Pass |
| Assumption: invalid LOG_LEVEL refuses startup (exit 1, names LOG_LEVEL) | `config.test.ts` (existing); `cli.test.ts` "serve with an invalid LOG_LEVEL ..." | `sh .taskcheck` | Pass |
| AC4: `GET /version` returns APP_VERSION, APP_COMMIT, APP_ENV, TESTBED_PROJECT | `api.test.ts` "/version reports the settings", "/version defaults" (existing, tbb-api) | `sh .taskcheck` | Pass |
| AC5: `sh .taskcheck` passes | whole check | `sh .taskcheck` | Fail (only TW-1; lint and typecheck pass) |
| Section 6 startup line includes the effective fault settings | none: `FAULT_*` is not implemented yet (no fault config in `api/src`); this belongs to the fault-injection task | n/a | Not testable in this task |

## Focused test execution

Command:

`npx vitest run --root api test/signals-edge.test.ts test/cli.test.ts`

Result:

Fail: 62 passed, 1 failed (TW-1). Earlier runs also failed on two mistakes in my own tests: the test DB password `test` is a substring of my version string, and stderr was replaced by direct assignment instead of `vi.spyOn`. I fixed both.

## Full test execution

Command:

`sh .taskcheck` (runs `scripts/check.sh`: `tasks.py check`, eslint, typecheck of both workspaces, `npm run test --workspaces`), 2026-12-08T08:46:21Z to 08:46:34Z

Result:

Fail. Board check, lint and typecheck: pass. API: 342 passed, 1 failed (TW-1), 343 total. Web: 80 passed.

## .taskcheck

Result:

Fail: the only failure is the TW-1 test. Everything else passes.

## Bugs found

### Requests answered by Fastify's frameworkErrors handler produce no span, request log line or metric

Finding ID:

`TW-1`

Test:

`api/test/signals-edge.test.ts` > "requests other than plain GET/POST" > "an unparseable URL (framework error, also over HTTP) still produces a request log line and metric"

Production source:

`api/src/app.ts:120-131` (`frameworkErrors`) together with the signal hooks at `api/src/app.ts:136-187`

Requirement:

testbed-spec section 6: `http_server_requests_total` counts "every request except `/metrics`, `/healthz`, `/readyz`", the duration histogram covers "same requests", and there is "one line per HTTP request". Acceptance criteria 2 and 3.

Expected behavior:

`GET /r/%zz` over real HTTP (the malformed percent escape passes Node's HTTP parser) is answered with 400 `bad_request`. It should also produce one request log line (`status: 400`, path `/r/%zz`, a route label such as `unmatched`) and increment `http_server_requests_total` (and get a server span).

Actual behavior:

The response is 400, but Fastify answers through `frameworkErrors` before routing, so the `onRequest`/`onResponse` hooks never run. No log line, no metric sample and no server span is produced. The same path is likely taken by other pre-routing framework errors (e.g. FST_ERR_BAD_URL variants).

Severity:

Low. Only malformed URLs are affected, but malformed or scanner traffic then never shows up in the dashboards or logs, so client errors are undercounted.

Fix required:

`Yes — production code must be fixed by the parent worker / fixer.`

## Coverage

Status: verified (passing run; one test deselected by name, see test selection)

Metric: whole-file coverage of task-changed production files.
Changed-line coverage: not measured (the configured v8/istanbul reporters do not produce changed-line coverage, and there is no diff-coverage tool in the project).

Evidence:
- Task id, immutable base, measured HEAD, and task-owned commits/file-scope source: tbb-signals; base 7302a5dc2a44f79cc3333b62c73caf0b5969bc87 (from the parent); HEAD f89cb0988f36949f20a2ab8df80aba40f50195a3; task commits 75b7ff4, cd792a6, f89cb09 (`git log 7302a5dc..HEAD`); the file scope is the parent's list, confirmed by `git diff --stat 7302a5dc..HEAD`.
- Source/test snapshot identifier (including uncommitted inputs): `sha256sum api/src/*.ts api/test/*.ts | sha256sum` = 08a1b533c92ebc98886c2702cda316d3767eae924f4f088d1acf544bb86659ef, before and after the coverage run. `api/test/signals-edge.test.ts` sha256 50ebfb1aabdccd3b40a31857fd2c334a4b265a59a2b8a774f2406a174205a063. `api/test/cli.test.ts` sha256 5f49ecb179c7e0b24a7da5822d705f958544b60dba3537e78e018e391101f929.
- Exact included files; renamed/deleted/excluded files and reasons: `api/src/telemetry.ts`, `api/src/metrics.ts`, `api/src/log.ts` (new); `api/src/app.ts`, `api/src/db.ts`, `api/src/links.ts`, `api/src/config.ts`, `api/src/cli.ts` (modified). Excluded: `api/package.json` and `package-lock.json` (dependency configuration, no executable behavior). There are no renames or deletions, and all 8 files are in the report.
- Provider/version, command, working directory, and test selection: vitest 5.1.2 with `@vitest/coverage-v8` (provider `v8`, from `api/vitest.config.ts`), node v24.21.0. Command: `npm run coverage -w api -- -t '^(?!.*unparseable URL).*$'`, run from the repo root (vitest root `api`). Selection: all 9 API test files with the single TW-1 test deselected (342 passed, 1 skipped). The v8 provider writes no report for a failed run, so the known-failing TW-1 test was left out of this measurement only. It stays in the suite and fails there.
- Run start/completion time and exit status: start 2026-12-08 09:46:46 +0100, report written 09:46:50 +0100, all tests passed (exit 0).
- Generated report paths and report hashes/run identifier: `api/coverage/coverage-summary.json` sha256 e2840c7c2d8b0e9f9e0190445ce4ccf89143ad8ebdb04e238bb79b1c9bcda28c, plus the HTML report in `api/coverage/` (Git-ignored).
- Evidence outputs are fresh and inputs stayed unchanged: every file in `api/coverage/` has a timestamp from 09:46:50 of this run (the provider cleans the directory), and the snapshot hash matched before and after.
- Final run after latest test additions and production fixes: yes for the test additions. No production fixes have been made yet. After TW-1 is fixed, coverage must be measured again.

Values below use covered/total (percentage).

| Changed file | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| `api/src/telemetry.ts` | 45/45 (100%) | 20/21 (95.24%) | 11/11 (100%) | 42/42 (100%) |
| `api/src/metrics.ts` | 33/33 (100%) | 2/2 (100%) | 3/3 (100%) | 28/28 (100%) |
| `api/src/log.ts` | 7/7 (100%) | 4/4 (100%) | 5/5 (100%) | 6/6 (100%) |
| `api/src/app.ts` | 179/185 (96.76%) | 102/111 (91.89%) | 38/41 (92.68%) | 154/158 (97.47%) |
| `api/src/db.ts` | 17/18 (94.44%) | 5/5 (100%) | 7/8 (87.50%) | 14/14 (100%) |
| `api/src/links.ts` | 61/62 (98.39%) | 30/32 (93.75%) | 13/14 (92.86%) | 55/55 (100%) |
| `api/src/config.ts` | 15/15 (100%) | 23/23 (100%) | 6/6 (100%) | 13/13 (100%) |
| `api/src/cli.ts` | 67/82 (81.71%) | 36/42 (85.71%) | 13/17 (76.47%) | 65/79 (82.28%) |
| **Aggregate (8 files, summed counters)** | 424/447 (94.85%) | 222/240 (92.50%) | 96/105 (91.43%) | 377/395 (95.44%) |

The aggregate covers all 8 scoped files. No file is unmeasured or excluded.

| File and uncovered lines/branch locations | Required behavior or risk | Action/test added or reason left uncovered |
|---|---|---|
| `api/src/cli.ts:146-149, 159, 164-169` (fatalLogger, isEntrypoint catch, entrypoint error path) | the `startup failed` JSON line and exit 1 | Covered by the CLI process tests (`migrate without DATABASE_URL ...`, the new `serve with an invalid LOG_LEVEL ...` and `migrate with an ... DATABASE_URL ...`). These run in child processes, which the v8 provider does not instrument. This is a measurement gap, not a test gap. |
| `api/src/cli.ts:53` (`shutdown failed` log) | logging an error when close/shutdown fails | Left uncovered. Simulating a failing close on a real server would need mocking app internals. Low risk. |
| `api/src/cli.ts:113-117` (SeedRefused catch) | refusal path of seedReset | Code from before this task (tbb-seed); the CLI refuses earlier. Not in this task's changed behavior. |
| `api/src/app.ts:189-190` (`onRequestAbort` ends the span) | the server span of a request the client aborted | Left uncovered. A deterministic test needs a handler that is still running when the client disconnects. Low risk (span cleanup only). |
| `api/src/app.ts:261, 276` (unreachable handlers of the 405/OPTIONS routes) | defensive throw | Not reachable: those routes answer in onRequest (code from before this task). |
| `api/src/db.ts` function: the pool `error` listener | an idle client error must not crash | Code from before this task; no signals behavior. |
| `api/src/telemetry.ts:135` branch (a non-Error value thrown) | `recordError` wraps it in an Error | Low risk; `errorFields` covers the same case for logs. |
| `api/src/links.ts:102, 215` branches | code from before this task (slug/stats paths) | Outside this task's changes. |

## Unable to test

- Startup line "including faults": `FAULT_*` settings do not exist yet in `api/src`, so this part of section 6 cannot be tested in this task. It belongs to the fault-injection task (follow-up there).
- Export to the real harness collector (`otel-collector:4318`) and Loki ingestion: not run, because the harness stack is not available here. A local HTTP receiver checks the OTLP/HTTP POST to `/v1/traces` instead (existing test).
- `onRequestAbort` span ending: not tested (see the coverage table).

## Summary

Tests added; production defects were discovered and must be passed to the `fixer` before task completion. TW-1 (Low): requests answered by Fastify's `frameworkErrors` (e.g. a malformed percent escape in the path) produce no request log line, no metric and no span. Its test fails, and so `sh .taskcheck` fails. Apart from that, lint, typecheck and all other 342 API tests plus 80 web tests pass. Task-scoped coverage over the 8 changed files is 94.85% statements, 92.50% branches and 95.44% lines, with the remaining gaps justified above.
