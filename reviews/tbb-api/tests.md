# Test Report

Date: 2026-12-08

Task: tbb-api - Short-links API, migrations and baseline seed

Scope: fifth (final) test pass on HEAD b893e99bf9bb44e82b06af0600a76fdf4f97129c, base
ca0aa372fcaa2967727cfab4cf50ad3f90fab6d1 (`git merge-base HEAD origin/main`, supplied by the parent;
the fourth pass used base d33e1a6, before main moved). Task diff `git diff ca0aa372..HEAD`:
api/src (all 7 files), api/migrations, api/test and reviews/tbb-api, matching the task's `touches`
(12 task commits, a118ea1..b893e99). Since the fourth pass (HEAD cc3cf9b) the only production change
is "Round 4" in `reviews/tbb-api/fixes.md` (commit ddeb676, CR-8 / TW-5): `api/src/app.ts` passes
`routerOptions: { maxParamLength: 16384 }` instead of the deprecated top-level `maxParamLength`. The
only test change since then is commit b893e99 (one test in `api/test/cli.test.ts`). The working tree
was clean at the start of this pass; this pass changed only this report.

Requirements:
- `tasks/tbb-api.md` acceptance criteria and recorded assumptions
- `docs/testbed-spec.md` section 2 (unknown slug -> 404 not_found; wrong method on a known path -> 405
  method_not_allowed)
- `reviews/tbb-api/fixes.md` (Round 4), the fourth-pass `reviews/tbb-api/tests.md` (HEAD cc3cf9b)
- `docs/ARCHITECTURE.md` (test and coverage commands), `docs/QUALITY.md`, `AGENTS.md`

## Test files changed

- None in this pass. Checked: `api/test/cli.test.ts` (test added in commit b893e99 by the earlier,
  interrupted part of this pass).

No existing test was changed, weakened, skipped or removed.

## Tests added or updated

Count: 0 in this pass (1 in commit b893e99, already committed; `npm test -w api` went from 290 to 291).

Check of the round 4 change and its test:

- `serve starts without a Fastify deprecation or other process warning on stderr` (cli.test.ts) starts
  `shortlinks serve` in a fresh process (Fastify warns only once per process), sends
  `DELETE /r/<101 w>` and expects 405 with `Allow: GET, HEAD, OPTIONS`, then expects exit 0 and no
  `FSTDEP|FastifyWarning|DeprecationWarning|Warning:` on stderr. It passes.
- It detects both ways the fix could regress. (1) Moving the option back to the top level: a scratch
  `node -e` run against the installed fastify (no repo change) shows that `fastify({ maxParamLength })`
  prints `(node:...) [FSTDEP022] FastifyWarning: ...` to stderr and `fastify({ routerOptions: {
  maxParamLength } })` prints nothing, so the regex would match. (2) The option being ignored (e.g. a
  misspelled key): the default limit of 100 would send the 101-character slug to the fallback 404, so
  the 405 assertion would fail.
- The limit value itself is still pinned in-process by the fourth-pass tests, which pass unchanged on
  the new option form: `a slug of exactly maxParamLength (16384) is routed; 16385 uses the fallback`,
  `a slug over maxParamLength (16385 characters, inject only) is still 404 not_found with CORS`, the
  TW-4 405 cases and the real-socket test.
- The whole `npm test -w api` output no longer contains `FSTDEP` (it did once per `buildApp()` in the
  fourth pass).

No real gap remains for this change, so no test was added.

## Requirement coverage

