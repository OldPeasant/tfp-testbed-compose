# Test Report

Date: 2026-12-08

Task: tbb-faults - Fault injection switches

Scope: `git diff 766978eb144988d8f3dbc13cfa45573206092b50..51dbd401f3ed942c0048272efb7cf7ad5f9f73f2` (one task commit 51dbd40 on top of the task base 766978e, which the parent supplied; HEAD = 51dbd40, branch main). Production files in the task: `api/src/config.ts`, `api/src/faults.ts` (new), `api/src/app.ts`, `api/src/links.ts`, `api/src/cli.ts`. Test files in the task: `api/test/faults.test.ts` (new), `api/test/config.test.ts`, `api/test/cli.test.ts`. The only uncommitted input is the new test file `api/test/faults-edge.test.ts` (added here). No production file was changed.

Requirements:
- `tasks/tbb-faults.md`: acceptance criteria and the 5 recorded assumptions
- `docs/testbed-spec.md` sections 5 (fault injection), 6 (signals), 7 (required tests)
- `AGENTS.md`, `docs/QUALITY.md`, existing test conventions (`api/test/faults.test.ts`, `api/test/signals-edge.test.ts`, `api/test/helpers.ts`)

## Test files changed

- `api/test/faults-edge.test.ts` (new)

The existing task tests (`api/test/faults.test.ts`, `config.test.ts`, `cli.test.ts`) were reviewed against the criteria and already cover every section 7 switch test: error rate 1 gives 500 and the counter goes up, error rate 0.5, latency, jitter, latency plus error, slow query in `shortlinks_db_query_duration_seconds{query="resolve"}` and as a database span, `FAULT_ROUTES=resolve`, health/metrics/version not affected, the gauges, invalid values giving exit 1. They were not changed.

## Tests added or updated

Count: 15 (all in `api/test/faults-edge.test.ts`)

- `FAULT_* parsing edges`: surrounding whitespace is ignored and whitespace-only means the default; the ms settings accept exactly 2147483647 and reject 2147483648 (all three); the rate accepts `0.0`, `1.000`, `00.25`, `1.` and rejects `1.0000001`, `-0`, `+0.5`, `.`, `0.5.1`, `1,0`; `latencyFor` reaches but never exceeds latency + jitter; `main(["migrate"])`, `main(["seed","--reset"])`, `main(["seed","--if-empty"])` with an invalid FAULT_* reject with a ConfigError naming the setting before touching the database (the recorded assumption)
- `injected error edges`: HEAD on GET routes is faulted like GET (health/version are not); the error comes before body parsing (malformed JSON POST gives `500 {"error":"injected_fault","message":"injected fault"}`, nothing created); an injected error sets the server span status to ERROR, skips the slow query (no `slow_query` count, no DB span, no `shortlinks_redirects_total`); an unknown slug on `/r` also gets the injected error
- `FAULT_ROUTES=resolve with the slow query`: resolve is slowed and marked, `GET /api/links/{slug}` is not
- `fault marks are per request`: 5 concurrent delayed requests overlap (not serialized) and each log line/span carries only `latency`, with distinct trace ids
- `latency at the accepted upper bound`: `FAULT_LATENCY_MS=2147483647` delays the request (passes); the same plus `FAULT_LATENCY_JITTER_MS=1000` still delays the request (**fails, TW-1**)

## Requirement coverage

| Requirement | Tests | Command | Result |
|---|---|---|---|
| AC1: FAULT_* settings parse with the section 5 effects; defaults off | `faults.test.ts` "all default to off", "parses valid values"; `faults-edge.test.ts` whitespace, upper bound, rate spellings, `latencyFor` bound | `npx -w api vitest run test/faults-edge.test.ts test/faults.test.ts` | Pass |
| AC1: `FAULT_ERROR_RATE` fraction answered 500 injected_fault before DB work | `faults.test.ts` "1: every API and resolve request is 500...", "0.5: roughly half..."; `faults-edge.test.ts` HEAD, malformed body, span status/slow query skipped, unknown slug | same | Pass |
| AC1: `FAULT_LATENCY_MS` / `FAULT_LATENCY_JITTER_MS` delay every faulted request | `faults.test.ts` latency/jitter tests; `faults-edge.test.ts` concurrent requests, "at the maximum delays the request" | same | Pass |
| AC1: latency at every accepted value (max latency + jitter) | `faults-edge.test.ts` "FAULT_LATENCY_MS at the maximum plus jitter still delays the request" | same | **Fail (TW-1)** |
| AC1: `FAULT_SLOW_QUERY_MS` pg_sleep in the resolve statement | `faults.test.ts` FAULT_SLOW_QUERY_MS describe (3 tests) | same | Pass |
| AC1: `FAULT_ROUTES` all/resolve | `faults.test.ts` "resolve: the API is left alone..."; `faults-edge.test.ts` slow query with routes=resolve | same | Pass |
| AC1: invalid values stop startup with exit 1 and a log line naming the setting | `cli.test.ts` "serve with %s=%s exits 1..." (5 cases, real process); `faults.test.ts` invalid values table; `faults-edge.test.ts` migrate/seed reject | `npm run coverage -w api` (full api suite) | Pass |
| AC2: `shortlinks_faults_active`, `shortlinks_faults_injected_total`, span `testbed.fault`, log `fault` | `faults.test.ts` gauges describe and all switch tests; `faults-edge.test.ts` concurrent isolation, span status | `npx -w api vitest run test/faults-edge.test.ts test/faults.test.ts` | Pass |
| AC3: section 7 tests per switch; health/metrics never affected | `faults.test.ts` (all), `faults-edge.test.ts` HEAD on /healthz, /version | same | Pass |
| AC4: `sh .taskcheck` passes | whole check | `sh .taskcheck` | **Fail**: lint and typecheck pass; api tests 516 passed, 1 failed (TW-1); web tests 80 passed |

