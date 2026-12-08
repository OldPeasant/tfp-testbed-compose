# Code Review

Date: 2026-12-08

Task: tbb-signals - Traces, metrics and JSON logs as specified

Scope: committed task changes `git diff 7302a5dc2a44f79cc3333b62c73caf0b5969bc87..HEAD -- api package-lock.json`
(commits 75b7ff4, cd792a6, f89cb09; the parent named them ad3da45, aa8d2f9, 68b5c9a, which are the
same three commits before a rebase: same subjects, same files). The untracked file
`api/test/signals-edge.test.ts` (test-writer work in progress) is not in scope.

Requirements:
- `tasks/tbb-signals.md` acceptance criteria and recorded assumptions (`python tasks.py assumptions`)
- `docs/testbed-spec.md` section 6 (plus sections 2 and 5 where they touch signals)
- `SPEC.md`, `docs/ARCHITECTURE.md`, `AGENTS.md`, `docs/QUALITY.md`
- tbb-api assumptions #9 and its superseding note (frameworkErrors and signals)

Git range:
- Branch: main
- HEAD: f89cb09
- Base/start: 7302a5dc2a44f79cc3333b62c73caf0b5969bc87
- Commits reviewed: 3
- Uncommitted changes: one untracked test file from the test-writer, not reviewed

Commands run:
- `npx vitest run --root api test/signals.test.ts test/cli.test.ts test/config.test.ts test/api.test.ts` -> 4 files, 283 tests passed
- `npx vitest run --root api --exclude test/signals-edge.test.ts` -> 8 files, 313 tests passed
- `npx eslint api/src api/test/signals.test.ts api/test/helpers.ts api/test/cli.test.ts api/test/config.test.ts` -> no problems
- `cd api && npx tsc --noEmit -p tsconfig.json` -> no errors
- `sh .taskcheck` -> failed at lint, but only on the untracked `api/test/signals-edge.test.ts`
  (`@typescript-eslint/no-unnecessary-type-assertion`, line 341). That file is not part of the committed
  scope. The parent must fix or drop it before `done`.
- I read the Fastify 5.12.8 source (`node_modules/fastify/fastify.js` lines 679-760, `lib/reply.js`
  `setupResponseListeners`, `lib/route.js`) and the find-my-way router to confirm which paths run hooks.

What I checked and found correct:
- Resource attributes, the always-on sampler, the W3C propagator, and OTLP/HTTP export to
  `<endpoint>/v1/traces`. There is no exporter when the endpoint is unset or empty.
- Server span naming and attributes, the `http.route` template, and status error on 5xx.
- Parenting: `link.resolve` is a child of the server span, and the database spans are children of
  `link.resolve`. Context is restored after body parsing through the `onRoute` handler wrapper. An
  incoming traceparent is continued.
- All eight metrics: names, types, labels and buckets. Label values are lowercase. Route templates
  are used, with `unmatched` for unknown paths. `/metrics`, `/healthz` and `/readyz` are excluded.
  All fixed label values are pre-initialised, and there are no `project`/`env` labels.
- Log fields: `ts` with milliseconds, `level` as a word, `msg`, `service`, `version`, `env`,
  `project`, and `trace_id`/`span_id`. Explicit fields override the mixin, so no keys are duplicated.
  Request lines use `info`, or `error` for 5xx. Unhandled request errors carry `error.type`,
  `error.message` and `error.stack`. `DATABASE_URL` is never logged, and stdout holds only JSON
  (progress messages go to stderr).
- `/version` returns all four fields. The process-wide query observer is handed back on close.
- The hooks leave room for tbb-faults: `RequestSignals` can carry a fault, and the request log
  object is built in one place.

Summary: 0 P0, 0 P1, 1 P2, 2 P3

## P0 Critical

None.

## P1 High

None.

## P2 Medium

