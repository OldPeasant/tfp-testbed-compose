# Test Report

Date: 2026-12-08

Task: tbb-faults - Fault injection switches

Scope: round 2 (final revision). `git diff d602cbd8867bc6b08680838c32f7e63c157b8fd8..c0bf4d729a82d2b1a41ab0fdd01c66f9625e736e` on branch main; base = `git merge-base HEAD origin/main` = d602cbd, HEAD = c0bf4d7. Task commits: c719578 (implementation and tests), 2d66164 (round-1 edge tests and reports), c0bf4d7 (fix for CR-1/TW-1). Production files in the task: `api/src/config.ts`, `api/src/faults.ts`, `api/src/app.ts`, `api/src/links.ts`, `api/src/cli.ts`. Test files in the task: `api/test/faults.test.ts`, `api/test/faults-edge.test.ts`, `api/test/config.test.ts`, `api/test/cli.test.ts`. Working tree clean at measurement (no uncommitted inputs). No production file was changed by the test-writer.

Round history: round 1 measured the implementation at the then-HEAD 51dbd40 on base 766978e (before the task branch was rebased; the production blobs of app.ts, cli.ts, config.ts and links.ts are identical to the ones at c0bf4d7, faults.ts changed only in the fix). Round 1 added 15 edge tests in `api/test/faults-edge.test.ts` and found TW-1 (latency + jitter above 2147483647 ms collapsed to a 1 ms delay). The fixer capped the computed delay at `MAX_LATENCY_MS` in `latencyFor` (c0bf4d7) and added one regression unit test. Round 2 re-ran everything on c0bf4d7: TW-1 is fixed.

Requirements:
- `tasks/tbb-faults.md`: acceptance criteria and the recorded assumptions
- `docs/testbed-spec.md` sections 5 (fault injection), 6 (signals), 7 (required tests)
- `AGENTS.md`, `docs/QUALITY.md`, `reviews/tbb-faults/fixes.md`, existing test conventions

## Test files changed

- Round 2: none. The fix (c0bf4d7) adds no new branch and is fully covered by the fixer's regression test "latencyFor caps latency + jitter at the setTimeout maximum" plus the round-1 integration test "FAULT_LATENCY_MS at the maximum plus jitter still delays the request", so no further test was needed.
- Round 1: `api/test/faults-edge.test.ts` (new, now committed in 2d66164).

## Tests added or updated

Count: 0 in round 2 (round 1: 15 in `api/test/faults-edge.test.ts`; the fixer added 1 regression test in the same file).

## Requirement coverage

| Requirement | Tests | Command | Result |
|---|---|---|---|
| AC1: FAULT_* settings parse with the section 5 effects; defaults off | `faults.test.ts` "all default to off", "parses valid values"; `faults-edge.test.ts` whitespace, upper bound, rate spellings, `latencyFor` bound | `npm test -w api` (run as `npm --prefix api test`) | Pass |
| AC1: `FAULT_ERROR_RATE` fraction answered 500 injected_fault before DB work | `faults.test.ts` error rate 1 and 0.5 tests; `faults-edge.test.ts` HEAD, malformed body, span status/slow query skipped, unknown slug | same | Pass |
| AC1: `FAULT_LATENCY_MS` / `FAULT_LATENCY_JITTER_MS` delay every faulted request | `faults.test.ts` latency/jitter tests; `faults-edge.test.ts` concurrent requests, "at the maximum delays the request" | same | Pass |
| AC1: latency at every accepted value (max latency + jitter), TW-1 regression | `faults-edge.test.ts` "FAULT_LATENCY_MS at the maximum plus jitter still delays the request", "latencyFor caps latency + jitter at the setTimeout maximum" | same | Pass (TW-1 fixed) |
| AC1: `FAULT_SLOW_QUERY_MS` pg_sleep in the resolve statement | `faults.test.ts` FAULT_SLOW_QUERY_MS describe | same | Pass |
| AC1: `FAULT_ROUTES` all/resolve | `faults.test.ts` "resolve: the API is left alone..."; `faults-edge.test.ts` slow query with routes=resolve | same | Pass |
| AC1: invalid values stop startup with exit 1 and a log line naming the setting | `cli.test.ts` "serve with %s=%s exits 1..." (real process); `faults.test.ts` invalid values table; `faults-edge.test.ts` migrate/seed reject | same | Pass |
| AC2: `shortlinks_faults_active`, `shortlinks_faults_injected_total`, span `testbed.fault`, log `fault` | `faults.test.ts` gauges and switch tests; `faults-edge.test.ts` concurrent isolation, span status | same | Pass |
| AC3: section 7 tests per switch; health/metrics never affected | `faults.test.ts` (all), `faults-edge.test.ts` HEAD on /healthz, /version | same | Pass |
| AC4: `sh .taskcheck` passes | whole check | `sh .taskcheck` (repo root) | Pass |

