# Fix Report

Date: 2026-12-08

Task: tbb-faults (Fault injection switches)

Scope: current task; findings CR-1 (reviews/tbb-faults/review.md) and TW-1 (reviews/tbb-faults/tests.md), which describe the same defect.

## Fixed findings

### CR-1 / TW-1 — Latency plus jitter can exceed the setTimeout maximum and collapse to ~1 ms

Files changed:
- `api/src/faults.ts`
- `api/test/faults-edge.test.ts`

Problem:
`FAULT_LATENCY_MS` and `FAULT_LATENCY_JITTER_MS` are each validated up to 2147483647, but `latencyFor` returned their sum, which can exceed Node's maximum `setTimeout` delay. Node then replaces the delay with 1 ms, so the request was barely delayed while the latency fault was still counted in `shortlinks_faults_injected_total{fault="latency"}` and `testbed.fault`. The test-writer's test "FAULT_LATENCY_MS at the maximum plus jitter still delays the request" failed.

Fix:
`latencyFor` now returns `Math.min(latencyMs + jitter, MAX_LATENCY_MS)` with the exported constant `MAX_LATENCY_MS = 2_147_483_647`. The validation of each setting is unchanged. The failing test was left as it was and now passes, because its expectation (the request is still waiting after 300 ms) is compatible with capping. A deterministic unit regression was added ("latencyFor caps latency + jitter at the setTimeout maximum"). It checks that the result is capped at the maximum and that values below the cap are unchanged.

Validation:
- `cd api && npx vitest run test/faults.test.ts test/faults-edge.test.ts` — Pass (2 files, 40 tests)
- `sh .taskcheck` — Pass

## Not fixed

None.

## Validation summary

Focused tests:
- `cd api && npx vitest run test/faults.test.ts test/faults-edge.test.ts` — Pass, 40/40

Full test suite:
- `sh .taskcheck` (repo root) — Pass: api 13 files, 518 tests passed; web 5 files, 80 tests passed; ran in about 13 s

Lint/type-check/build:
- Included in `sh .taskcheck` (lint and typecheck) — Pass

`.taskcheck`:
- Pass (`check: ok`)

Remaining unresolved findings:
0

## Final status

All validated findings fixed and validation passed.
