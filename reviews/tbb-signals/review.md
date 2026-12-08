# Code Review

Date: 2026-12-08

Task: tbb-signals - Traces, metrics and JSON logs as specified

Scope: round 2. All committed task changes, `git diff d04a1c6818b636ab37afaae19d455eeab65dd206..HEAD -- api package-lock.json`
(HEAD b355e27645d221f10943ae1018b77d26f8d018dc). The focus is the fix commit b355e27. Round 1
reviewed the first three implementation commits, with the same content before a rebase onto
d04a1c68.

Requirements:
- `tasks/tbb-signals.md` acceptance criteria and recorded assumptions
- `docs/testbed-spec.md` section 6 (plus sections 2 and 5 where they touch signals)
- `SPEC.md`, `docs/ARCHITECTURE.md`, `AGENTS.md`, `docs/QUALITY.md`
- tbb-api assumption #9 and its superseding note (frameworkErrors and signals)
- `reviews/tbb-signals/fixes.md` (the fixer's claims, each checked against the code)

Git range:
- Branch: main
- HEAD: b355e27645d221f10943ae1018b77d26f8d018dc
- Base/start: d04a1c6818b636ab37afaae19d455eeab65dd206
- Commits reviewed: 5 (f24d71f, f290710, 234a7f1, 17ed765, b355e27)
- Uncommitted changes: none when this review was taken (`git status --short` was empty)

Summary: 0 P0, 0 P1, 0 P2, 0 P3 open (round 1 had 1 P2 and 2 P3, all resolved in b355e27)

## Round 1 findings and resolution

### P2 Medium

- [x] **CR-1 | Requests answered through Fastify `frameworkErrors` get no span, no HTTP metrics and no request log line**
    - File: `api/src/app.ts:121-137`
    - Category: Correctness
    - Round-1 problem: `FST_ERR_BAD_URL` answers (for example `GET /r/%E0%A4%A`) went past the
      `onRequest` and `onResponse` hooks. They got no server span, no `http_server_requests_total` or
      duration sample, and no `msg: "request"` line.
    - Resolution: **Resolved in b355e27.** The span-start code is now `startSignals`
      (`app.ts:144-162`). The span-end, metrics and log code is now `finishSignals` (`app.ts:164-184`).
      `finishSignals` deletes the request's entry from the map before recording, so each request is
      recorded at most once. `frameworkErrors` starts a span with route `unmatched` and calls
      `finishSignals` on `reply.raw` `finish`. On `close` it only ends the span.
      I checked `node_modules/fastify/fastify.js:679-743`. All three frameworkErrors call sites
      (`onBadUrl`, `onMaxParamLength`, `onAsyncConstraintError`) build a fresh Request with
      `routeEventContext`, which has no hooks. So `onResponse` never runs for these requests, and they
      cannot be recorded twice. The log line takes `traceFields(state.span)` explicitly, so it carries
      the trace and span ids even though the span is never made active.
      A normal response emits `finish` and then `close`. The `close` listener then finds no map entry
      and does nothing, so the span is not ended twice.
      The tests cover the inject path (one span named `GET` with no `http.route`, status code 400, span
      status UNSET, one request line, a counter increase of 1) and a real HTTP request
      (`api/test/signals-edge.test.ts:129-175`).

### P3 Low

- [x] **CR-2 | The fatal-error logger's fallback only covers an invalid `LOG_LEVEL`**
    - File: `api/src/cli.ts:148-156`
    - Category: Quality
    - Resolution: **Resolved in b355e27.** `fatalLogger` no longer calls `loadConfig`. It builds the
      logger from `APP_VERSION`, `APP_ENV` and `TESTBED_PROJECT` with the same non-empty defaults as
      `config.ts:52-55`, at level `info`. A future invalid `FAULT_*` setting therefore still produces
      the JSON `startup failed` line. The new process test checks the identity fields on that line.
      The defaults are now written in two places (`config.ts` and `cli.ts`). That is a small drift
      risk, not worth a finding.

- [x] **CR-3 | Unhandled errors outside a request are not logged as JSON**
    - File: `api/src/cli.ts:158-162`, `api/src/cli.ts:174-177`
    - Category: Correctness
    - Resolution: **Resolved in b355e27.** `uncaughtException` and `unhandledRejection` call
      `onUnhandled`. It writes one `level: error` / `msg: "unhandled error"` line with `error.type`,
      `error.message` and `error.stack`, then exits 1. Node's own default exit code for both events is
      also 1, so the exit behaviour does not change. The logger writes synchronously
      (`log.ts:25`, `pino.destination({ sync: true })`), so the line is written before
      `process.exit`.
      The handlers are registered only inside the `isEntrypoint()` branch. The vitest worker and the
      in-process `main` tests do not run that branch, so no handler leaks into the test process.
      `grep process.on|process.once api/test` finds only the existing `process.once` spy and the
      SIGUSR2 preload used by the child-process tests. Two process tests (an uncaught exception and an
      unhandled rejection) check the JSON line and exit code 1.

## Round 2

Commands run:
- `git log --oneline d04a1c68..HEAD`, `git show b355e27`,
  `git diff --stat d04a1c68..HEAD -- api package-lock.json`: scope confirmed, 15 files.
- Read in full: `api/src/app.ts` (signals section and frameworkErrors), `api/src/cli.ts`,
  `api/src/log.ts`, `api/src/config.ts`, and the new tests in `api/test/cli.test.ts` and
  `api/test/signals-edge.test.ts`.
- Read `node_modules/fastify/fastify.js:670-760` to confirm the frameworkErrors call paths and that
  they run no hooks.
- `sh .taskcheck` (lint, typecheck, api Vitest with Docker Postgres, web Vitest): **pass**. The
  results were `check: ok`, api 10 files / 399 tests passed, and web 5 files / 80 tests passed.

What I checked for regressions:
- Double recording: there is none. `finishSignals` removes the map entry first, and framework-error
  requests never reach `onResponse`. Normal requests use the same code as before, now moved into the
  two helpers. Status, duration (`reply.elapsedTime`), the 5xx error status, `UNOBSERVED_ROUTES` and
  the log fields are unchanged.
- Signal handler leaks into tests: there are none, because the handlers are registered only in the
  entrypoint branch.
- Process exit behaviour: `serve` still exits 0 on SIGTERM and SIGINT, and startup failure still
  exits 1 with the JSON line. Unhandled errors exit 1 after the JSON line.
- Whole task against section 6 and the acceptance criteria: nothing has changed since round 1. Traces,
  metrics, logs and `/version` still meet the criteria, and the framework-error gap is closed.

Note, not a finding: `onUnhandled` exits without `shutdownTracing()`, so spans that are buffered and
not yet exported are lost on a crash. Section 6 does not require flushing on a crash. A fatal-path
flush would also add risk.

### P0 Critical

None.

### P1 High

None.

### P2 Medium

None.

### P3 Low

None.

## Review conclusion

No material issues found. CR-1, CR-2 and CR-3 from round 1 are correctly and completely resolved in
b355e27, and I found no regressions. `sh .taskcheck` passes at HEAD
b355e27645d221f10943ae1018b77d26f8d018dc.
