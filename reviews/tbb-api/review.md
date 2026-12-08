# Code Review

Date: 2026-12-08

Task: tbb-api - Short-links API, migrations and baseline seed

Scope: third review, on the final code after the round 2 fixes. This covers the committed changes of the task,
`git diff 3825c708..435a42d12e7989512736d2afd4a071faa87ff443` (merge-base with origin/main .. HEAD),
with a focus on the round 2 fix commit 435a42d (`git diff fdd204b..435a42d -- api/src`: only
`api/src/app.ts` changed). Only committed changes were reviewed. The working tree was clean when the
tests ran.

Requirements:
- tasks/tbb-api.md acceptance criteria and the recorded assumptions (Notes section;
  `python tasks.py assumptions`, read-only, tbb-api #1-#8)
- docs/testbed-spec.md sections 2-4 (section 6 only where hooks are concerned)
- SPEC.md, docs/ARCHITECTURE.md, AGENTS.md
- previous review revisions, reviews/tbb-api/fixes.md ("Round 2"), reviews/tbb-api/tests.md

Git range:
- Branch: main
- HEAD: 435a42d12e7989512736d2afd4a071faa87ff443
- Base/start: 3825c708 (merge-base with origin/main)
- Commits reviewed: 6 (bb1f520, 5451852, 7eaafa2, 16e8a1a, fdd204b, 435a42d)

Commands run:
- `git log --oneline 3825c708..HEAD`, `git status --short` (clean), `git diff --stat 3825c708..HEAD`
- `git diff fdd204b..435a42d -- api/src`. Read in full: `api/src/app.ts`, the relevant parts of
  `api/test/api.test.ts` (TW-3 tests at lines 627-638, CR-5 405 table at lines 735-745, CR-4 OPTIONS
  tests at lines 830-850)
- Fastify 5.12.8 and find-my-way sources (read-only): `fastify.js` (`onMaxParamLength`,
  `routeEventContext`, `kSupportedHTTPMethods` bodyless/bodywith), `lib/handle-request.js`
  (body parsing per method, the QUERY content-type rule), `find-my-way/index.js` (`find`: the
  `maxParamLength` check and the `_onMaxParamLength` fallback), `types/instance.d.ts`
  (`supportedMethods: string[]`)
- `python tasks.py assumptions` (read-only)
- `npm test -w api` -> 7 files, 213 passed (213)
- A runtime probe with `npx tsx` was not permitted in this session. CR-7 is therefore established
  from the router source, not from a probe.

Summary: 0 P0, 0 P1, 0 P2, 1 P3 (new: CR-7). Earlier findings CR-1..CR-6 are resolved.

## Earlier findings: dispositions

- [x] **CR-1 (P2) | Location header with invalid characters**: resolved in round 1 (`locationFor`,
  `api/src/app.ts:63-65`). Unchanged by round 2.
- [x] **CR-2 / TW-1 (P3) | 413 answered as invalid_url**: resolved in round 1. Round 2 narrowed the
  `invalid_url` mapping further (see CR-4). 413 and invalid content-length still answer
  `bad_request` with their status (test at line 640).
- [x] **CR-3 (P3) | 405 lost to body parsing**: resolved in round 1. Unchanged.
- [x] **TW-2 | frameworkErrors bypassed the contract error body**: resolved in round 1. Still holds,
  and `applyCors` still runs first in `frameworkErrors` (`app.ts:94`).
- [x] **CR-4 (P3) | OPTIONS with a body answered 400 invalid_url**: resolved. OPTIONS on every known path
  is now answered in a route-level `onRequest` hook (`app.ts:166-179`), before
  `handleRequest` parses the body (Fastify puts OPTIONS in `bodywith`). The response is unchanged: 204,
  Allow, Allow-Methods, Allow-Headers and Max-Age, with CORS added by the global `onSend`. The body-shape
  mapping to `invalid_url` is limited to `POST` + `routeOptions.url === "/api/links"`
  (`app.ts:137-138`), so assumption #1 still holds exactly. Other routes fall through to assumption #2
  (`bad_request` with the 4xx status). GET/HEAD/TRACE are `bodyless` in Fastify, so no GET route is
  affected by this change. Tests at lines 830-846 cover malformed JSON and `application/xml` on
  `/api/links`, and malformed JSON on `/r/x`.
- [x] **CR-5 (P3) | TRACE / QUERY on a known path answered 404**: resolved. The 405 method list is
  `app.supportedMethods` minus OPTIONS (`app.ts:151`). `supportedMethods` is public and typed in
  Fastify 5 (`instance.d.ts:663`). Because the 405 is answered in `onRequest`, `QUERY` without a
  Content-Type gets 405, not Fastify's `FST_ERR_ROUTE_MISSING_CONTENT_TYPE` 400. The Allow header is
  still built from the route's own methods, so it does not list TRACE or QUERY. A test table at lines
  735-745 covers TRACE on 3 paths and QUERY with and without a content type.
- [x] **CR-6 / TW-3 (P3) | Slug over 100 characters answered 414**: resolved for the methods of each
  route. `frameworkErrors` maps `FST_ERR_MAX_PARAM_LENGTH` to `404 not_found` in the contract
  format, with CORS (`app.ts:95-99`). The 3 TW-3 tests (lines 631-638) pass. A residual edge case
  is CR-7.
- No regressions found against the acceptance criteria or sections 2-4. Endpoints, error codes,
  paging, the reserved `seed-` slugs, unknown path 404, wrong method 405, CORS, the single-transaction
  resolve, migrate and seed are unchanged by round 2. The full API suite passes (213/213).

## P0 Critical

None.

## P1 High

None.

## P2 Medium

None.

## P3 Low

- [ ] **CR-7 | Over-long slugs are answered outside the router: wrong method or OPTIONS gives 404, and app hooks are skipped**
    - File: `api/src/app.ts:93-99` (the `FST_ERR_MAX_PARAM_LENGTH` branch in `frameworkErrors`)
    - Category: Correctness
    - Problem: find-my-way runs the `maxParamLength` check (default 100) inside the lookup for the
      request's method tree (`find-my-way/index.js` `find`: `maxParamLengthExceeded` ->
      `_onMaxParamLength`). Every method has a tree for `/r/:slug` and `/api/links/:slug[/stats]`,
      because of the 405 routes and the OPTIONS route. So `PUT /r/<101 chars>` answers `404 not_found`
      instead of `405 method_not_allowed`, and `OPTIONS /r/<101 chars>` answers 404 instead of the 204
      preflight. In addition, `frameworkErrors` responses use Fastify's `routeEventContext`, which is
      created in the Fastify constructor. Hooks that the app adds later do not run for them. Only the
      explicit `applyCors` call covers CORS. A future `onResponse` or `onRequest` hook from
      `tbb-signals` (request log line, `http_server_requests_total`, `shortlinks_redirects_total{result=not_found}`)
      would not see these requests.
    - Why it matters: this is a contract-irrelevant edge case for this task. No real client sends a
      101-character slug. Section 2 still holds for every slug that can exist, and GET answers the
      required 404. It matters mainly as a trap for `tbb-signals`/`tbb-faults`, which hook into this app.
    - Suggested fix: raise `maxParamLength` (or `routerOptions.maxParamLength`) above any URL Node
      accepts, for example to the default 16 KiB header limit. Over-long slugs then reach the normal
      routes: 404 from the handlers, 405 and 204 from the method routes, and all hooks run. Keep the
      `frameworkErrors` branch as a fallback. Alternatively, keep the current design and note in the
      task (or for `tbb-signals`) that over-long slugs bypass app hooks.

## Review conclusion

No material issues found. The round 2 fixes for CR-4, CR-5 and CR-6/TW-3 are correct, tested and
consistent with the recorded assumptions, and they introduce no regressions against the
tbb-api acceptance criteria or docs/testbed-spec.md sections 2-4 (`npm test -w api`: 213/213). The
only new finding, CR-7, is a P3 edge case. The parent worker can fix it or record it as an
assumption or hand-off note; it does not block completion.