- [ ] **CR-1 | Requests answered through Fastify `frameworkErrors` get no span, no HTTP metrics and no request log line**
    - File: `api/src/app.ts:120` (frameworkErrors), compared with the signal hooks at `api/src/app.ts:136-191`
    - Category: Correctness
    - Problem: Fastify calls `frameworkErrors` directly from `onBadUrl` / `onMaxParamLength`
      (`node_modules/fastify/fastify.js:679-715`). It builds the Request and Reply there and runs no
      `onRequest` or `onResponse` hooks. A request with malformed percent-encoding passes Node's HTTP
      parser and is answered 400 `bad_request` on this path. Examples are `GET /r/%E0%A4%A` and
      `GET /api/links/%E0%A4%A`, both already tested for their status in `api/test/api.test.ts:611`.
      For these requests the app creates no server span, increments no
      `http_server_requests_total` / `http_server_request_duration_seconds` sample, and writes no
      `msg: "request"` line. tbb-api assumption #9 told tbb-signals to cover this path. The later
      superseding note waives only the `FST_ERR_MAX_PARAM_LENGTH` case, not `FST_ERR_BAD_URL`.
    - Why it matters: Section 6 counts "every request except `/metrics`, `/healthz`, `/readyz`" and
      requires "one line per HTTP request". Malformed-URL traffic, such as scanners or broken clients,
      is invisible in the dashboards and in Loki. Project (a) would count these requests, so the two
      projects' series would differ.
    - Suggested fix: Move the "finish request" work (end the span, observe the metrics, write the log
      line) into one helper. Call it from `onResponse` and also from `frameworkErrors`. In
      `frameworkErrors`, start a server span named by the method with route `unmatched` (or skip the
      span and only record the metric and log), then call the helper when `reply.raw` emits `finish`.
      Add a test: `GET /r/%E0%A4%A` should produce a request line with `status: 400` and a counter
      sample `{method="get",route="unmatched",status="400"}`.

## P3 Low

- [ ] **CR-2 | The fatal-error logger's fallback only covers an invalid `LOG_LEVEL`, so other config errors lose the JSON line**
    - File: `api/src/cli.ts:145-151`
    - Category: Quality
    - Problem: `fatalLogger()` first calls `loadConfig(process.env)` again. If that throws, it retries
      with `LOG_LEVEL: "info"`. tbb-faults will add `FAULT_*` validation to `loadConfig`, and section 5
      requires a log line naming the bad setting. With an invalid `FAULT_*` value, the retry throws
      too. That throw happens inside the rejection handler at `cli.ts:166-170`, so it becomes an
      unhandled rejection. The process still exits, but with Node's text stack trace instead of the
      JSON `startup failed` line. The parent asked that the hooks not make tbb-faults harder; this does.
    - Why it matters: The next task would have to rework this to meet "a log line naming the setting"
      on stdout/Loki. The failure would also only show up as a missing log line, which is easy to miss.
    - Suggested fix: Build the fallback logger without validating settings. For example, call
      `createLogger({ logLevel: "info", version: env.APP_VERSION || "unknown", appEnv: ..., project: ... })`
      directly, instead of going through `loadConfig` a second time.

- [ ] **CR-3 | Unhandled errors outside a request are not logged as JSON**
    - File: `api/src/cli.ts:41-61` (serve). `grep -rn "uncaughtException\|unhandledRejection" api/src` finds nothing.
    - Category: Correctness
    - Problem: Section 6 says "every unhandled error (`level: error`, with `error.type`,
      `error.message`, `error.stack`)" is logged. Request errors are covered by the error handler
      (`app.ts:242-244`) and startup failures by `cli.ts:166-170`. Nothing covers an uncaught exception
      or an unhandled rejection while `serve` runs. Such an error would kill the process and print
      Node's default text trace to stderr, so nothing reaches Loki.
    - Why it matters: A crash in production would leave no log line in Loki with `error.type`,
      `error.message` and `error.stack`, which is what the ops loop phases look for.
    - Suggested fix: In `serve`, register `process.on("uncaughtException", ...)` and
      `process.on("unhandledRejection", ...)` handlers. Each should log
      `logger.error(errorFields(err), "unhandled error")` and then exit with code 1.

## Review conclusion

Material issues found; fix before completing the task. There are no P0 or P1 findings, and all
acceptance criteria are met for the normal request paths. CR-1 is a gap in section 6 coverage that
the earlier tbb-api hand-off explicitly assigned to this task. CR-2 and CR-3 are small. Separately,
`sh .taskcheck` currently fails because of the untracked `api/test/signals-edge.test.ts`, which must
be fixed or removed before `done`.