## Focused test execution

Command:

`npm test -w api` (executed as `npm --prefix api test`, same script `vitest run`, cwd `api/`)

Result:

Pass: Test Files 13 passed (13); Tests 518 passed (518); duration 6.54 s.

## Full test execution

Command:

`npm run coverage -w api` (executed as `npm --prefix api run coverage`, `vitest run --coverage`, whole api suite with Docker Postgres)

Result:

Pass: Test Files 13 passed (13); Tests 518 passed (518); duration 6.74 s.

## .taskcheck

Result:

Pass: `sh .taskcheck` (= `sh scripts/check.sh`) printed tasks check ok, lint, typecheck, api tests 13 files / 518 passed, web tests 5 files / 80 passed, `check: ok`. Finished in about 10 s.

## Bugs found

### Latency plus jitter above 2147483647 ms becomes a 1 ms delay (fixed)

Finding ID:

`TW-1`

Test:

`api/test/faults-edge.test.ts` > latency at the accepted upper bound > "FAULT_LATENCY_MS at the maximum plus jitter still delays the request"

Production source:

`api/src/faults.ts` `latencyFor` (with the onRequest fault hook in `api/src/app.ts` that calls `setTimeout(resolve, delay)`)

Requirement:

testbed-spec section 5: `FAULT_LATENCY_MS` "Every request waits this long before it is handled", `FAULT_LATENCY_JITTER_MS` "Plus a uniformly random 0..this"; each ms setting is accepted up to 2147483647.

Expected behavior:

With `FAULT_LATENCY_MS=2147483647` and `FAULT_LATENCY_JITTER_MS=1000`, a faulted request still waits a very long time.

Actual behavior:

Round 1 (51dbd40): the sum overflowed setTimeout and the request was answered after about 1 ms. Round 2 (c0bf4d7): `latencyFor` returns `Math.min(latency + jitter, MAX_LATENCY_MS)`; the test passes and the new unit regression test passes.

Severity:

Low

Fix required:

`No longer - fixed in c0bf4d7 (reviews/tbb-faults/fixes.md); verified by this round.`

No other defects found in round 2.

## Coverage

Status: verified (fresh run on the final revision c0bf4d7, exit 0, all 518 api tests passed).

Metric: whole-file coverage of task-changed production files.
Changed-line coverage: not measured as a separate metric (configured reporters are text, html and json-summary; no per-line JSON). The fix's changed lines in `api/src/faults.ts` are in a file at 100% lines/branches, so they are covered.

