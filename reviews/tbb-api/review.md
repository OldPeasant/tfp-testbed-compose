# Code Review

Date: 2026-12-08

Task: tbb-api - Short-links API, migrations and baseline seed

Scope: fourth (final) review, on the code after the round 3 fix. This covers the committed changes of the
task, `git diff d33e1a6f..cc3cf9be9d9470768eed4bac06a144b64f7439fe` (merge-base with origin/main .. HEAD).
The focus is the round 3 fix commit cc3cf9b (`git show cc3cf9b -- api/src`: only `api/src/app.ts`
changed, `maxParamLength: 16384` plus comments). Only committed changes were reviewed. The working tree
was clean when the tests ran.

Requirements:
- tasks/tbb-api.md acceptance criteria and the recorded assumptions (Notes section)
- docs/testbed-spec.md sections 2-4 (section 6 only where hooks are concerned)
- SPEC.md, docs/ARCHITECTURE.md, AGENTS.md
- previous review revisions, reviews/tbb-api/fixes.md ("Round 3"), reviews/tbb-api/tests.md

Git range:
- Branch: main
- HEAD: cc3cf9be9d9470768eed4bac06a144b64f7439fe
- Base/start: d33e1a6fbd33061521ab512897ea674865579b14 (merge-base with origin/main)
- Commits reviewed: 8 (29ff310, ab2fc2d, 1b30310, 568034f, 396702b, 051f05e, 7caf735, cc3cf9b)

Commands run:
- `git merge-base HEAD origin/main`, `git log --oneline d33e1a6f..HEAD`, `git status --short` (clean),
  `git diff d33e1a6f..HEAD --stat`
- `git show cc3cf9b -- api/src api/test`. Read in full: `api/src/app.ts`. Read the round 3 tests in
  `api/test/api.test.ts` (lines 639-705, 850, 951-967) and `tasks/tbb-api.md`
- Fastify 5.12.8 sources (read-only): `lib/route.js` `buildRouterOptions` (lines 696-718, `routerKeys`
  includes `maxParamLength`), `lib/warnings.js` (FSTDEP022), `fastify.d.ts` (`FastifyRouterOptions`,
  derived from find-my-way's config, which types `maxParamLength`)
- `npm test -w api` -> 7 files, 285 passed (285). Output contains repeated
  `[FSTDEP022] FastifyWarning: The router options for maxParamLength property access is deprecated`

Summary: 0 P0, 0 P1, 0 P2, 2 P3 (new: CR-8, CR-9). Earlier findings CR-1..CR-7 are resolved.

## Earlier findings: dispositions

- [x] **CR-1 (P2) | Location header with invalid characters**: resolved in round 1 (`locationFor`,
  `api/src/app.ts:63-65`). Unchanged.
- [x] **CR-2 / TW-1 (P3) | 413 answered as invalid_url**: resolved in round 1. Unchanged.
- [x] **CR-3 (P3) | 405 lost to body parsing**: resolved in round 1. Unchanged.
- [x] **TW-2 | frameworkErrors bypassed the contract error body**: resolved in round 1. Unchanged.
  `applyCors` still runs first in `frameworkErrors` (`app.ts:99`).
- [x] **CR-4 (P3) | OPTIONS with a body answered 400 invalid_url**: resolved in round 2. Unchanged.
- [x] **CR-5 (P3) | TRACE / QUERY on a known path answered 404**: resolved in round 2. Unchanged.
- [x] **CR-6 / TW-3 (P3) | Slug over 100 characters answered 414**: resolved in round 2. Still answers
  404 not_found, now through the normal handlers (tests at lines 643-686).
- [x] **CR-7 (P3) | Over-long slugs answered outside the router**: resolved. `maxParamLength: 16384`
  (`app.ts:96`) routes every slug that can arrive over HTTP with Node's default header limit. So
  `DELETE /r/<101 chars>` is 405 (test at line 850), `OPTIONS` on all three slug paths is the 204
  preflight with CORS (tests at lines 951-967), GET is the handler's 404, and app hooks run for these
  requests. The `FST_ERR_MAX_PARAM_LENGTH` fallback is kept and covered by an inject-only test with a
  16385-character slug (line 692), which also checks CORS and that the query string is not echoed. Long
  slugs reach the DB lookups as bound parameters (`getLink`, `linkStats`, `resolveAndRecordHit`) and
  give 404 without recording a hit (test at line 681).
- No regressions found against the acceptance criteria or sections 2-4. Endpoints, error codes, paging,
  reserved `seed-` slugs, unknown path 404, wrong method 405, CORS, the single-transaction resolve,
  migrate and seed are unchanged by round 3. The full API suite passes (285/285).

## P0 Critical

None.

## P1 High

None.

## P2 Medium

None.

## P3 Low

- [ ] **CR-8 | Top-level `maxParamLength` is deprecated in Fastify 5 and warns on every app start**
    - File: `api/src/app.ts:96`
    - Category: Quality
    - Problem: Fastify 5.12.8 treats `maxParamLength` as a deprecated top-level router key
      (`lib/route.js:700-705`, `routerKeys`). Every `buildApp()` call emits
      `FSTDEP022 ... maxParamLength property access is deprecated. Please use "options.routerOptions"`
      through `process.emitWarning`. The warning appears repeatedly in the `npm test -w api` output and
      will appear on stderr at each production start. The warning says the option goes away in fastify 6.
    - Why it matters: noisy stderr in the test run and in container logs. When Fastify is upgraded to
      v6, the option would be ignored and the CR-7 behavior would silently go back to the default of 100.
      The tests would catch that, but only on upgrade.
    - Suggested fix: use `routerOptions: { maxParamLength: 16384 }` instead. It is typed
      (`FastifyRouterOptions` derives from find-my-way's config, which has `maxParamLength`) and has the
      same effect.

- [ ] **CR-9 | Recorded assumption for over-long slugs now describes the old behavior**
    - File: `tasks/tbb-api.md:35` (the 09:20 ASSUMPTION line)
    - Category: Quality
    - Problem: the assumption says "A slug path segment over 100 chars on any method answers 404
      not_found via Fastify frameworkErrors (before route hooks), so e.g. PUT /r/<101 chars> is 404 not
      405. Accepted (CR-7, P3)", and it tells tbb-signals that these requests bypass route hooks. After
      round 3, such requests are routed normally: 405 for wrong methods, 204 for OPTIONS, and hooks run.
      Only slugs over 16384 characters, which are reachable only via `app.inject` or a raised
      `--max-http-header-size`, still use the fallback.
    - Why it matters: humans review assumptions with `tasks.py assumptions`, and tbb-signals is
      directed to handle a path that no longer applies to over-long slugs from HTTP clients.
    - Suggested fix: the parent worker records a superseding assumption with `tasks.py assume`, for
      example "Superseded: over-long slugs are routed (maxParamLength 16384); only `frameworkErrors`
      answers (bad URL, slugs over 16384 via inject) bypass app hooks". Agents must not edit the
      existing line by hand.

## Review conclusion

No material issues found. The round 3 fix for CR-7 is correct and tested, and it causes no regressions
against the tbb-api acceptance criteria or docs/testbed-spec.md sections 2-4 (`npm test -w api`:
285/285). The two new findings are P3 and do not block completion: CR-8 is a one-line switch to
`routerOptions`, and CR-9 is an assumption-record update for the parent worker.
