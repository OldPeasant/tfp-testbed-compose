# Test Report

Date: 2026-12-08

Task: tbb-api - Short-links API, migrations and baseline seed

Scope: third test pass on the final code after the round 2 fixes. `git diff 3825c708..435a42d12e7989512736d2afd4a071faa87ff443 -- api`
(base `git merge-base HEAD origin/main` = 3825c708 and HEAD 435a42d12e7989512736d2afd4a071faa87ff443
supplied by the parent worker; the diff covers api/src (all 7 files), api/migrations and api/test,
matching the task's `touches`). Focus: the round 2 changes in `api/src/app.ts` described in
`reviews/tbb-api/fixes.md` "Round 2" (CR-4 OPTIONS preflight in onRequest + `invalid_url` mapping only
for POST /api/links; CR-5 405 method list from `app.supportedMethods` incl. TRACE/QUERY; CR-6/TW-3
FST_ERR_MAX_PARAM_LENGTH -> 404 not_found). Plus this pass's uncommitted test changes in
`api/test/api.test.ts`. No uncommitted production changes. (`reviews/tbb-api/review.md` also shows as
modified in the working tree; that is not from this pass.)

Requirements:
- `tasks/tbb-api.md` acceptance criteria and recorded assumptions (notes section)
- `docs/testbed-spec.md` section 2 (line 72: "Unknown paths: 404 not_found. Wrong method on a known
  path: 405 method_not_allowed."; unknown slug -> 404 not_found)
- `reviews/tbb-api/fixes.md` (Round 2), the earlier `reviews/tbb-api/tests.md` (second pass, HEAD 41f50cc)
- `docs/ARCHITECTURE.md` (test and coverage commands), `AGENTS.md`

## Test files changed

- `api/test/api.test.ts` (extended)

No existing test was changed, weakened, skipped or removed.

## Tests added or updated

Count: 68 test cases (api.test.ts went from 152 to 220; `npm test -w api` from 213 to 281)

Check of the fixer's round 2 tests: CR-4 has 3 OPTIONS-with-bad-body tests, CR-5 has 5 TRACE/QUERY
tests, CR-6 is covered by the 3 earlier TW-3 tests (now passing). Gaps closed in this pass:

- CR-4 `invalid_url` limited to POST /api/links (by route pattern): POST /api/links with
  `application/xml`, `text/plain`, an empty JSON body, and malformed JSON with a query string
  (`/api/links?src=test`) still answer 400 invalid_url and create nothing (4 tests). Note: Fastify 5
  parses no body for GET/HEAD/TRACE, and every other body-carrying method on a known path is answered
  in onRequest (405 or preflight), so the non-create body-error branch has no reachable route today.
- CR-4 preflight in onRequest: OPTIONS with a malformed JSON body on each of the 8 known paths answers
  204 with exact `Access-Control-Allow-Methods`, `Allow`, `Access-Control-Allow-Headers`,
  `Access-Control-Max-Age` and Allow-Origin (8 tests); OPTIONS with a body over the size limit is 204,
  not 413; OPTIONS with a valid JSON create body creates nothing.
- CR-5 405 list from `app.supportedMethods`: a guard test that the routed method set is exactly
  GET, HEAD, TRACE, DELETE, OPTIONS, PATCH, PUT, POST, QUERY; and the full matrix of every non-own
  method on every known path (47 tests) -> 405 method_not_allowed with Allow exactly the route's
  methods + HEAD + OPTIONS (also proves no 405 route lists TRACE/QUERY in Allow).
- CR-6 FST_ERR_MAX_PARAM_LENGTH -> 404: 100-character (at the router limit, normal route) and
  101-character (framework error) slugs both 404 on resolve and link; the over-long 404 carries
  Allow-Origin + Expose-Headers for an allowed origin and only `Vary: Origin` for another; the 404
  message names the path without the query string; HEAD with an over-long slug is 404 and records no
  hit; other framework errors (malformed percent-encoding) still keep 400 bad_request.
- Wrong method with an over-long slug (`DELETE /r/<101 a>`) -> 405 (1 test, fails: TW-4).

## Requirement coverage

| Requirement | Tests | Command | Result |
|---|---|---|---|
| AC1: migration creates `links`/`hits` exactly as section 3; `shortlinks migrate` applies it | seed.test.ts `migrate > *`, `migrate: failures and concurrency > *`, cli.test.ts | `npm test -w api` | Pass |
| AC2: POST /api/links (201, Location, invalid_url incl. non-object bodies, invalid_slug, reserved `seed-`, slug_taken, generated slug + retry) | api.test.ts `POST /api/links > *` (incl. 4 new "POST with ... is still 400 invalid_url"); slug-retry.test.ts | `npm test -w api` | Pass |
| AC2: GET /api/links paging | api.test.ts `GET /api/links > *` | `npm test -w api` | Pass |
| AC2: GET /api/links/{slug}, /stats, /api/stats | api.test.ts corresponding describes | `npm test -w api` | Pass |
| AC2: resolve 302 + Location, hit in one transaction, unknown slug not recorded | api.test.ts `GET /r/{slug} (resolve) > *` | `npm test -w api` | Pass |
| AC2: unknown slug -> 404 not_found, also over the router's 100-character limit (CR-6) | api.test.ts `error handling > an over-long (101-character) slug on ... is 404 not_found` (3), `a 100-character slug ... and a 101-character one both answer 404`, `an over-long slug 404 carries the CORS headers ...`, `... message names the path without the query string`, `HEAD with an over-long slug is 404 and records nothing` | `npm test -w api` | Pass |
| AC2: /healthz, /readyz, /version | api.test.ts `health, readiness, version > *`; seed.test.ts | `npm test -w api` | Pass |
| AC2: unknown path 404, wrong method on a known path 405 (CR-3 before body parsing, CR-5 TRACE/QUERY) | api.test.ts `unknown paths and wrong methods > *` (incl. new 47-case method matrix and routed-method guard) | `npm test -w api` | Pass |
| AC2: wrong method on a known path 405 whatever the slug, also an over-long one | api.test.ts `unknown paths and wrong methods > wrong method with an over-long (101-character) slug is 405, like any unknown slug` | `npm test -w api` | Fail (TW-4) |
| AC2: CORS incl. preflight answered before body parsing (CR-4) | api.test.ts `CORS > *` (incl. 8 new per-path preflight tests, size-limit and no-write tests); config.test.ts | `npm test -w api` | Pass |
| Section 2 error body + assumption #2 (framework 4xx keep status, `bad_request`) | api.test.ts `error handling > *` (incl. new "other framework errors are not turned into 404") | `npm test -w api` | Pass |
| AC3: `seed --if-empty` / `--reset`, 50 / 12750 / top, `--reset` exits 2 unless APP_ENV=dev | seed.test.ts, cli.test.ts | `npm test -w api` | Pass |
| AC4: `sh .taskcheck` passes | whole check | `sh .taskcheck` | Fail: npm ci, lint, typecheck pass; api tests fail only on the TW-4 test (280/281); web 80/80 pass |

## Focused test execution

Command:

`npm test -w api -- test/api.test.ts`

Result:

Fail: 220 tests, 219 passed, 1 failed (TW-4). All round 2 fixer tests and the other new tests pass.

## Full test execution

Command:

`npm test -w api`

Result:

Fail: 7 files, 281 tests, 280 passed, 1 failed (TW-4 only).

## .taskcheck

Result:

Fail. `sh .taskcheck`: board check ok, `npm ci` ok, lint ok, typecheck ok; api tests 280/281 (only
the TW-4 test fails); web tests 5 files, 80/80 pass. Exit code 1.

## Bugs found

### Wrong method with an over-long slug answers 404 instead of 405

Finding ID:

`TW-4`

Test:

`api.test.ts > unknown paths and wrong methods > wrong method with an over-long (101-character) slug is 405, like any unknown slug`

Production source:

`api/src/app.ts:93-99` (`frameworkErrors`: FST_ERR_MAX_PARAM_LENGTH -> 404 not_found for every method)

Requirement:

testbed-spec section 2, line 72: "Wrong method on a known path: 405 method_not_allowed." The path
`/r/{slug}` is known whatever the slug; the existing test `wrong method on a known path is 405 even
for a slug that does not exist` establishes that the 405 does not depend on the slug. The CR-6 fix
treats an over-long slug as "just an unknown slug", so the method rule should still apply to it.

Expected behavior:

`DELETE /r/aaaa...(101 a)` answers `405 {"error": "method_not_allowed", ...}` with
`Allow: GET, HEAD, OPTIONS`, like `DELETE /r/does-not-exist`.

Actual behavior:

`404 {"error": "not_found", ...}`: Fastify raises FST_ERR_MAX_PARAM_LENGTH before routing, so the
405 route never runs and `frameworkErrors` answers 404 for any method. The same root cause makes
`OPTIONS /r/<101 a>` (a preflight) answer 404 instead of 204 (observed in reasoning from the code path,
no separate test added since it shares the cause). Before the CR-6 fix this was 414 bad_request, so
it is not a regression from 405. Possible fixes (parent/fixer to decide): raise `maxParamLength` well
above any realistic URL length so routing runs normally and the route answers 404/405/204, or make
`frameworkErrors` answer by method for a known path pattern. If the parent decides a 404 is acceptable
here, record an assumption instead; don't change the test to match the code without that decision.

Severity:

Low

Fix required:

`Yes — production code must be fixed by the parent worker / fixer.`

### Earlier findings

TW-1, TW-2 (first pass) and TW-3 (second pass) are fixed: their tests pass on 435a42d.

## Coverage

Status: verified for the passing test set; the single failing TW-4 test was excluded by name in the
coverage run (vitest writes no coverage report when a test fails: the plain `npm run coverage -w api`
exited 1 and produced no `api/coverage/` directory). A diagnostic run with
`--coverage.reportOnFailure` (CLI flag, config unchanged) gave identical counters.

Metric: whole-file coverage of task-changed production files.
Changed-line coverage: not measured. The tooling has no changed-line mode. All 7 files in api/src are
added or materially changed by the task (config.ts, db.ts, links.ts, migrate.ts, seed.ts are new), so
whole-file equals changed-file coverage for the new files.

Evidence:
- Task id, immutable base, measured HEAD, and task-owned commits/file-scope source: tbb-api; base
  3825c708 (`git merge-base HEAD origin/main`, from the parent); HEAD
  435a42d12e7989512736d2afd4a071faa87ff443; scope `git diff 3825c708..HEAD -- api` from the parent,
  checked against `git diff --stat` and the task's `touches`.
- Source/test snapshot identifier (including uncommitted inputs): production = HEAD 435a42d, no
  uncommitted production changes (git blob api/src/app.ts 214240df09e7d273190d0512cc0ac3565a0fb819,
  cli.ts 95766729ca68, config.ts e73e91ce7a23, db.ts 968287ed0873, links.ts 3135a7279bd8, migrate.ts
  e6caa9a25082, seed.ts feb15b189b5a). Only uncommitted test input: api/test/api.test.ts git blob
  1b704cea15cc0d3a7e1745dc99aa2caeeb4eff16. Other test files unchanged from HEAD.
- Exact included files; renamed/deleted/excluded files and reasons: api/src/app.ts, cli.ts,
  config.ts, db.ts, links.ts, migrate.ts, seed.ts (all measured; the summary total sums exactly these
  7). api/migrations/001_links_hits.sql can't be instrumented (SQL); the schema test checks it. Test
  files excluded. No renames or deletions.
- Provider/version, command, working directory, and test selection: @vitest/coverage-v8 5.1.2 with
  vitest 5.1.2; `npm run coverage -w api -- -t '^(?!.*like any unknown slug).*$'` from the repo root
  (vitest runs in api/); 7 test files, 280 tests run, 1 skipped by the name filter (TW-4).
- Run start/completion time and exit status: start 2026-12-08 09:21:18 (local), duration 2.35 s;
  exit 0 (7 files passed, 280 passed, 1 skipped).
- Generated report paths and report hashes/run identifier: api/coverage/coverage-summary.json git blob
  f8b62a708cb175cfd1e006bd50e47e63d4835f59; api/coverage/index.html, api/coverage/app.ts.html.
  Vitest cleans the reports directory before a run (default `coverage.clean`).
- Evidence outputs are fresh and inputs stayed unchanged: yes; the blob hashes of all src files and
  api.test.ts taken after the run match the ones taken before it.
- Final run after latest test additions and production fixes: yes for the code at 435a42d and these
  tests. If TW-4 is fixed, coverage must be measured again.

Values below use covered/total (percentage); zero-denominator or unsupported metrics are N/A.

| Changed file | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| `api/src/app.ts` | 133/135 (98.5%) | 81/87 (93.1%) | 29/31 (93.5%) | 113/115 (98.3%) |
| `api/src/cli.ts` | 55/65 (84.6%) | 34/40 (85.0%) | 11/13 (84.6%) | 52/61 (85.2%) |
| `api/src/config.ts` | 5/5 (100%) | 19/19 (100%) | 4/4 (100%) | 4/4 (100%) |
| `api/src/db.ts` | 9/11 (81.8%) | 1/1 (100%) | 3/5 (60.0%) | 8/9 (88.9%) |
| `api/src/links.ts` | 58/59 (98.3%) | 30/32 (93.8%) | 12/13 (92.3%) | 52/52 (100%) |
| `api/src/migrate.ts` | 37/37 (100%) | 8/9 (88.9%) | 7/7 (100%) | 32/32 (100%) |
| `api/src/seed.ts` | 27/27 (100%) | 4/4 (100%) | 6/6 (100%) | 26/26 (100%) |
| Total (summed counters, all 7 files, none missing) | 324/339 (95.6%) | 177/192 (92.2%) | 72/79 (91.1%) | 287/299 (96.0%) |

Second pass (HEAD 41f50cc) for comparison: app.ts 128/129 statements, 76/82 branches; total branches
172/187. The new FST_ERR_MAX_PARAM_LENGTH branch (app.ts:95-98) and the `isCreate` condition are covered.

| File and uncovered lines/branch locations | Required behavior or risk | Action/test added or reason left uncovered |
|---|---|---|
| `api/src/app.ts:162, 177` (405 and OPTIONS route handler `throw`) | Safeguards; the 405 and the preflight are answered in onRequest | Unreachable by design; the 405 matrix and the preflight tests prove onRequest answers. Not material |
| `api/src/app.ts:153` (`methods.includes("GET")` false branch) | A route without GET | Every route in `ROUTES` has GET; not reachable |
| `api/src/app.ts:88` (`?? loadConfig()`), `:100` (fallback 400 for a non-4xx framework error), `:140`/`:143` (`e.message ?? ...` fallbacks), `:264` (`Array.isArray(v)` for repeated headers) | Defensive fallbacks | Not material; no test added |
| `api/src/cli.ts:81-85, 113, 118-122` | CLI refusal/exit paths | Unchanged from earlier passes: exit paths run in child processes (cli.test.ts) that v8 in-process coverage doesn't instrument |
| `api/src/db.ts:26` (`setQueryObserver`) | Hook for tbb-signals | Out of scope (tbb-signals) |
| `api/src/links.ts:101, 209` (`??` fallbacks) | Queries that always return a row | Not reachable with Postgres |
| `api/src/migrate.ts:42` (`String(err)` branch) | Non-Error rejection | Not material |

## Unable to test

- The body-error branch for non-create routes (`isCreate` false with a body-parse error, falling
  through to `bad_request`): no route reaches the body parser except POST /api/links (GET/HEAD/TRACE
  bodies are not parsed by Fastify 5; other methods are answered in onRequest). No follow-up needed.
- HEAD on resolve: still recorded as an assumption (HEAD behaves like GET), not a contract requirement.
- A crash between the two statements of resolve can't be simulated without fault hooks (tbb-faults);
  the one-transaction rule is tested by a forced insert failure and concurrent resolves.
- Coverage including the TW-4 test: not possible as a passing run until TW-4 is fixed (or decided).

## Summary

Tests added; production defects were discovered and must be passed to the `fixer` before task completion.
The round 2 fixes (CR-4, CR-5, CR-6/TW-3) are tested and pass, including the gaps added in this pass
(per-path preflight headers, full 405 method matrix, invalid_url still applied on POST /api/links,
over-long slug 404 with CORS and boundary). TW-4 (Low: a wrong method with an over-long slug answers
404 instead of 405) has 1 failing test that blocks `.taskcheck`.
