# Test Report

Date: 2026-12-08

Task: tbb-api - Short-links API, migrations and baseline seed

Scope: task commits ccf3c59 and ba25cb5 on main, `git diff cc0e80a3113c2f228a5c7132ddecf302741eb36f..ba25cb5fef5f777f9cd64491ab3fb8c2d3b84851`
(base and commit list supplied by the parent worker; the diff matches the task's `touches`
api/src, api/migrations, api/test). Plus this test-writer's uncommitted test changes (listed below).
No uncommitted production changes.

Requirements:
- `tasks/tbb-api.md` acceptance criteria and recorded assumptions (`python tasks.py assumptions`, tbb-api #1-#6)
- `docs/testbed-spec.md` sections 2-4 (sections 5/6 out of scope: tbb-faults / tbb-signals)
- `docs/ARCHITECTURE.md` (test and coverage commands), `AGENTS.md`

## Test files changed

- `api/test/api.test.ts` (extended)
- `api/test/seed.test.ts` (extended)
- `api/test/slug-retry.test.ts` (new)
- `api/test/config.test.ts` (new)

No existing test was changed, weakened, skipped or removed.

## Tests added or updated

Count: 63 test cases (vitest count went from 122 to 185)

- api.test.ts: slug `null` -> generated; more valid slugs (`abc-`, `123`, `seedling`, `my-seed-1`) and
  invalid ones (empty, whitespace, `seed-`, `/`, space); url checked before slug; reserved slug stores
  nothing; non-object bodies (JSON null, JSON string, empty JSON, text/plain, application/xml) -> 400
  invalid_url; POST/GET/list round trip; paging bounds and explicit defaults, plus more invalid paging
  (`+5`, ` 5`, 16 digits, negative offset with valid limit); listed links show hits; resolve does not
  follow the target; seed- links resolve; an unknown slug touches no counters; /version defaults;
  /healthz without a database; JSON content type on every GET endpoint; 500 internal_error without a
  database; framework 4xx handling (2 tests, see bugs); CORS on 201/404/405, Expose-Headers Location,
  exact origin matching, disallowed preflight, OPTIONS on an unknown path -> 404; unknown path with
  other methods -> 404; 405 for an unknown slug; top link shape; hits_24h from real resolves.
- seed.test.ts: concurrent `migrate` applies once; a failing migration is rolled back, not recorded,
  `isMigrated` false and the advisory lock released; /readyz 503 when a migration is not recorded;
  concurrent `seed --if-empty` loads once; `--reset` and `--if-empty` are each one transaction (a
  failing hits insert keeps the old data).
- slug-retry.test.ts: generated-slug collision retry and give-up path (only `generateSlug` is replaced
  via `vi.mock`; database and app are real).
- config.test.ts: `loadConfig` defaults, empty-as-unset, BASE_URL from PORT and trailing slash,
  CORS_ORIGINS parsing.

## Requirement coverage

| Requirement | Tests | Command | Result |
|---|---|---|---|
| AC1: migration creates `links`/`hits` exactly as section 3; `shortlinks migrate` applies it | seed.test.ts `migrate > creates links and hits exactly as in section 3, and is idempotent`, `migrate: failures and concurrency > *`, `CLI migrate and seed > migrate, seed --if-empty, seed --reset ...` | `npm test -w api` | Pass |
| AC2: POST /api/links (201, Location, invalid_url, invalid_slug, reserved `seed-`, slug_taken, generated slug + retry) | api.test.ts `POST /api/links > *`; slug-retry.test.ts `generated slug collisions > *` | `npm test -w api` | Pass |
| AC2: GET /api/links paging (limits, defaults, invalid_paging, order) | api.test.ts `GET /api/links > *` | `npm test -w api` | Pass |
| AC2: GET /api/links/{slug}, /stats, /api/stats | api.test.ts `GET /api/links/{slug} > *`, `GET /api/links/{slug}/stats > *`, `GET /api/stats > *` | `npm test -w api` | Pass |
| AC2: resolve 302, 404, hit recorded in one transaction, no hit for unknown slug | api.test.ts `GET /r/{slug} (resolve) > *` | `npm test -w api` | Pass |
| AC2: /healthz, /readyz (200/503), /version | api.test.ts `health, readiness, version > *`; seed.test.ts `/readyz is 503 while a migration file is not applied` | `npm test -w api` | Pass |
| AC2: unknown path 404, wrong method 405 | api.test.ts `unknown paths and wrong methods > *` | `npm test -w api` | Pass |
| AC2: CORS | api.test.ts `CORS > *`; config.test.ts | `npm test -w api` | Pass |
| AC2 / section 2: errors always `{error, message}` as `application/json; charset=utf-8` (framework 4xx, assumption #2) | api.test.ts `error handling > a framework 4xx (malformed percent-encoding in the path) ...` (TW-2), `error handling > a body over the size limit keeps its 413 status ...` (TW-1) | `npm test -w api` | Fail (production defects TW-1, TW-2) |
| AC3: `seed --if-empty` / `--reset`, check values 50 / 12750 / top, `--reset` exits 2 unless APP_ENV=dev | seed.test.ts `baseline seed > *`, `baseline seed: transactions and concurrency > *`, `CLI migrate and seed > *` | `npm test -w api` | Pass |
| AC4: `sh .taskcheck` passes | whole check | `sh .taskcheck` | Fail: lint and typecheck pass, tests fail only on TW-1 and TW-2 |

## Focused test execution

Command:

`npm test -w api -- test/api.test.ts test/seed.test.ts test/slug-retry.test.ts test/config.test.ts`

Result:

Fail: 148 passed, 1 failed (TW-1). This was before the TW-2 test was added.
Final run, `npm test -w api -- test/api.test.ts -t "error handling"`: 1 passed, 2 failed (TW-1, TW-2).

## Full test execution

Command:

`npm test -w api` (from the repo root)

Result:

Fail: 7 files, 185 tests, 183 passed, 2 failed (TW-1, TW-2). Every other test, old and new, passes.

## .taskcheck

Result:

Fail. `sh .taskcheck` (= scripts/check.sh) took 8.2 s wall time. Board check ok, lint ok, typecheck ok;
the api tests fail on TW-1 and TW-2 only; the web tests pass (2/2).

## Bugs found

### Body over the size limit answers 400 invalid_url instead of 413

Finding ID:

`TW-1`

Test:

`api.test.ts > error handling > a body over the size limit keeps its 413 status with error bad_request (recorded assumption)`

Production source:

`api/src/app.ts:107-110` (error handler, `e.code.startsWith("FST_ERR_CTP_")` branch)

Requirement:

Recorded assumption tbb-api #2: "other framework 4xx (e.g. 413 body too large) keep their status with
error bad_request".

Expected behavior:

A POST /api/links body over Fastify's 1 MiB limit answers `413 {"error": "bad_request", "message": ...}`.

Actual behavior:

`400 {"error": "invalid_url", ...}`. Fastify's code for this error is `FST_ERR_CTP_BODY_TOO_LARGE`, so
it matches the `FST_ERR_CTP_` prefix meant for bad JSON, empty JSON body and unsupported content
type. A possible fix is to limit the invalid_url mapping to the body-shape codes, or to the
CTP errors with status 400/415, and leave the others to the generic 4xx branch (lines 111-112).
If the parent decides 400 invalid_url is the intended behavior, the assumption must be changed
instead. Don't change the test to match the code.

Severity:

Low

Fix required:

`Yes — production code must be fixed by the parent worker / fixer.`

### Malformed URL errors bypass the contract error body

Finding ID:

`TW-2`

Test:

`api.test.ts > error handling > a framework 4xx (malformed percent-encoding in the path) keeps its status with error bad_request`

Production source:

`api/src/app.ts:76` (`Fastify({ logger: false })`: no `frameworkErrors` option). Fastify's built-in
`onBadUrl` (node_modules/fastify/fastify.js:679-700) answers these requests directly.

Requirement:

testbed-spec section 2: JSON in and out as `application/json; charset=utf-8`, and errors always have
the body `{"error": code, "message": text}` with one of the fixed codes. Recorded assumption #2 sets the status and code
(framework 4xx keep their status, error `bad_request`).

Expected behavior:

`GET /api/links/%E0%A4%A` and `GET /r/%E0%A4%A` answer `400` with content type
`application/json; charset=utf-8` and body `{"error": "bad_request", "message": ...}`.

Actual behavior:

`400`, content type `application/json`, body
`{"error":"Bad Request","code":"FST_ERR_BAD_URL","message":"...","statusCode":400}`. This bypasses
`setErrorHandler`, so the extra fields leak and the `error` value is not one of the fixed codes. The
`onSend` CORS hook does not run either. A possible fix is the Fastify `frameworkErrors` option,
routed to the same `sendError`.

Severity:

Low

Fix required:

`Yes — production code must be fixed by the parent worker / fixer.`

### Observation (not a defect, no test added)

Fastify exposes HEAD for every GET route, so `HEAD /r/{slug}` answers 302 and records a hit (the
Allow header lists HEAD). The spec names only `GET /r/{slug}` and doesn't say whether HEAD counts.
The parent can decide whether this needs an assumption.

## Coverage

Status: verified for the passing test set; the two failing bug tests (TW-1, TW-2) were excluded by name
in the coverage run. Vitest writes no coverage report when a test fails (`reportOnFailure` is off and
was not changed), so the full set can't be measured until the bugs are fixed.

Metric: whole-file coverage of task-changed production files.
Changed-line coverage: not measured. The tooling has no changed-line mode. Since config.ts, db.ts,
links.ts, migrate.ts and seed.ts are new files, whole-file equals changed-file coverage for them.

Evidence:
- Task id, immutable base, measured HEAD, and task-owned commits/file-scope source: tbb-api; base
  cc0e80a3113c2f228a5c7132ddecf302741eb36f; HEAD ba25cb5fef5f777f9cd64491ab3fb8c2d3b84851; commits
  ccf3c59, ba25cb5 as given by the parent worker, checked against `git log`/`git diff --stat cc0e80a..HEAD`
  and the task's `touches`.
- Source/test snapshot identifier (including uncommitted inputs): production = HEAD ba25cb5 (no
  uncommitted changes under api/src or api/migrations). Uncommitted tests (sha256):
  api.test.ts 9f8c9dcf958e5f79c6a46b9c17eb88f18e14906ebdb000ca34fe312b9f1c59ba,
  seed.test.ts e032d08f9b5f0d44fe619ac9eb166852f80abb3f2db00fe73c1e9437772acdd3,
  slug-retry.test.ts 635ee33578aed76553083b3bc7452fa5b8f72dde162c9951018f9f3d10e91d1d,
  config.test.ts 752f1a0b43816a8a1edcb93653ed7457e69b086ef8f7ba7f974fa1197ca3c689.
- Exact included files; renamed/deleted/excluded files and reasons: api/src/app.ts, cli.ts, config.ts,
  db.ts, links.ts, migrate.ts, seed.ts (all measured). api/migrations/001_links_hits.sql can't be
  instrumented (SQL); the schema test checks it. Test files are excluded. No renames or deletions.
- Provider/version, command, working directory, and test selection: @vitest/coverage-v8 5.1.2 (vitest
  5.1.2); `npm run coverage -w api -- -t '^(?!.*keeps its).*$'` from the repo root (vitest runs in
  api/); all 7 test files, 183 tests run, 2 skipped by the name filter (TW-1, TW-2).
- Run start/completion time and exit status: start 2026-12-08 09:09:10 +0100, report written
  09:09:13 +0100; exit 0 (7 files passed, 183 tests passed).
- Generated report paths and report hashes/run identifier: api/coverage/coverage-summary.json
  sha256 80dd042967c00fecd1d0b5f361fd71d9fa1eb90fe3a8e4dfb68d052adac2c0dd; api/coverage/index.html.
  The api/coverage directory was deleted before the previous attempt, which failed and wrote no report.
- Evidence outputs are fresh and inputs stayed unchanged: yes. No source or test file changed between
  the coverage run and this report (hashes taken afterwards).
- Final run after latest test additions and production fixes: yes for the latest tests. No production
  fixes yet. After the fixer changes the code, coverage must be measured again.

Values below use covered/total (percentage); zero-denominator or unsupported metrics are N/A.

| Changed file | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| `api/src/app.ts` | 121/122 (99.2%) | 66/75 (88.0%) | 25/25 (100%) | 102/103 (99.0%) |
| `api/src/cli.ts` | 55/65 (84.6%) | 34/40 (85.0%) | 11/13 (84.6%) | 52/61 (85.2%) |
| `api/src/config.ts` | 5/5 (100%) | 19/19 (100%) | 4/4 (100%) | 4/4 (100%) |
| `api/src/db.ts` | 9/11 (81.8%) | 1/1 (100%) | 3/5 (60.0%) | 8/9 (88.9%) |
| `api/src/links.ts` | 58/59 (98.3%) | 30/32 (93.8%) | 12/13 (92.3%) | 52/52 (100%) |
| `api/src/migrate.ts` | 37/37 (100%) | 8/9 (88.9%) | 7/7 (100%) | 32/32 (100%) |
| `api/src/seed.ts` | 27/27 (100%) | 4/4 (100%) | 6/6 (100%) | 26/26 (100%) |
| Total (summed counters, all 7 files, none missing) | 312/326 (95.7%) | 162/180 (90.0%) | 68/73 (93.2%) | 276/287 (96.2%) |

Before this test-writer's additions, the same command without a filter gave 306/326 statements,
159/180 branches, 68/73 functions and 272/287 lines. migrate.ts:41-42 (failed-migration rollback) and
seed.ts:37-38 (seed rollback) are now covered.

| File and uncovered lines/branch locations | Required behavior or risk | Action/test added or reason left uncovered |
|---|---|---|
| `api/src/app.ts:112` (generic framework 4xx branch) | Assumption #2: framework 4xx keep status, error bad_request | Tests added (TW-1, TW-2). The branch is not reached because of these two bugs; it should be covered once they are fixed |
| `api/src/app.ts` other branch misses (e.g. `e.message ?? ...` fallbacks, `Array.isArray(v)` header branch in resolve) | Defensive fallbacks; duplicate headers | Not material; no test added |
| `api/src/cli.ts:81-85` (`SeedRefused` catch in `runSeed`) | `--reset` refusal | Unreachable from the CLI: the refusal happens before the database is touched (line 67, tested). Library refusal is tested in seed.test.ts |
| `api/src/cli.ts:113, 118-122` (entrypoint error/exit path) | CLI exit codes | Runs in child processes (`cli.test.ts` "shortlinks CLI process" tests check exit 1/2), which v8 in-process coverage doesn't instrument. Not a test gap |
| `api/src/db.ts:26` (`setQueryObserver`), observer call | Hook for tbb-signals (section 6) | Out of scope (tbb-signals) |
| `api/src/links.ts:101` (`?? 0`), `links.ts:209` (`?? {zeros}`) | Defensive fallbacks for queries that always return a row | Not reachable with Postgres; no test added |
| `api/src/migrate.ts:42` (`String(err)` branch) | Non-Error rejection from pg | Not material |

## Unable to test

- HEAD on resolve (observation above): not tested because the spec does not define the behavior.
- The "same transaction" rule for resolve is tested by forcing the hit insert to fail (counter rolled
  back) and by 20 concurrent resolves. A crash between statements can't be simulated without fault
  hooks. No follow-up needed.
- Full-set coverage including the two bug tests: not possible until TW-1/TW-2 are fixed (see Coverage).

## Summary

Tests added; production defects were discovered and must be passed to the `fixer` before task completion.
TW-1 and TW-2 (both Low) are failing tests that block `.taskcheck`. Every other acceptance-criterion test
passes.
