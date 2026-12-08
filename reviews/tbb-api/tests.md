# Test Report

Date: 2026-12-08

Task: tbb-api - Short-links API, migrations and baseline seed

Scope: second test pass on the final code after fixes. `git diff cc0e80a3113c2f228a5c7132ddecf302741eb36f..41f50ccf4d163b6c3034e0a66f57b5d803a3d879 -- api`
(base and HEAD supplied by the parent worker; task commits 674fe0e, db2cc03, 6c0a0d1, 41f50cc on
main; the diff matches the task's `touches` api/src, api/migrations, api/test). Focus: the fixes in
`api/src/app.ts` described in `reviews/tbb-api/fixes.md` (CR-1 `locationFor`, CR-2/TW-1 error
mapping, CR-3 405 before body parsing, TW-2 `frameworkErrors` + `applyCors`). Plus this pass's
uncommitted test changes in `api/test/api.test.ts`. No uncommitted production changes.

Requirements:
- `tasks/tbb-api.md` acceptance criteria and recorded assumptions (notes section)
- `docs/testbed-spec.md` section 2 (and 3-4 via the existing tests)
- `reviews/tbb-api/fixes.md`, the earlier `reviews/tbb-api/tests.md` (first pass, HEAD ba25cb5)
- `docs/ARCHITECTURE.md` (test and coverage commands), `AGENTS.md`

## Test files changed

- `api/test/api.test.ts` (extended)

No existing test was changed, weakened, skipped or removed.

## Tests added or updated

Count: 11 test cases (vitest count went from 194 to 205)

Check of the fixer's tests: each fix already has direct tests (CR-1: non-ASCII, tab, CR/LF, space
URLs; CR-2/TW-1: 413 and invalid content length; CR-3: PUT/PATCH/DELETE with malformed JSON; TW-2:
malformed percent-encoding with and without CORS). Gaps closed in this pass:

- CR-1 `locationFor`: internationalized host is sent as punycode while the stored url is unchanged;
  a DEL (0x7f) character is percent-encoded; a printable-ASCII URL with upper-case scheme/host, dot
  segments, quotes and a fragment is sent byte-for-byte unchanged (the fix must not normalize it).
- CR-3 405 in onRequest: a wrong method with an unsupported content type answers 405 (not 400
  invalid_url); a wrong method with a body over the size limit answers 405 (not 413); a wrong method
  with a valid JSON body creates nothing; Allow lists exactly the route methods + HEAD + OPTIONS.
- TW-2 `frameworkErrors` + `applyCors`: a disallowed origin gets no Allow-Origin but still `Vary: Origin`.
- `frameworkErrors` for FST_ERR_MAX_PARAM_LENGTH: an over-long slug (101 characters) on
  `/r/{slug}`, `/api/links/{slug}` and `/api/links/{slug}/stats` (3 tests, fail: TW-3).

## Requirement coverage

| Requirement | Tests | Command | Result |
|---|---|---|---|
| AC1: migration creates `links`/`hits` exactly as section 3; `shortlinks migrate` applies it | seed.test.ts `migrate > *`, `migrate: failures and concurrency > *`, cli.test.ts | `npm test -w api` | Pass |
| AC2: POST /api/links (201, Location, invalid_url, invalid_slug, reserved `seed-`, slug_taken, generated slug + retry) | api.test.ts `POST /api/links > *`; slug-retry.test.ts | `npm test -w api` | Pass |
| AC2: GET /api/links paging | api.test.ts `GET /api/links > *` | `npm test -w api` | Pass |
| AC2: GET /api/links/{slug}, /stats, /api/stats | api.test.ts corresponding describes | `npm test -w api` | Pass |
| AC2: resolve 302 + Location (incl. CR-1 header-safe Location), hit in one transaction, unknown slug not recorded | api.test.ts `GET /r/{slug} (resolve) > *` (incl. new IDN, DEL, unchanged-ASCII tests) | `npm test -w api` | Pass |
| AC2: unknown slug -> 404 not_found, also for a slug over the router's 100-character parameter limit | api.test.ts `error handling > an over-long (101-character) slug on resolve / link / link stats is 404 not_found` | `npm test -w api` | Fail (TW-3) |
| AC2: /healthz, /readyz, /version | api.test.ts `health, readiness, version > *`; seed.test.ts | `npm test -w api` | Pass |
| AC2: unknown path 404, wrong method 405 (CR-3: before body parsing) | api.test.ts `unknown paths and wrong methods > *` (incl. new media-type, size-limit, no-write, exact Allow tests) | `npm test -w api` | Pass |
| AC2: CORS (incl. framework errors, TW-2) | api.test.ts `CORS > *`, `error handling > a framework 4xx for a malformed URL ...` (2 tests); config.test.ts | `npm test -w api` | Pass |
| Section 2 error body + assumption #2 (framework 4xx keep status, `bad_request`; body-shape errors `invalid_url`) | api.test.ts `error handling > *` (TW-1/TW-2/CR-2 tests), `POST /api/links` non-object body tests | `npm test -w api` | Pass |
| AC3: `seed --if-empty` / `--reset`, 50 / 12750 / top, `--reset` exits 2 unless APP_ENV=dev | seed.test.ts, cli.test.ts | `npm test -w api` | Pass |
| AC4: `sh .taskcheck` passes | whole check | `sh .taskcheck` | Fail: board, lint, typecheck pass; api tests fail only on the 3 TW-3 tests; web 2/2 pass |

