# Code Review

Date: 2026-12-08

Task: tbb-api - Short-links API, migrations and baseline seed

Scope: second review, on the final code after fixes. Committed changes of the task,
`git diff 1d3cc59..41f50cc` (merge-base with origin/main .. HEAD), with a focus on the fix commit
41f50cc (`git diff 6c0a0d1..41f50cc -- api/src`: only `api/src/app.ts` changed). The uncommitted
changes to `api/test/api.test.ts`, which the test-writer is making at the same time, are not part of the
reviewed scope. They were only run, and they surfaced CR-6 (see below).

Requirements:
- tasks/tbb-api.md acceptance criteria and the recorded assumptions (Notes section, incl. the new
  Location assumption from 09:13)
- docs/testbed-spec.md sections 2-4 (sections 5 and 6 checked only for hooks)
- SPEC.md, docs/ARCHITECTURE.md, AGENTS.md
- previous review (first revision) and reviews/tbb-api/fixes.md

Git range:
- Branch: main
- HEAD: 41f50ccf4d163b6c3034e0a66f57b5d803a3d879
- Base/start: 1d3cc59e2c17d0d42de9f35da0cb705d23c83f63 (merge-base with origin/main)
- Commits reviewed: 4 (674fe0e, db2cc03, 6c0a0d1, 41f50cc)

Commands run:
- `git log --oneline -6`, `git status --short` (api/test/api.test.ts modified, uncommitted: test-writer)
- `git diff --stat 1d3cc59..HEAD`, `git diff 6c0a0d1 HEAD -- api/src`
- read in full: api/src/app.ts, api/src/links.ts, api/test/api.test.ts, docs/testbed-spec.md,
  tasks/tbb-api.md; Fastify 5.12.8 sources `fastify.js` (frameworkErrors call sites, supported
  methods) and `lib/handle-request.js` (body parsing per method)
- runtime probe: `npx tsx -e` with `buildApp({config: loadConfig({})}).inject(...)`:
  `OPTIONS /api/links` + `Content-Type: application/json` + body `{nope` -> `400 invalid_url`;
  `OPTIONS /api/links` + `application/xml` -> `400 invalid_url`; `TRACE /api/links` -> `404 not_found`