| Requirement | Tests | Command | Result |
|---|---|---|---|
| AC1: migration creates `links`/`hits` exactly as section 3; `shortlinks migrate` applies it | seed.test.ts `migrate > *`, `migrate: failures and concurrency > *`, cli.test.ts | `npm test -w api` | Pass |
| AC2: POST /api/links (201, Location, invalid_url, invalid_slug, reserved `seed-`, slug_taken, generated slug + retry) | api.test.ts `POST /api/links > *`; slug-retry.test.ts | `npm test -w api` | Pass |
| AC2: GET /api/links paging; GET /api/links/{slug}, /stats, /api/stats | api.test.ts corresponding describes | `npm test -w api` | Pass |
| AC2: resolve 302 + Location, hit in one transaction, unknown slug not recorded | api.test.ts `GET /r/{slug} (resolve) > *` | `npm test -w api` | Pass |
| AC2: unknown slug -> 404 not_found, any length (TW-3, CR-7) | api.test.ts `error handling > an over-long (101-character) slug on ... is 404 not_found` (3), CORS on the 404, message without query string, HEAD records nothing, `a slug over maxParamLength (16385 ...)`, `a slug of exactly maxParamLength (16384) is routed; 16385 uses the fallback`, `over real HTTP a 4000-character slug is 404 ...` | `npm test -w api` | Pass |
| AC2: wrong method on a known path 405, also with an over-long slug (TW-4, CR-7) | api.test.ts `wrong method with an over-long (101-character) slug is 405, like any unknown slug`, `%s %s (over-long slug) is 405 with Allow GET, HEAD, OPTIONS` (3), 405 matrix; cli.test.ts `serve starts without a Fastify deprecation ...` (405 over real HTTP in the serve process) | `npm test -w api` | Pass |
| AC2: CORS incl. preflight before body parsing (CR-4), also with an over-long slug (CR-7) | api.test.ts `CORS > *` incl. `OPTIONS %s (over-long slug) is the 204 preflight (CR-7)` (3) | `npm test -w api` | Pass |
| AC2: /healthz, /readyz, /version | api.test.ts `health, readiness, version > *`; seed.test.ts; cli.test.ts (serve /healthz) | `npm test -w api` | Pass |
| Section 2 error body + framework 4xx keep status with `bad_request` | api.test.ts `error handling > *` | `npm test -w api` | Pass |
| AC3: `seed --if-empty` / `--reset`, 50 / 12750 / top, `--reset` exits 2 unless APP_ENV=dev | seed.test.ts, cli.test.ts | `npm test -w api` | Pass |
| TW-5 / CR-8: no Fastify deprecation warning, router limit still 16384 | cli.test.ts `serve starts without a Fastify deprecation or other process warning on stderr`; api.test.ts 16384/16385 boundary tests | `npm test -w api -- test/cli.test.ts`, `npm test -w api` | Pass |
| AC4: `sh .taskcheck` passes | whole check | `sh .taskcheck` | Pass ("check: ok"; api 291/291, web 80/80) |

## Focused test execution

Command:

`npm test -w api -- test/cli.test.ts`

Result:

Pass: 1 file, 29/29 tests.

## Full test execution

Command:

`npm test -w api`

Result:

Pass: 7 files, 291/291 tests (start 09:31:12). No `FSTDEP` or other warning line in the output.

## .taskcheck

Result:

Pass. `sh .taskcheck` ended with "check: ok" (finished 09:31:35): lint, typecheck, api 7 files
291/291, web 5 files 80/80.

## Bugs found

None. No failing test.

### Earlier findings

- TW-1, TW-2 (first pass), TW-3 (second pass) and TW-4 (third pass): fixed; their tests pass on
  b893e99.
- TW-5 (fourth pass, Low: FSTDEP022 deprecation warning for the top-level `maxParamLength`): fixed by
  round 4 (ddeb676). Verified by the cli.test.ts test above and by the absence of `FSTDEP` in the full
  suite output.

## Coverage

Status: verified (the full api suite passed, exit 0, and a fresh report was written).

Metric: whole-file coverage of task-changed production files.
Changed-line coverage: not measured. The tooling has no changed-line mode. All 7 api/src files are
added or materially changed by the task, so whole-file coverage is task-file coverage.

Evidence:
- Task id, immutable base, measured HEAD, and task-owned commits/file-scope source: tbb-api; base
  ca0aa372fcaa2967727cfab4cf50ad3f90fab6d1 (from the parent); HEAD
  b893e99bf9bb44e82b06af0600a76fdf4f97129c; scope `git diff --stat ca0aa372..HEAD` and
  `git log ca0aa372..HEAD` (12 commits, all `tbb-api:`).