## Focused test execution

Command:

`npm test -w api -- test/api.test.ts`

Result:

Fail: 144 tests, 141 passed, 3 failed (TW-3). All other new tests pass.

## Full test execution

Command:

`npm test -w api`

Result:

Fail: 7 files, 205 tests, 202 passed, 3 failed (TW-3 only).

## .taskcheck

Result:

Fail. `sh .taskcheck` ran in 6.8 s wall time: board check ok, lint ok, typecheck ok; api tests fail
on the 3 TW-3 tests only; web tests pass (2/2). Without the TW-3 tests everything passes (see the
coverage run).

## Bugs found

### Over-long slug answers 414 bad_request instead of 404 not_found

Finding ID:

`TW-3`

Test:

`api.test.ts > error handling > an over-long (101-character) slug on resolve is 404 not_found`
(also `... on link ...`, `... on link stats ...`)

Production source:

`api/src/app.ts:89-97` (`Fastify({...})` uses the default `maxParamLength` of 100; the new
`frameworkErrors` handler turns FST_ERR_MAX_PARAM_LENGTH into its 414 status with `bad_request`)

Requirement:

testbed-spec section 2: `GET /r/{slug}`, `GET /api/links/{slug}` and `GET /api/links/{slug}/stats`
answer `404 not_found` for an unknown slug. A 101-character slug cannot exist (slugs are at most
32 characters), so it is an unknown slug. Project (a) is compared against this contract, and the
fixed error codes do not include a 414.

Expected behavior:

`GET /r/aaaa...(101 a)` answers `404 {"error": "not_found", "message": ...}`, like any other
unknown slug.

Actual behavior:

`414 {"error": "bad_request", "message": ...}` (Fastify's FST_ERR_MAX_PARAM_LENGTH via
`frameworkErrors`). Before the TW-2 fix it was also 414, with Fastify's own body, so this is not a
regression of the fix; the fix made it visible as a contract-shaped but wrong status. Possible
fixes: raise `maxParamLength` (for example to the 2048-character URL bound or higher) so the route
runs and answers 404, or map FST_ERR_MAX_PARAM_LENGTH in `frameworkErrors` to `404 not_found`.
If the parent decides 414 bad_request is intended (assumption #2 reading), record an assumption
instead; don't change the test to match the code without that decision.

Severity:

Low

Fix required:

`Yes — production code must be fixed by the parent worker / fixer.`

### Earlier findings

TW-1 and TW-2 from the first pass are fixed: their tests pass on 41f50cc.

## Coverage

Status: verified for the passing test set; the three failing TW-3 tests were excluded by name in the
coverage run (vitest writes no coverage report when a test fails; `reportOnFailure` was not changed).

Metric: whole-file coverage of task-changed production files.
Changed-line coverage: not measured. The tooling has no changed-line mode. config.ts, db.ts,
links.ts, migrate.ts and seed.ts are new files in the task, so whole-file equals changed-file
coverage for them.

Evidence:
- Task id, immutable base, measured HEAD, and task-owned commits/file-scope source: tbb-api; base
  cc0e80a3113c2f228a5c7132ddecf302741eb36f; HEAD 41f50ccf4d163b6c3034e0a66f57b5d803a3d879; scope from
  the parent (`git diff cc0e80a..HEAD -- api`), checked against `git diff --stat` and the task's `touches`.
- Source/test snapshot identifier (including uncommitted inputs): production = HEAD 41f50cc, no
  uncommitted production changes (api/src/app.ts sha256
  c421801c62c90f4c0d539e954855f11d5e9e8fe3d8ec8495431cfd111d1a3f2f). Only uncommitted input:
  api/test/api.test.ts sha256 6dd19cea7afcc252a36cc8fc989160e381a8bd80b2e2651888e1ba153fa5745b.
  Other test files unchanged from HEAD.
- Exact included files; renamed/deleted/excluded files and reasons: api/src/app.ts, cli.ts,
  config.ts, db.ts, links.ts, migrate.ts, seed.ts (all measured). api/migrations/001_links_hits.sql
  can't be instrumented (SQL); the schema test checks it. Test files excluded. No renames or deletions.
- Provider/version, command, working directory, and test selection: @vitest/coverage-v8 with vitest
  5.1.2; `npm run coverage -w api -- -t '^(?!.*over-long).*$'` from the repo root (vitest runs in
  api/); 7 test files, 202 tests run, 3 skipped by the name filter (TW-3).
- Run start/completion time and exit status: start 2026-12-08 09:15:47 +0100, report written
  09:15:50 +0100; exit 0 (7 files passed, 202 passed, 3 skipped).
- Generated report paths and report hashes/run identifier: api/coverage/coverage-summary.json sha256
  ead10aee86a96aa3b3d6951dc9be850fe4dd7b4bb57467a3fd1090e14cb1018e; api/coverage/index.html.
  Vitest cleans the reports directory before a run (default `coverage.clean`).
- Evidence outputs are fresh and inputs stayed unchanged: yes; file hashes taken after the run match
  the ones taken before it.
- Final run after latest test additions and production fixes: yes for the code at 41f50cc and these
  tests. If TW-3 is fixed, coverage must be measured again.

Values below use covered/total (percentage); zero-denominator or unsupported metrics are N/A.

| Changed file | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| `api/src/app.ts` | 128/129 (99.2%) | 76/82 (92.7%) | 28/29 (96.6%) | 109/110 (99.1%) |
| `api/src/cli.ts` | 55/65 (84.6%) | 34/40 (85.0%) | 11/13 (84.6%) | 52/61 (85.2%) |
| `api/src/config.ts` | 5/5 (100%) | 19/19 (100%) | 4/4 (100%) | 4/4 (100%) |
| `api/src/db.ts` | 9/11 (81.8%) | 1/1 (100%) | 3/5 (60.0%) | 8/9 (88.9%) |
| `api/src/links.ts` | 58/59 (98.3%) | 30/32 (93.8%) | 12/13 (92.3%) | 52/52 (100%) |
| `api/src/migrate.ts` | 37/37 (100%) | 8/9 (88.9%) | 7/7 (100%) | 32/32 (100%) |
| `api/src/seed.ts` | 27/27 (100%) | 4/4 (100%) | 6/6 (100%) | 26/26 (100%) |
| Total (summed counters, all 7 files, none missing) | 319/333 (95.8%) | 172/187 (92.0%) | 71/77 (92.2%) | 283/294 (96.3%) |

First pass (HEAD ba25cb5) for comparison: app.ts 121/122 statements, 66/75 branches; total branches
162/180. The fixed error-mapping branch (first pass: app.ts:112, not reached) is now covered.

| File and uncovered lines/branch locations | Required behavior or risk | Action/test added or reason left uncovered |
|---|---|---|
| `api/src/app.ts:155` (405 route handler `throw`) | Safeguard; the 405 answer comes from onRequest | Unreachable by design; the 405 tests prove onRequest answers. Not material |
| `api/src/app.ts` remaining branch misses (`frameworkErrors` fallback status 400 for a non-4xx error, `e.message ?? ...` fallbacks, `Array.isArray(v)` in resolve headers) | Defensive fallbacks | Not material; no test added. FST_ERR_MAX_PARAM_LENGTH (414) reaches `frameworkErrors` only in the excluded TW-3 tests |
| `api/src/cli.ts:81-85, 113, 118-122` | CLI refusal/exit paths | Unchanged from the first pass: refusal is tested before the database is touched; exit paths run in child processes (cli.test.ts) that v8 in-process coverage doesn't instrument |
| `api/src/db.ts:26` (`setQueryObserver`) | Hook for tbb-signals | Out of scope (tbb-signals) |
| `api/src/links.ts:101, 209` (`??` fallbacks) | Queries that always return a row | Not reachable with Postgres |
| `api/src/migrate.ts:42` (`String(err)` branch) | Non-Error rejection | Not material |

## Unable to test

- HEAD on resolve: still not tested as a requirement; recorded as assumption (HEAD behaves like GET).
- A crash between the two statements of resolve can't be simulated without fault hooks (tbb-faults);
  the one-transaction rule is tested by a forced insert failure and concurrent resolves.
- Coverage including the TW-3 tests: not possible until TW-3 is fixed (vitest writes no report on failure).

## Summary

Tests added; production defects were discovered and must be passed to the `fixer` before task completion.
The CR-1, CR-2/TW-1, CR-3 and TW-2 fixes are tested and pass, including the gaps added in this pass.
TW-3 (Low, over-long slug answers 414 bad_request instead of 404 not_found) has 3 failing tests that
block `.taskcheck`.
