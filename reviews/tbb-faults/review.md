# Code Review

Date: 2026-12-08

Task: tbb-faults - Fault injection switches

Scope: committed changes of the task, `git diff 766978e..51dbd40` (api/src/config.ts, api/src/faults.ts, api/src/app.ts, api/src/links.ts, api/src/cli.ts, api/test/faults.test.ts, api/test/cli.test.ts, api/test/config.test.ts). Uncommitted test changes by the concurrent test-writer were not reviewed.

Requirements:
- tasks/tbb-faults.md acceptance criteria and recorded assumptions
- docs/testbed-spec.md sections 5 (fault injection), 6 (signals), 7 (tests)
- docs/QUALITY.md (report contract)
- AGENTS.md project notes; existing code conventions in api/src (signals, metrics, config)

Git range:
- Branch: main
- HEAD: 51dbd401f3ed942c0048272efb7cf7ad5f9f73f2
- Base/start: 766978eb144988d8f3dbc13cfa45573206092b50
- Commits reviewed: 1 (51dbd40)

Summary: 0 P0, 0 P1, 0 P2, 1 P3

## What was checked

- Settings: `FAULT_ERROR_RATE` (0-1), `FAULT_LATENCY_MS`, `FAULT_LATENCY_JITTER_MS`, `FAULT_SLOW_QUERY_MS` (integers >= 0), `FAULT_ROUTES` (`all`/`resolve`), all default off; empty = default. Invalid values throw `ConfigError` naming the setting from `loadConfig`, which `serve`, `migrate` and `seed` call; the CLI entrypoint turns it into a stderr message, a JSON `startup failed` line and exit code 1 (cli.ts:180-186; covered by the new cli.test.ts cases for each setting).
- Error fault: decided in a global `onRequest` hook (app.ts:209-223), i.e. before body parsing and before any handler or database work; answers `500 {"error":"injected_fault","message":...}` (message per recorded assumption). Not applied to `/healthz`, `/readyz`, `/version`, `/metrics`, unmatched 404s, 405s or preflights (route allow-list in faults.ts plus the method check at app.ts:212-213). Injected errors do not count into `shortlinks_redirects_total`, matching section 6.
- Latency: fixed part plus uniform 0..jitter per request, before handling; counted and marked only when the delay is > 0.
- Slow query: `pg_sleep($2 / 1000.0)` in the same resolve statement as an uncorrelated one-time filter (links.ts:118-119), so the time lands in the `resolve` database span and `shortlinks_db_query_duration_seconds{query="resolve"}`; `insert_hit` and other queries unaffected; applies to unknown slugs too (assumption recorded, tested).
- `FAULT_ROUTES=resolve`: only `/r/{slug}` gets error/latency (faults.ts:20-23); the API is untouched.
- Signals: `shortlinks_faults_active{fault=error_rate|latency_ms|latency_jitter_ms|slow_query_ms}` set to the configured values; `shortlinks_faults_injected_total{fault=error|latency|slow_query}` incremented per injection; span attribute `testbed.fault` and log field `fault` set (comma-joined when several, per recorded assumption); 5xx sets span status error and log level `error` through the existing `finishSignals`. Startup log includes the fault settings; no secrets added.
- Security: parameterized SQL only (`$2` is a validated integer); no new input reaches queries, paths or HTML; error body leaks nothing.
- Tests (faults.test.ts): each switch per section 7 (error rate 1 -> 500 + counter + no DB effect; rate 0.5 statistical; latency and jitter; slow query in the histogram and as a DB span; `FAULT_ROUTES=resolve`; health/metrics/version/readyz never affected), parsing of valid and invalid values, and the CLI exit code per setting. Assertions check behavior (HTTP, metrics text, spans, log lines, DB state), not internals.

## P0 Critical

None.

## P1 High

None.

## P2 Medium

None.

## P3 Low

- [ ] **CR-1 | Latency plus jitter can exceed the setTimeout maximum and collapse to ~1 ms**
    - File: `api/src/faults.ts:26-28`, `api/src/app.ts:214-217`
    - Category: Correctness
    - Problem: each ms setting is validated individually up to 2147483647 (config.ts:58), but `latencyFor` returns `latencyMs + random() * latencyJitterMs`, which can exceed 2147483647 for a valid combination (e.g. `FAULT_LATENCY_MS=2147483000`, `FAULT_LATENCY_JITTER_MS=100000`). Node then replaces the delay with 1 ms (TimeoutOverflowWarning), so the request is barely delayed while `shortlinks_faults_injected_total{fault="latency"}` and `testbed.fault` still report a latency injection.
    - Why it matters: an accepted configuration silently does the opposite of what it says. Only relevant for absurd values, hence P3.
    - Suggested fix: clamp the computed delay to 2147483647 in `latencyFor`, or reject at startup a `FAULT_LATENCY_MS + FAULT_LATENCY_JITTER_MS` sum above that bound (ConfigError naming the settings).

## Review conclusion

No material issues found.