- `npm test -w api` (with the test-writer's uncommitted tests): 7 files, 202 passed, 3 failed. All 3 failures
  are new uncommitted tests ("an over-long (101-character) slug on resolve/link/link stats is 404
  not_found", expected 404, got 414)
- `npm run typecheck -w api` -> pass; `npx eslint api/src` -> pass

Summary: 0 P0, 0 P1, 0 P2, 3 P3 (new: CR-4, CR-5, CR-6). Earlier findings CR-1..CR-3 are resolved.

## Earlier findings: verification of the fixes

- [x] **CR-1 (P2) | Location header with invalid characters**: resolved. `locationFor`
  (`api/src/app.ts:64-66`) sends the stored URL unchanged when it is printable ASCII without spaces
  (`\x21-\x7e`). Otherwise it sends `new URL(url).href`. `new URL` cannot throw for URLs created via the API,
  because `isValidUrl` parsed the same string. The stored and returned `url` is unchanged. The assumption is
  recorded in the task (09:13). Tests `api/test/api.test.ts:340-360` cover non-ASCII, tab, CR/LF and space
  for create and resolve, including the hit count. An ordinary URL is still sent byte for byte
  (test at line 332).
- [x] **CR-2 / TW-1 (P3) | 413 answered as invalid_url**: resolved. Only `BODY_SHAPE_ERRORS`
  (`app.ts:54-58`) map to `invalid_url`. 413 and `FST_ERR_CTP_INVALID_CONTENT_LENGTH` keep their status with
  `bad_request`, which matches assumption #2. Tests are at lines 586-605.
- [x] **CR-3 (P3) | 405 lost to body parsing**: resolved for the 405 routes. The route-level `onRequest`
  hook (`app.ts:149-157`) answers before the body is parsed. Tests at lines 630-643 cover PUT, PATCH and
  DELETE with a malformed JSON body. The same root cause remains on OPTIONS routes (CR-4).
- [x] **TW-2 | frameworkErrors bypassed the contract error body**: resolved. `frameworkErrors`
  (`app.ts:94-98`) answers with `{error: bad_request, message}`, JSON with charset and CORS headers.
  `applyCors` is idempotent: `reply.header` overwrites, so the headers are not duplicated if onSend also
  runs. Tests are at lines 573-583.
- No regressions found in the fix commit. The CORS refactor does not change behavior, and the existing 405,
  CORS-on-405 and body-shape tests still pass.

## P0 Critical

None.

## P1 High

None.

## P2 Medium

None.

## P3 Low

- [ ] **CR-4 | OPTIONS (preflight) with a body is answered with 400 invalid_url instead of 204**
    - File: `api/src/app.ts:133-136` together with the OPTIONS routes at `api/src/app.ts:158-164`
    - Category: Correctness
    - Problem: Fastify 5 parses bodies for OPTIONS (`fastify.js:157-166`, `bodywith` includes
      `OPTIONS`). The `BODY_SHAPE_ERRORS` mapping applies to all routes, not just `POST /api/links`, so
      `OPTIONS /api/links` with `Content-Type: application/json` and body `{nope`, or with an
      unsupported content type, returns `400 invalid_url` (confirmed by the probe above). This is the
      same root cause as CR-3, which was fixed only for the 405 routes.
    - Why it matters: `invalid_url` has no meaning for OPTIONS, and assumption #6 says OPTIONS on known
      paths answers 204. Real browser preflights carry no body, so the practical impact is small.
    - Suggested fix: apply the `invalid_url` mapping only when `request.method === "POST"` and
      `request.routeOptions.url === "/api/links"` (let other routes fall through to `bad_request`), or
      answer OPTIONS in `onRequest` like the 405 routes. Add a test with an OPTIONS request that has a
      malformed JSON body.

- [ ] **CR-5 | Methods outside ALL_METHODS on a known path answer 404 instead of 405**
    - File: `api/src/app.ts:51` (`ALL_METHODS`), used at `api/src/app.ts:147`
    - Category: Correctness
    - Problem: 405 routes are registered only for GET/HEAD/POST/PUT/DELETE/PATCH. Fastify also routes
      `TRACE` and `QUERY` (`fastify.js:151-166`), so `TRACE /api/links` reaches the not-found handler and
      answers `404 not_found` (confirmed by the probe above).
    - Why it matters: Section 2 says "Wrong method on a known path: 405 method_not_allowed". Project (a)
      (Starlette) answers 405 for any method on a known path, and the two projects are compared. This is
      an edge case.
    - Suggested fix: add `TRACE` and `QUERY` to `ALL_METHODS`, or derive the list from Fastify's
      supported methods (excluding OPTIONS), and extend the 405 test table.

- [ ] **CR-6 | A slug longer than 100 characters answers 414 bad_request instead of 404 not_found**
    - File: `api/src/app.ts:91-99` (Fastify options: `maxParamLength` left at its default of 100;
      `frameworkErrors` maps `FST_ERR_MAX_PARAM_LENGTH` to its status 414)
    - Category: Correctness
    - Problem: `GET /r/<101 characters>`, `GET /api/links/<101 characters>` and its `/stats` hit
      Fastify's `maxParamLength` and answer `414 bad_request`. Slugs are at most 32 characters, so such a
      slug is simply unknown. The contract defines `404 not_found` for these endpoints. This was surfaced
      by the test-writer's new, uncommitted tests (3 failures in `npm test -w api`: "expected 414 to be
      404"). Before the fix the answer was also 414, with Fastify's own body, so this is not a regression of
      the fix. It is a remaining contract gap.
    - Why it matters: a contract deviation from section 2 on the resolve endpoint. Project (a) answers
      404. If the test-writer commits the tests unchanged, the suite and `.taskcheck` fail.
    - Suggested fix: raise `maxParamLength` (e.g. to 2048) so long slugs reach the handlers and get 404.
      Alternatively, answer `FST_ERR_MAX_PARAM_LENGTH` with `404 not_found` in `frameworkErrors`. Keep the
      test-writer's tests as the regression tests.

## Review conclusion

No material issues found. All earlier findings (CR-1, CR-2, CR-3, TW-1, TW-2) are correctly fixed and
tested, and the fix commit introduces no regressions. The remaining findings CR-4..CR-6 are P3 contract
edge cases. CR-6 needs a decision before completion, because the test-writer's uncommitted tests currently
fail on it: fix it, or the parent worker must handle those tests explicitly.