## Focused test execution

Command:

`npx -w api vitest run test/faults-edge.test.ts test/faults.test.ts`

Result:

Fail: 1 failed (TW-1), the other tests of both files passed (`faults-edge.test.ts` 14/15 passed). `npx eslint api/test/faults-edge.test.ts` and `npm run typecheck -w api`: Pass.

## Full test execution

Command:

`npm run coverage -w api` (= `vitest run --coverage`, the whole api suite, Docker Postgres)

Result:

Fail: Test Files 1 failed | 12 passed (13); Tests 1 failed | 516 passed (517); duration 6.4 s. The only failure is TW-1.

## .taskcheck

Result:

Fail: `sh .taskcheck` ran `tasks.py check`, lint (pass), typecheck (pass), tests: api 516 passed / 1 failed (TW-1), web 5 files / 80 tests passed. The check completed in well under 2 min.

## Bugs found

### Latency plus jitter above 2147483647 ms becomes a 1 ms delay

Finding ID:

`TW-1`

Test:

`api/test/faults-edge.test.ts` > latency at the accepted upper bound > "FAULT_LATENCY_MS at the maximum plus jitter still delays the request"

Production source:

`api/src/app.ts:213-216` (the fault onRequest hook: `setTimeout(resolve, delay)`), with `api/src/faults.ts` `latencyFor` (returns `latencyMs + random() * latencyJitterMs`) and `api/src/config.ts` `parseMs` (accepts each setting up to 2147483647 separately)

Requirement:

testbed-spec section 5: `FAULT_LATENCY_MS` "Every request waits this long before it is handled", `FAULT_LATENCY_JITTER_MS` "Plus a uniformly random 0..this". The task assumption accepts each ms setting up to 2147483647.

Expected behavior:

With accepted settings `FAULT_LATENCY_MS=2147483647` and `FAULT_LATENCY_JITTER_MS=1000`, a faulted request waits (at least) a very long time, as it does with jitter 0.

Actual behavior:

The sum exceeds the 32-bit setTimeout limit; Node prints `TimeoutOverflowWarning: 2147484185.9 does not fit into a 32-bit signed integer. Timeout duration was set to 1.` and the request is answered after about 1 ms, while still counted and marked as `latency`. The same happens for any latency + jitter sum above 2147483647 (e.g. both settings near 1.1e9). A valid configuration silently turns the fault off.

Severity:

Low (only extreme values, about 24 days of delay; but the settings are accepted and the fault is then silently not injected)

Fix required:

`Yes - production code must be fixed by the parent worker / fixer.` Possible fixes: clamp the computed delay to 2147483647, or reject a latency + jitter sum above it at startup. Note for the fixer: with a fixed implementation this test leaves a pending ~24-day timer; the sibling test with jitter 0 already does that today and the file still finishes and cleans up normally.

## Coverage

Status: partial-failed. The run is fresh but the test command exited 1 because of TW-1, so the numbers are diagnostic, not verified. The failing test only exercises lines that other passing tests also cover (fault hook, `latencyFor`), so the scoped numbers would be the same in a passing run, but that is not measured.

Metric: whole-file coverage of task-changed production files.
Changed-line coverage: not measured (the configured reporters are text, html and json-summary; no per-line JSON was produced and the HTML was only inspected for uncovered markers).

