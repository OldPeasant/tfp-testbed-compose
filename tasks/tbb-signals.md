---
title: Traces, metrics and JSON logs as specified
status: done
owner: dell26/agent-2
deps: [tbb-api]
touches: [api/src,api/test]
prio: 1
lease_until: 
---
## Goal

The API emits exactly the signals of `docs/testbed-spec.md` section 6, so one dashboard works for
both test bed projects.

## Acceptance criteria
- [x] OTel traces over OTLP/HTTP with the resource attributes, span names and attributes of
      section 6; no export when `OTEL_EXPORTER_OTLP_ENDPOINT` is unset. A test with an in-memory
      exporter checks a resolve request produces the server span, `link.resolve` and db spans.
  - verified (2026-12-08 09:57+0100 by dell26/agent-2): npx vitest run --root api test/signals.test.ts test/signals-edge.test.ts (disposable Postgres 17) -> pass: InMemorySpanExporter shows server span 'GET /r/{slug}' + link.resolve (child) + BEGIN/UPDATE/INSERT/COMMIT client spans with db.system.name=postgresql, resource attrs of section 6, traceparent continued, 5xx status error; OTLP/HTTP export test POSTs to a local receiver at <endpoint>/v1/traces; otlpExporter() undefined when OTEL_EXPORTER_OTLP_ENDPOINT unset/empty. Real collector not available here
- [x] `GET /metrics` with every metric of section 6 (names, types, labels, buckets, route
      templates, excluded paths); a test checks it.
  - verified (2026-12-08 09:58+0100 by dell26/agent-2): signals.test.ts 'GET /metrics' suite -> pass: all 8 metrics with TYPE, label sets, fixed label values, buckets 0.005..10,+Inf for both histograms, route templates incl. unmatched, /metrics /healthz /readyz not counted; cli.test.ts real 'shortlinks serve' process scrape shows http_server_requests_total{method="get",route="/version",status="200"} 1
- [x] JSON logs (pino) on stdout with exactly the field names of section 6 (`ts`, `level` as a
      word, `msg`, ...), `trace_id`/`span_id` inside requests, no secrets; a test checks a request
      log line.
  - verified (2026-12-08 09:58+0100 by dell26/agent-2): signals.test.ts 'JSON logs' + cli.test.ts process tests -> pass: request line has exactly ts(ISO ms), level word, msg, service, version, env, project, trace_id/span_id (= server span), method, route, path, status, duration_ms; real serve process stdout is only JSON lines (started, request) and never contains DATABASE_URL password; error lines carry error.type/message/stack
- [x] `GET /version` returns `APP_VERSION`, `APP_COMMIT`, `APP_ENV`, `TESTBED_PROJECT`.
  - verified (2026-12-08 09:58+0100 by dell26/agent-2): api.test.ts '/version reports the settings' -> pass: {version: APP_VERSION, commit: APP_COMMIT, env: APP_ENV, project: TESTBED_PROJECT}
- [x] `sh .taskcheck` passes.
  - verified (2026-12-08 09:58+0100 by dell26/agent-2): sh .taskcheck at dda363b -> check: ok (lint, typecheck, api 409 passed, web 80 passed, ~10 s)
- ASSUMPTION (2026-12-08 09:42+0100 by dell26/agent-2): Spans are created by the app (Fastify hooks, timedQuery, link.resolve) with @opentelemetry/sdk-trace 3.x + OTLP/HTTP exporter, not by the auto-instrumentation packages (http/fastify/pg) SPEC.md lists: those need ESM loader hooks and would produce other span names; manual spans give exactly the names/attributes of section 6
- ASSUMPTION (2026-12-08 09:43+0100 by dell26/agent-2): Metric label 'method' is lowercase (get, post), following section 6 'label values are lowercase'; span names keep the uppercase method (GET /r/{slug}) per OTel semconv
- ASSUMPTION (2026-12-08 09:43+0100 by dell26/agent-2): Server spans of unknown paths are named by the method only and have no http.route (OTel semconv); the metric/log route is 'unmatched'
- ASSUMPTION (2026-12-08 09:43+0100 by dell26/agent-2): DB client spans: name = SQL operation (SELECT/UPDATE/...), db.query.summary = '<OP> <logical query name>', db.query.text = statement without parameters; BEGIN/COMMIT/ROLLBACK of resolve are traced too. Statements of /readyz and migrate are not traced
- ASSUMPTION (2026-12-08 09:43+0100 by dell26/agent-2): Error log lines use a nested object error: {type, message, stack} (Loki's json parser flattens it to error_type etc.); startup line msg 'started' carries settings: {APP_ENV, APP_VERSION, ..., PORT, LOG_LEVEL, CORS_ORIGINS, OTEL_EXPORTER_OTLP_ENDPOINT} keyed by setting name; migrate/seed runs log msg 'migrate'/'seed'
- ASSUMPTION (2026-12-08 09:43+0100 by dell26/agent-2): An invalid LOG_LEVEL refuses startup (exit 1, message naming LOG_LEVEL), like invalid FAULT_* values; LOG_LEVEL is case-insensitive
- ASSUMPTION (2026-12-08 09:43+0100 by dell26/agent-2): Traces are always created and sampled (so log lines carry trace ids) even without OTEL_EXPORTER_OTLP_ENDPOINT; only the export is off then
- done by dell26/agent-2: `sh scripts/check.sh` passed in 16s on 0a1f4e0ca; criteria verified 5/5