- Source/test snapshot identifier (including uncommitted inputs): HEAD b893e99, working tree clean
  (no uncommitted production or test inputs). app.ts blob 92039199ad99c0503e55202dd71539ff54207548,
  cli.test.ts blob df5239c8e2de97dc21420f8dd399f079f047ccba, api.test.ts blob
  e6b939894f11e34122fe2eaddbe6eb153a13477f.
- Exact included files; renamed/deleted/excluded files and reasons: api/src/app.ts, cli.ts, config.ts,
  db.ts, links.ts, migrate.ts, seed.ts. All 7 are measured, and the summary total sums exactly these
  files. api/migrations/001_links_hits.sql is SQL and cannot be instrumented; the schema tests check
  it. Test files are excluded. No renames or deletions.
- Provider/version, command, working directory, and test selection: @vitest/coverage-v8 5.1.2 with
  vitest 5.1.2; `npm run coverage -w api` run from the repo root (vitest runs in api/); all 7 test
  files, 291 tests, no filter.
- Run start/completion time and exit status: start 2026-12-08 09:31:19 (local), duration 2.44 s,
  report written 09:31:22; all 291 tests passed (exit 0).
- Generated report paths and report hashes/run identifier: api/coverage/coverage-summary.json (git
  blob f8b62a708cb175cfd1e006bd50e47e63d4835f59, mtime 2026-12-08 09:31:22.35), api/coverage/index.html.
  Vitest cleans the reports directory before each run. The summary bytes equal the fourth pass because
  the counters are identical; the mtime shows this run rewrote the file.
- Evidence outputs are fresh and inputs stayed unchanged: yes. After the run, `git status` was clean
  and the app.ts / cli.test.ts hashes matched HEAD.
- Final run after latest test additions and production fixes: yes (HEAD b893e99, which includes round 4
  and the TW-5 test).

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

The round 4 change only moves an object property, so it adds no statements or branches. The
FST_ERR_MAX_PARAM_LENGTH fallback branch in `frameworkErrors` is still covered by the 16385-character
inject tests.

| File and uncovered lines/branch locations | Required behavior or risk | Action/test added or reason left uncovered |
|---|---|---|
| `api/src/app.ts:168, 183` (405 and OPTIONS route handler `throw`) | Safeguards; onRequest answers 405 and the preflight | Unreachable by design. The 405 matrix and the preflight tests show that onRequest answers. Not material |
| `api/src/app.ts` remaining branches (`?? loadConfig()`, fallback 400 for a non-4xx framework error, `e.message ?? ...` fallbacks, `methods.includes("GET")` false, `Array.isArray(v)` for repeated headers) | Defensive fallbacks | Not material, as in earlier passes; no test added |
| `api/src/cli.ts:81-85, 113, 118-122` | CLI refusal and exit paths | These run in child processes (cli.test.ts, incl. the new serve test), which in-process v8 coverage does not instrument |
| `api/src/db.ts:26` (`setQueryObserver`) | Hook for tbb-signals | Out of scope (tbb-signals) |
| `api/src/links.ts:101, 209` (`??` fallbacks) | Queries that always return a row | Not reachable with Postgres |
| `api/src/migrate.ts:42` (`String(err)` branch) | Non-Error rejection | Not material |

## Unable to test

- Node rejecting an over-size request line is tested only with Node's default `maxHeaderSize`. A
  process started with a raised `--max-http-header-size` would reach the fallback (still 404). No
  follow-up needed.
- The body-error branch for non-create routes: no route parses a body other than POST /api/links. No
  follow-up needed.
- HEAD on resolve: still an assumption (HEAD behaves like GET), not a contract requirement.
- A crash between the two statements of resolve can't be simulated without fault hooks (tbb-faults).

## Summary

Tests and task-scoped coverage are sufficient; no production defects found. The round 4 fix (CR-8 /
TW-5) is tested by the cli.test.ts serve test, which would fail both if the deprecated option returned
and if the router limit were lost; the 16384/16385 boundary tests pass unchanged. `npm test -w api`
291/291, `sh .taskcheck` passes, and coverage was measured fresh on HEAD b893e99.