Evidence:
- Task id, immutable base, measured HEAD, and task-owned commits/file-scope source: tbb-faults; base d602cbd8867bc6b08680838c32f7e63c157b8fd8 (`git merge-base HEAD origin/main`, as the parent instructed); HEAD c0bf4d729a82d2b1a41ab0fdd01c66f9625e736e; task commits c719578, 2d66164, c0bf4d7; file scope from `git diff --stat d602cbd..HEAD`.
- Source/test snapshot identifier (including uncommitted inputs): committed tree at c0bf4d7, working tree clean before and after the runs. Blobs: faults.ts 173e2dc, config.ts fef4a38, app.ts 626bc65, links.ts cc57857, cli.ts 5e729f3, faults.test.ts 772070b, faults-edge.test.ts 2e3500d, cli.test.ts 68e35b1, config.test.ts c234647.
- Exact included files; renamed/deleted/excluded files and reasons: included `api/src/faults.ts`, `api/src/config.ts`, `api/src/app.ts`, `api/src/links.ts`, `api/src/cli.ts`. No renames or deletions. Test files and `reviews/` excluded (not production).
- Provider/version, command, working directory, and test selection: vitest v5.1.2 with `@vitest/coverage-v8` (provider v8, `api/vitest.config.ts`); `npm --prefix api run coverage` (= `npm run coverage -w api`), cwd `api/`; whole api suite (13 files).
- Run start/completion time and exit status: started 2026-12-08 10:08:39 +0100, report written 10:08:46 +0100; exit 0 (13/13 files, 518/518 tests passed).
- Generated report paths and report hashes/run identifier: `api/coverage/coverage-summary.json` (blob 67e66e67fdc094c36de7b1b0541b896e7bb2bc52), `api/coverage/*.html` (Git-ignored).
- Evidence outputs are fresh and inputs stayed unchanged: the provider cleans `api/coverage` at the start of a run; the summary mtime (10:08:46) matches this run and it now lists faults.ts with 10 statements and 9 lines (round 1: 8 and 7), reflecting the fix; `git status` clean and HEAD unchanged after the run.
- Final run after latest test additions and production fixes: yes (c0bf4d7 contains the fix and all tests; no later changes).

Values below use covered/total (percentage); zero-denominator or unsupported metrics are N/A.

| Changed file | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| `api/src/faults.ts` | 10/10 (100%) | 10/10 (100%) | 4/4 (100%) | 9/9 (100%) |
| `api/src/config.ts` | 37/37 (100%) | 47/47 (100%) | 11/11 (100%) | 32/32 (100%) |
| `api/src/app.ts` | 215/222 (96.85%) | 124/137 (90.51%) | 45/48 (93.75%) | 184/188 (97.87%) |
| `api/src/links.ts` | 63/64 (98.44%) | 35/37 (94.59%) | 13/14 (92.86%) | 57/57 (100%) |
| `api/src/cli.ts` | 67/86 (77.91%) | 36/53 (67.92%) | 13/19 (68.42%) | 65/82 (79.27%) |
| Aggregate (summed counters, all 5 files) | 392/419 (93.56%) | 252/284 (88.73%) | 86/96 (89.58%) | 347/368 (94.29%) |

No scoped file is missing, excluded or unmeasured. Whole-file numbers include code from earlier tasks in app.ts, links.ts and cli.ts. Compared with round 1, only faults.ts changed (+2 statements, +2 lines from the fix, all covered).

| File and uncovered lines/branch locations | Required behavior or risk | Action/test added or reason left uncovered |
|---|---|---|
| `api/src/app.ts:205` (`markFault`: `state === undefined` return) | defensive: every faulted request has signal state | justified gap, unreachable through the routes |
| `api/src/app.ts:211-212` (`state === undefined`, `routeOptions.url ?? ""`, `?? []`) | defensive: faulted routes always have state and a known route url | justified gap |
| `api/src/app.ts:239-240, 311, 326` and other uncovered branches (onRequestAbort, body parser default, header array) | not changed by this task | out of task scope |
| `api/src/links.ts:102, 224` (`?? 0` fallbacks) | not changed by this task; the task's `SLOW_RESOLVE_SQL` choice is covered | out of task scope |
| `api/src/cli.ts:151-163, 172, 178-185` and others | fatal error paths of earlier tasks; the task's `...faultSettings` in `startupSettings` is covered | out of task scope |
| setTimeout overflow (latency + jitter > 2147483647) | AC1 latency effect | covered; TW-1 fixed in c0bf4d7 and passing |

## Unable to test

- Startup with invalid FAULT_* inside the real Docker image / compose deployment: not run here (only the source CLI process and in-process `main`); belongs to the deploy tasks, no follow-up needed for this task.
- Whether injected faults reach the real OTLP collector and Loki: not testable here (no harness); the span attribute and log field are checked on the in-memory exporter and the JSON log sink.

## Summary

Tests and task-scoped coverage are sufficient; no production defects found in round 2. TW-1 (round 1) is fixed in c0bf4d7 and its tests pass; `npm test -w api`, `npm run coverage -w api` and `sh .taskcheck` all pass on the final revision.
