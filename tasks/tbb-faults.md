---
title: Fault injection switches
status: done
owner: dell26/agent-2
deps: [tbb-signals]
touches: [api/src,api/test]
prio: 1
lease_until: 
---
## Goal

Faults can be switched on per environment, so later TFP phases (watch periods, rollback, ops loop)
have something to find.

## Acceptance criteria
- [x] `FAULT_ERROR_RATE`, `FAULT_LATENCY_MS`, `FAULT_LATENCY_JITTER_MS`, `FAULT_SLOW_QUERY_MS`,
      `FAULT_ROUTES` with exactly the effects of `docs/testbed-spec.md` section 5; invalid values
      stop startup with exit code 1.
  - verified (2026-12-08 10:10+0100 by dell26/agent-2): cd api && npx vitest run test/faults.test.ts test/faults-edge.test.ts test/config.test.ts test/cli.test.ts -> 93 passed: each FAULT_* effect per spec 5 (500 injected_fault before DB work, latency+jitter, pg_sleep in resolve statement, FAULT_ROUTES); CLI serve with invalid value of each of the 5 settings -> exit 1 + JSON ConfigError line naming it
- [x] `shortlinks_faults_active`, `shortlinks_faults_injected_total`, the span attribute
      `testbed.fault` and the log field `fault` as specified.
  - verified (2026-12-08 10:10+0100 by dell26/agent-2): same vitest run -> faults.test.ts asserts shortlinks_faults_active{fault=error_rate|latency_ms|latency_jitter_ms|slow_query_ms} values, shortlinks_faults_injected_total{fault=error|latency|slow_query} counts, server span attribute testbed.fault and request log field fault (absent when no fault)
- [x] Tests per switch (section 7): error rate 1 -> 500 + counter; latency; slow query visible in
      `shortlinks_db_query_duration_seconds{query="resolve"}`; `FAULT_ROUTES=resolve` leaves the API
      alone; health/metrics never affected.
  - verified (2026-12-08 10:10+0100 by dell26/agent-2): same vitest run (real Postgres 17 container) -> passing: error rate 1 -> 500 + counter; latency >=145ms for 150; slow query 300ms -> shortlinks_db_query_duration_seconds{query=resolve} bucket le=0.5 not le=0.25; FAULT_ROUTES=resolve leaves API alone; /healthz /readyz /version /metrics unaffected
- [x] `sh .taskcheck` passes.
  - verified (2026-12-08 10:10+0100 by dell26/agent-2): sh .taskcheck -> check: ok (lint, typecheck, api 518 tests, web 80 tests, ~12s)
- ASSUMPTION (2026-12-08 10:02+0100 by dell26/agent-2): Injected error body is {"error":"injected_fault","message":"injected fault"}: section 5 shows only error, but section 2 says every error has a message
- ASSUMPTION (2026-12-08 10:02+0100 by dell26/agent-2): When several faults hit one request, the span attribute testbed.fault and log field fault are a comma-joined string in injection order (e.g. latency,error); the spec names one value only
- ASSUMPTION (2026-12-08 10:02+0100 by dell26/agent-2): Faults apply only to the routes' own methods on /api/* and /r/{slug} (GET/POST/HEAD); 404 unknown paths, 405 answers and CORS preflights are never faulted
- ASSUMPTION (2026-12-08 10:02+0100 by dell26/agent-2): Latency is applied before the error check (an injected error is delayed too); slow_query applies to every resolve (also unknown slugs) regardless of FAULT_ROUTES
- ASSUMPTION (2026-12-08 10:02+0100 by dell26/agent-2): FAULT_* validation: rate is plain decimal 0-1 (no exponent/percent); ms settings decimal integers 0..2147483647; FAULT_ROUTES exactly all|resolve (case-sensitive); empty = default. Invalid FAULT_* also fails migrate/seed, like LOG_LEVEL
- done by dell26/agent-2: `sh scripts/check.sh` passed in 13s on 869c2c25c; criteria verified 4/4
