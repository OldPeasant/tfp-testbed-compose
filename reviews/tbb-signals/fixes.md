# Fix Report

Date: 2026-12-08

Task: tbb-signals - Traces, metrics and JSON logs as specified

Scope: current task. Findings CR-1, CR-2 and CR-3 from `reviews/tbb-signals/review.md` and TW-1 from
`reviews/tbb-signals/tests.md` (TW-1 is the same issue as CR-1), checked against HEAD 86c12dd and
`docs/testbed-spec.md` section 6. The changes are uncommitted in the working tree.

## Fixed findings

### CR-1 / TW-1 — Requests answered through Fastify `frameworkErrors` get no span, no HTTP metrics and no request log line

Files changed:
- `api/src/app.ts`
- `api/test/signals-edge.test.ts`

Problem:
Fastify calls `frameworkErrors` (for example `FST_ERR_BAD_URL` on `GET /r/%zz`, which returns 400
bad_request) without running the `onRequest` or `onResponse` hooks. These requests therefore got no
server span, no `http_server_requests_total` or duration sample, and no `msg: "request"` line. I
confirmed this in `node_modules/fastify/fastify.js` (`onBadUrl` and `onMaxParamLength` use
`routeEventContext`, which has no hooks). On this path `reply.elapsedTime` is also 0, because the
response listeners are never set up.

Fix:
- The span-start code from `onRequest` is now `startSignals(request, route)`.
- The span-end, metrics and request-log code from `onResponse` is now
  `finishSignals(request, status, durationMs)`. It removes the request's entry from the signals map, so
  a request is recorded at most once.
- `onRequest` and `onResponse` call these helpers. Their behaviour for normal requests is unchanged.
- `frameworkErrors` handles requests that have no signals entry yet:
  - It starts a span with route `unmatched`, so the span is named by the method only and has no
    `http.route`.
  - It measures the duration with `performance.now()`.
  - On `reply.raw` `finish` it calls `finishSignals`. The span status is error only for 5xx.
  - On `close` without `finish` (an aborted request) it only ends the span.

Tests:
- The test-writer's failing test ("an unparseable URL (framework error, also over HTTP) still produces a
  request log line and metric") now passes unchanged.
- I added a regression test using `inject`. It checks one server span named `GET` with no `http.route`,
  status code 400 and span status UNSET. It also checks one request line with route `unmatched` and
  the span's trace_id, and a counter increase of exactly 1.

Validation:
- `cd api && npx vitest run test/signals-edge.test.ts test/signals.test.ts test/api.test.ts` — Pass (275 tests)
- `cd api && npx vitest run test/signals-edge.test.ts -t "unparseable|framework error" --repeats 30` — Pass (no flakiness)

### CR-2 — The fatal-error logger's fallback only covers an invalid `LOG_LEVEL`

Files changed:
- `api/src/cli.ts`
- `api/test/cli.test.ts`

Problem:
`fatalLogger()` called `loadConfig` again and retried only with `LOG_LEVEL=info`. Any other invalid
setting (for example the future `FAULT_*` settings) would make it throw inside the rejection handler.
The process would then lose the JSON `startup failed` line.

Fix:
`fatalLogger` no longer calls `loadConfig`. It builds the logger with `logLevel: "info"` and takes
`APP_VERSION`, `APP_ENV` and `TESTBED_PROJECT` from the environment when they are set and non-empty.
Otherwise it uses the same defaults as `loadConfig` (`unknown`, `unknown`, `b`).

Tests:
I added a process test: `serve` with an invalid PORT, an invalid LOG_LEVEL and APP_ENV/APP_VERSION set
writes exactly one JSON `startup failed` line with the env and version fields. Today only LOG_LEVEL
makes `loadConfig` throw, so this test also passed with the old code. It is a regression guard. The new
behaviour itself is visible in the code: there is no `loadConfig` call in `fatalLogger`.

Validation:
- `cd api && npx vitest run test/cli.test.ts` — Pass (36 tests)

### CR-3 — Unhandled errors outside a request are not logged as JSON

Files changed:
- `api/src/cli.ts`
- `api/test/cli.test.ts`

Problem:
Nothing handled `uncaughtException` or `unhandledRejection` while `serve` was running. A crash produced
only Node's text trace on stderr, with no JSON `level: error` line containing `error.type`,
`error.message` and `error.stack`.

Fix:
- New `onUnhandled(err)` logs `fatalLogger().error(errorFields(err), "unhandled error")` and then calls
  `process.exit(1)`.
- It is registered for `uncaughtException` and `unhandledRejection` only in the `isEntrypoint()` branch.
  Processes that only import `cli.ts`, such as the vitest worker and the in-process serve test that
  spies on `process.once`, never get these handlers.
- The handlers apply to every CLI command, not only `serve`.

Tests:
- `runCli` in `api/test/cli.test.ts` has two new options: `nodeArgs`, and an optional signal for the
  kill callback (SIGTERM is still the default).
- I added two process tests (uncaught exception and unhandled rejection). Each preloads a `data:`
  module that raises the error on SIGUSR2. The test starts `serve`, waits for `/healthz`, sends SIGUSR2,
  and expects exit code 1 and a last stdout line with `level: error`, `msg: "unhandled error"`, and
  `error.type`, `error.message` and `error.stack`.
- With the handler registration commented out temporarily, both tests failed. I then restored the
  registration.

Validation:
- `cd api && npx vitest run test/cli.test.ts` — Pass (36 tests); with the handlers removed — 2 Fail (as expected)

## Not fixed

None.

## Validation summary

Focused tests:
- `cd api && npx tsc --noEmit -p tsconfig.json` — Pass
- `cd api && npx vitest run test/signals-edge.test.ts test/signals.test.ts test/api.test.ts` — Pass (275 tests)
- `cd api && npx vitest run test/cli.test.ts` — Pass (36 tests)
- `cd api && npx vitest run test/signals-edge.test.ts -t "unparseable|framework error" --repeats 30` — Pass

Full test suite:
- `sh .taskcheck` (tasks.py check, eslint, typecheck, api and web Vitest suites with Docker Postgres) — Pass: api 9 files / 347 tests, web 5 files / 80 tests, `check: ok`

Lint/type-check/build:
- `npx eslint .` and `npm run typecheck --workspaces`, both run inside `.taskcheck` — Pass

`.taskcheck`:
- Pass

Remaining unresolved findings:
0

## Final status

All validated findings fixed and validation passed.
