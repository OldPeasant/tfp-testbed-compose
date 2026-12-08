# Code Review

Date: 2026-12-08

Task: tbb-faults - Fault injection switches

Scope: committed changes of the task, `git diff d602cbd..c0bf4d7` excluding `tasks/` and `reviews/` (api/src/app.ts, api/src/cli.ts, api/src/config.ts, api/src/faults.ts, api/src/links.ts, api/test/cli.test.ts, api/test/config.test.ts, api/test/faults.test.ts, api/test/faults-edge.test.ts). Round 2: focus on the fix commit c0bf4d7 (CR-1 / TW-1) and the edge-case tests in api/test/faults-edge.test.ts. Round 1 reviewed the same production code as commit 51dbd40; it now appears, rebased, as c719578. Apart from the CR-1 fix, the production code in the diff is the same as in round 1.

Requirements:
- tasks/tbb-faults.md acceptance criteria and recorded assumptions
- docs/testbed-spec.md sections 5 (fault injection), 6 (signals), 7 (tests)
- docs/QUALITY.md (report contract)
- AGENTS.md project notes; existing code conventions in api/src
- reviews/tbb-faults/fixes.md (claimed fix for CR-1)

Git range:
- Branch: main
- HEAD: c0bf4d729a82d2b1a41ab0fdd01c66f9625e736e
- Base/start: d602cbd8867bc6b08680838c32f7e63c157b8fd8 (merge-base with origin/main)
- Commits reviewed: 3 (c719578 implementation, 2d66164 edge-case tests and reports, c0bf4d7 fix)
- Uncommitted changes: none at review time

Summary: 0 P0, 0 P1, 0 P2, 0 P3 open (CR-1 from round 1 resolved)

## What was checked

- CR-1 fix (c0bf4d7): `latencyFor` (api/src/faults.ts:32-35) now returns `Math.min(latencyMs + random() * jitter, MAX_LATENCY_MS)` with `MAX_LATENCY_MS = 2_147_483_647`. With this cap, the value passed to `setTimeout` at app.ts:217 can never exceed Node's limit, so a valid configuration can no longer collapse to 1 ms. Below the cap, behavior is unchanged (fixed part plus uniform 0..jitter). Validation of each setting is unchanged (config.ts:58-75). `delay > 0` still controls whether the latency fault is counted and marked, so the counter and `testbed.fault` match the actual wait.
- The regression test "latencyFor caps latency + jitter at the setTimeout maximum" (faults-edge.test.ts:52-56) checks the cap and that a value below the cap is unchanged. The HTTP-level test "FAULT_LATENCY_MS at the maximum plus jitter still delays the request" (faults-edge.test.ts:212-215) checks the request-level behavior.
- Edge-case tests in faults-edge.test.ts: whitespace and empty values fall back to the defaults; the ms bounds are inclusive at the upper limit and reject one more; decimal spellings of the rate are accepted and signed or malformed ones rejected; migrate and seed reject an invalid FAULT_* before touching the database (per the recorded assumption); HEAD requests on GET routes are faulted while /healthz and /version are not; the injected error comes before body parsing; the server span status is error and there is no DB span, no slow query and no redirect counting on an injected error; an unknown slug on /r gets the injected 500; `FAULT_ROUTES=resolve` with a slow query; per-request isolation of fault marks under concurrency. The assertions check observable behavior (HTTP, metrics, spans, log lines, DB state).
- The round 1 checks of the rest of the diff still hold, since that production code is unchanged: setting parsing and exit code 1, the error and latency hook, the slow query inside the resolve statement, the route allow-list, the signals (`shortlinks_faults_active`, `shortlinks_faults_injected_total`, `testbed.fault`, log `fault`), the startup log, and parameterized SQL.
- Tests run: `cd api && npx vitest run test/faults.test.ts test/faults-edge.test.ts` -> 2 files, 40 tests passed (3.4 s).

## P0 Critical

None.

## P1 High

None.

## P2 Medium

None.

## P3 Low

- [x] **CR-1 | Latency plus jitter can exceed the setTimeout maximum and collapse to ~1 ms** (round 1), resolved in c0bf4d7
    - File: `api/src/faults.ts:26-35`
    - Category: Correctness
    - Status: Resolved. The computed delay is now capped at 2147483647 ms. A deterministic unit regression test (faults-edge.test.ts:52-56) and an HTTP-level test (faults-edge.test.ts:212-215) cover it, and both pass.

No new findings.

## Review conclusion

No material issues found.
