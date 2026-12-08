# Test Report

Date: 2026-12-08

Task: tbb-api - Short-links API, migrations and baseline seed

Scope: fourth (final) test pass on HEAD cc3cf9be9d9470768eed4bac06a144b64f7439fe, base
d33e1a6fbd33061521ab512897ea674865579b14 (`git merge-base HEAD origin/main`, supplied by the parent).
Task diff `git diff d33e1a6f..HEAD -- api`: api/src (all 7 files), api/migrations, api/test, matching
the task's `touches`. Since the third pass (435a42d) the only production change is "Round 3" in
`reviews/tbb-api/fixes.md` (commit cc3cf9b): `api/src/app.ts` sets the Fastify option
`maxParamLength: 16384` (CR-7 / TW-4) and keeps the FST_ERR_MAX_PARAM_LENGTH -> 404 mapping in
`frameworkErrors` as a fallback. Also in scope: this pass's uncommitted test additions in
`api/test/api.test.ts`. No uncommitted production changes. `reviews/tbb-api/review.md` also shows as
modified in the working tree. This pass did not change it.

Requirements:
- `tasks/tbb-api.md` acceptance criteria and recorded assumptions
- `docs/testbed-spec.md` section 2 (unknown slug -> 404 not_found; "Wrong method on a known path: 405
  method_not_allowed.")
- `reviews/tbb-api/fixes.md` (Round 3), the third-pass `reviews/tbb-api/tests.md` (HEAD 435a42d)
- `docs/ARCHITECTURE.md` (test and coverage commands), `AGENTS.md`

## Test files changed

- `api/test/api.test.ts` (extended)

No existing test was changed, weakened, skipped or removed in this pass.

## Tests added or updated

Count: 5 test cases (api.test.ts went from 224 to 229, `npm test -w api` from 285 to 290)

Checking the fixer's round 3 tests: the TW-4 test (`DELETE /r/<101 a>` -> 405) is unchanged and now
passes. The 3 new OPTIONS preflight cases with an over-long slug and the new 16385-character fallback
test pass. The adapted message test ("an over-long slug 404 message names the slug without the query
string") is not weaker: the path assertion moved to the fallback test, and the routed message is now
asserted exactly in this pass's boundary test.

Gaps closed in this pass:

- TW-4 on the other slug routes: `PUT /api/links/<101 a>`, `DELETE /api/links/<101 a>/stats` and
  `POST /r/<101 a>` -> 405 method_not_allowed with exactly `Allow: GET, HEAD, OPTIONS` (3 cases).
- maxParamLength boundary: a slug of exactly 16384 characters is routed (GET -> 404 with the route's
  own message `no link <slug>`, DELETE -> 405). A 16385-character slug reaches the fallback (message
  exactly `no route for GET /r/<slug>`) (1 test). This shows that the limit is 16384 and that both
  branches are reachable.
- The assumption behind the fix, run over a real socket (listening app with port 0 and a raw TCP
  request, not inject): a 4000-character slug answers `HTTP/1.1 404 Not Found` with the route's
  `not_found` body. A request line with a 16400-character slug is rejected by Node with a 4xx status
  before routing: not 404 and no `no route for` fallback message (1 test). This closes the round 3
  "Not run: raw-socket probe" item in fixes.md.

## Requirement coverage

| Requirement | Tests | Command | Result |
|---|---|---|---|
| AC1: migration creates `links`/`hits` exactly as section 3; `shortlinks migrate` applies it | seed.test.ts `migrate > *`, `migrate: failures and concurrency > *`, cli.test.ts | `npm test -w api` | Pass |
| AC2: POST /api/links (201, Location, invalid_url, invalid_slug, reserved `seed-`, slug_taken, generated slug + retry) | api.test.ts `POST /api/links > *`; slug-retry.test.ts | `npm test -w api` | Pass |
| AC2: GET /api/links paging; GET /api/links/{slug}, /stats, /api/stats | api.test.ts corresponding describes | `npm test -w api` | Pass |
| AC2: resolve 302 + Location, hit in one transaction, unknown slug not recorded | api.test.ts `GET /r/{slug} (resolve) > *` | `npm test -w api` | Pass |
| AC2: unknown slug -> 404 not_found, any length (TW-3, CR-7) | api.test.ts `error handling > an over-long (101-character) slug on ... is 404 not_found` (3), `a 100-character slug ... both answer 404`, CORS on the 404, message without query string, HEAD records nothing, `a slug over maxParamLength (16385 ...)`, new `a slug of exactly maxParamLength (16384) is routed; 16385 uses the fallback`, new `over real HTTP a 4000-character slug is 404 ...` | `npm test -w api` | Pass |
| AC2: wrong method on a known path 405, also with an over-long slug (TW-4, CR-7) | api.test.ts `unknown paths and wrong methods > wrong method with an over-long (101-character) slug is 405, like any unknown slug`, new `%s %s (over-long slug) is 405 with Allow GET, HEAD, OPTIONS` (3), 405 matrix (47) | `npm test -w api` | Pass |
| AC2: CORS incl. preflight before body parsing (CR-4), also with an over-long slug (CR-7) | api.test.ts `CORS > *` incl. `OPTIONS %s (over-long slug) is the 204 preflight (CR-7)` (3) | `npm test -w api` | Pass |
| AC2: /healthz, /readyz, /version | api.test.ts `health, readiness, version > *`; seed.test.ts | `npm test -w api` | Pass |
| Section 2 error body + framework 4xx keep status with `bad_request` | api.test.ts `error handling > *` | `npm test -w api` | Pass |
| AC3: `seed --if-empty` / `--reset`, 50 / 12750 / top, `--reset` exits 2 unless APP_ENV=dev | seed.test.ts, cli.test.ts | `npm test -w api` | Pass |
| AC4: `sh .taskcheck` passes | whole check | `sh .taskcheck` | Pass ("check: ok"; api 290/290, web 80/80) |

## Focused test execution

Command:

`npm test -w api -- test/api.test.ts`

Result:

Pass: 1 file, 229/229 tests.

## Full test execution

Command:

`npm test -w api`

Result:

Pass: 7 files, 290/290 tests.

## .taskcheck

Result:

Pass. `sh .taskcheck` ended with "check: ok": api 7 files 290/290, web 5 files 80/80. Lint and
typecheck are part of the check and passed.

## Bugs found

No new failing tests. One low-severity finding, which has no failing test because it does not violate
an acceptance criterion:

### Top-level `maxParamLength` emits a Fastify deprecation warning on every buildApp

Finding ID:

`TW-5`

Test:

None failing. Observed in the output of every test run above: each `buildApp()` writes
`[FSTDEP022] FastifyWarning: The router options for maxParamLength property access is deprecated.
Please use "options.routerOptions" instead ... will be removed in fastify@6.` to stderr. This
includes the serve process that cli.test.ts starts.

Production source:

`api/src/app.ts:96` (`maxParamLength: 16384` as a top-level Fastify option; fastify 5.12.8
`lib/route.js` `buildRouterOptions` warns for any top-level router key)

Requirement:

Maintainability, not a contract requirement: the setting is deprecated and will be removed in
fastify@6. If it is silently ignored after an upgrade, TW-4 comes back (the TW-4 tests would catch
that). Each process start also writes a non-JSON warning line to stderr.

Expected behavior:

No deprecation warning, e.g. `routerOptions: { maxParamLength: 16384 }`, which fastify 5.12.8
supports (`fastify.d.ts` `routerOptions`).

Actual behavior:

The FSTDEP022 warning is printed once per `buildApp()`. Behavior is otherwise correct.

Severity:

Low

Fix required:

`Yes — production code must be fixed by the parent worker / fixer.` (Low. The parent decides whether
it belongs in this task. The existing tests cover the behavior if the option is moved.)

### Earlier findings

- TW-1, TW-2 (first pass) and TW-3 (second pass): fixed; their tests pass on cc3cf9b.
- TW-4 (third pass, wrong method with an over-long slug answered 404): fixed by round 3
  (`maxParamLength: 16384`). Its test `wrong method with an over-long (101-character) slug is 405, like
  any unknown slug` passes unchanged. This pass adds 3 more passing cases on the other slug routes.

## Coverage

Status: verified (the full api suite passed, exit 0, and a fresh report was written).

Metric: whole-file coverage of task-changed production files.
Changed-line coverage: not measured. The tooling has no changed-line mode. All 7 api/src files are
added or materially changed by the task, so whole-file coverage is task-file coverage.

Evidence:
- Task id, immutable base, measured HEAD, and task-owned commits/file-scope source: tbb-api; base
  d33e1a6fbd33061521ab512897ea674865579b14 (from the parent); HEAD
  cc3cf9be9d9470768eed4bac06a144b64f7439fe; scope `git diff d33e1a6f..HEAD -- api`, checked
  against `git diff --stat` (8 task commits, 29ff310..cc3cf9b).
- Source/test snapshot identifier (including uncommitted inputs): production = HEAD cc3cf9b, no
  uncommitted production changes (git blobs: app.ts 8dcdbbce2aa0e622c12f981f61d72c03bf7c8702, cli.ts
  95766729ca68, config.ts e73e91ce7a23, db.ts 968287ed0873, links.ts 3135a7279bd8, migrate.ts
  e6caa9a25082, seed.ts feb15b189b5a). The only uncommitted test input is api/test/api.test.ts, git
  blob e6b939894f11e34122fe2eaddbe6eb153a13477f. The other test files match HEAD.
- Exact included files; renamed/deleted/excluded files and reasons: api/src/app.ts, cli.ts, config.ts,
  db.ts, links.ts, migrate.ts, seed.ts. All 7 are measured, and the summary total sums exactly these
  files. api/migrations/001_links_hits.sql is SQL and cannot be instrumented; the schema tests check
  it. Test files are excluded. No renames or deletions.
- Provider/version, command, working directory, and test selection: @vitest/coverage-v8 5.1.2 with
  vitest 5.1.2; `npm run coverage -w api` run from the repo root (vitest runs in api/); all 7 test
  files, 290 tests, no filter.
- Run start/completion time and exit status: start 2026-12-08 09:25:48 (local), duration 2.42 s,
  report written 09:25:50; exit 0 (290 passed).
- Generated report paths and report hashes/run identifier: api/coverage/coverage-summary.json (git
  blob f8b62a708cb175cfd1e006bd50e47e63d4835f59, mtime 2026-12-08 09:25:50), api/coverage/index.html.
  Vitest cleans the reports directory before each run. The summary bytes are identical to the third
  pass because the counters are identical (see below). The mtime shows that this run rewrote the file.
- Evidence outputs are fresh and inputs stayed unchanged: yes. The blob hashes of app.ts and
  api.test.ts after the run match the hashes taken before it.
- Final run after latest test additions and production fixes: yes (HEAD cc3cf9b plus this pass's
  tests). If TW-5 is fixed, coverage must be measured again.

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

The round 3 change adds only an object property, so it adds no statements or branches. The
FST_ERR_MAX_PARAM_LENGTH fallback branch (app.ts:100-104) is still covered, now by the 16385-character
inject tests.

| File and uncovered lines/branch locations | Required behavior or risk | Action/test added or reason left uncovered |
|---|---|---|
| `api/src/app.ts:168, 183` (405 and OPTIONS route handler `throw`) | Safeguards; onRequest answers 405 and the preflight | Unreachable by design. The 405 matrix and the preflight tests show that onRequest answers. Not material |
| `api/src/app.ts` remaining branches (`?? loadConfig()`, fallback 400 for a non-4xx framework error, `e.message ?? ...` fallbacks, `methods.includes("GET")` false, `Array.isArray(v)` for repeated headers) | Defensive fallbacks | Not material, as in the third pass; no test added |
| `api/src/cli.ts:81-85, 113, 118-122` | CLI refusal and exit paths | These run in child processes (cli.test.ts), which in-process v8 coverage does not instrument |
| `api/src/db.ts:26` (`setQueryObserver`) | Hook for tbb-signals | Out of scope (tbb-signals) |
| `api/src/links.ts:101, 209` (`??` fallbacks) | Queries that always return a row | Not reachable with Postgres |
| `api/src/migrate.ts:42` (`String(err)` branch) | Non-Error rejection | Not material |

## Unable to test

- Node rejecting an over-size request line is tested only with Node's default `maxHeaderSize`. A
  process started with a raised `--max-http-header-size` would reach the fallback (still 404). No
  follow-up needed.
- The body-error branch for non-create routes: no route parses a body other than POST /api/links (same
  as the third pass). No follow-up needed.
- HEAD on resolve: still an assumption (HEAD behaves like GET), not a contract requirement.
- A crash between the two statements of resolve can't be simulated without fault hooks (tbb-faults).

## Summary

Tests added and all validation passed. The round 3 fix (CR-7 / TW-4) is tested: the TW-4 test passes,
and this pass adds 405 cases on the other slug routes, the 16384/16385 boundary and a real-socket check
of the parser-limit assumption. `npm test -w api` 290/290, `sh .taskcheck` passes, and coverage was
measured fresh. One Low finding, TW-5 (FSTDEP022 deprecation warning for the top-level
`maxParamLength`), is reported for the parent to decide. No failing test blocks completion.