Evidence:
- Task id, immutable base, measured HEAD, and task-owned commits/file-scope source: tbb-faults; base 766978eb144988d8f3dbc13cfa45573206092b50 and task commit 51dbd401f3ed942c0048272efb7cf7ad5f9f73f2 supplied by the parent; HEAD = 51dbd40; file scope from `git diff --stat 766978e..51dbd40`.
- Source/test snapshot identifier (including uncommitted inputs): production blobs (`git hash-object`) equal the 51dbd40 blobs: faults.ts 9ab6da1, config.ts fef4a38, app.ts 626bc65, links.ts cc57857, cli.ts 5e729f3; uncommitted `api/test/faults-edge.test.ts` blob da1e03a0f217952e186d59ce4640a3b01fbf636f; checked before and after the run, unchanged.
- Exact included files; renamed/deleted/excluded files and reasons: included `api/src/faults.ts`, `api/src/config.ts`, `api/src/app.ts`, `api/src/links.ts`, `api/src/cli.ts`. No renames or deletions. Test files excluded (not production).
- Provider/version, command, working directory, and test selection: vitest v5.1.2 with `@vitest/coverage-v8` (provider v8, project config `api/vitest.config.ts`); `npx -w api vitest run --coverage --coverage.reportOnFailure` from the repo root (cwd of the run: `api/`); whole api suite (13 files). `--coverage.reportOnFailure` only makes the provider write its report despite the failing test; the plain `npm run coverage -w api` run just before failed the same way and wrote no report.
- Run start/completion time and exit status: 2026-12-08T09:05:25Z to 09:05:32Z; exit status nonzero (1 failed test).
- Generated report paths and report hashes/run identifier: `api/coverage/coverage-summary.json` (blob 89a421589da9de3c74009260f02324f53c07ab84), `api/coverage/*.html` (Git-ignored).
- Evidence outputs are fresh and inputs stayed unchanged: the provider cleans `api/coverage` at the start of a run; the summary was read right after this run; snapshot hashes unchanged.
- Final run after latest test additions and production fixes: yes for the tests added here; no production fix exists yet (TW-1 open), so a new run is needed after the fix.

Values below use covered/total (percentage); zero-denominator or unsupported metrics are N/A.

| Changed file | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| `api/src/faults.ts` | 8/8 (100%) | 10/10 (100%) | 4/4 (100%) | 7/7 (100%) |
| `api/src/config.ts` | 37/37 (100%) | 47/47 (100%) | 11/11 (100%) | 32/32 (100%) |
| `api/src/app.ts` | 215/222 (96.85%) | 124/137 (90.51%) | 45/48 (93.75%) | 184/188 (97.87%) |
| `api/src/links.ts` | 63/64 (98.44%) | 35/37 (94.59%) | 13/14 (92.86%) | 57/57 (100%) |
| `api/src/cli.ts` | 67/86 (77.91%) | 36/53 (67.92%) | 13/19 (68.42%) | 65/82 (79.27%) |
| Aggregate (summed counters, all 5 files) | 390/417 (93.53%) | 252/284 (88.73%) | 86/96 (89.58%) | 345/366 (94.26%) |

No scoped file is missing or unmeasured. Whole-file numbers include code from earlier tasks in app.ts, links.ts and cli.ts.

| File and uncovered lines/branch locations | Required behavior or risk | Action/test added or reason left uncovered |
|---|---|---|
| `api/src/app.ts:205` (`markFault`: `state === undefined` return) | defensive: every faulted request has signal state | justified gap, unreachable through the routes |
| `api/src/app.ts:211-212` (`state === undefined`, `routeOptions.url ?? ""`, `?? []`) | defensive: faulted routes always have state and a known route url | justified gap |
| `api/src/app.ts:239-240, 311, 326` and other uncovered branches (onRequestAbort, body parser default, header array) | not changed by this task | out of task scope |
| `api/src/links.ts:102, 224` (`?? 0` fallbacks) | not changed by this task; the task's change (`SLOW_RESOLVE_SQL` choice) is fully covered | out of task scope |
| `api/src/cli.ts:151-163, 172, 178-185` and others | fatal error paths of earlier tasks; the task's change (`...faultSettings` in `startupSettings`) is covered by `faults.test.ts` and the real-process "started" line | out of task scope |
| setTimeout overflow (latency + jitter > 2147483647) | AC1 latency effect | test added, fails: TW-1 |

## Unable to test

- Startup with invalid FAULT_* inside the real Docker image / compose deployment: not run here (only the source CLI process and in-process `main`); belongs to the deploy tasks, no follow-up needed for this task.
- Whether injected faults reach the real OTLP collector and Loki: not testable here (no harness); the span attribute and log field are checked on the in-memory exporter and the JSON log sink.

## Summary

Tests added; production defects were discovered and must be passed to the `fixer` before task completion (TW-1, Low: latency + jitter above the setTimeout limit silently becomes 1 ms; the failing test keeps `.taskcheck` red until fixed).
