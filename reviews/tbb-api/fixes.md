# Fix Report

Date: 2026-12-08

Task: tbb-api - Short-links API, migrations and baseline seed

Scope: current task. Findings CR-1, CR-2, CR-3 from `reviews/tbb-api/review.md` and TW-1, TW-2 from
`reviews/tbb-api/tests.md`. The parent worker approved all five for fixing. Base commit
cc0e80a3113c2f228a5c7132ddecf302741eb36f, fixes applied uncommitted on top of HEAD 8fe78e6.
Requirements: docs/testbed-spec.md section 2, recorded assumption tbb-api #2 (framework 4xx keep their
status with error `bad_request`).

Files changed: `api/src/app.ts`, `api/test/api.test.ts`. No other files were modified.

## Fixed findings

### CR-1 — URLs accepted by POST can make every resolve of that link fail (Location header)

Files changed:
- `api/src/app.ts`
- `api/test/api.test.ts`

Problem:
`isValidUrl` accepts URLs with non-ASCII characters, tab or CR/LF (the WHATWG parser strips or encodes
them). The raw string was sent as `Location`, so Node rejected the header on `GET /r/{slug}` after the
hit had already been committed.

Fix:
The stored and returned `url` stays exactly as given. `GET /r/{slug}` sends `Location` through a new
`locationFor(url)`: a URL made only of printable ASCII without spaces (`\x21-\x7e`) is sent unchanged,
and any other URL is sent as `new URL(url).href`, which is percent-encoded and safe in a header.
Deviation from the parent's instruction, for the parent to confirm: the instruction said to always send
`new URL(url).href`. That would also normalize ordinary URLs (for example `https://example.com` becomes
`https://example.com/`, and the host is lower-cased), which changes existing behaviour and the existing
test `does not follow or check the target URL`. So `href` is used only when the raw value is not
header-safe. `new URL` cannot throw here because `isValidUrl` already parsed the same string on create.
New tests: `https://example.com/日本` is created with 201, the stored url is unchanged, resolve answers
302 with `Location: https://example.com/%E6%97%A5%E6%9C%AC`, and one hit is counted. URLs with an
embedded tab, CR/LF or space are created with 201 and resolve with 302 and a header-safe Location
(no 500).

Validation:
- `npm test -w api -- test/api.test.ts` — Pass (the 4 new CR-1 tests fail against HEAD's app.ts and pass with the fix)

### CR-2 / TW-1 — 413 body too large (and invalid content length) answered as 400 invalid_url

Files changed:
- `api/src/app.ts`
- `api/test/api.test.ts`

Problem:
The error handler mapped every `FST_ERR_CTP_*` code to `400 invalid_url`, including
`FST_ERR_CTP_BODY_TOO_LARGE` (413) and `FST_ERR_CTP_INVALID_CONTENT_LENGTH` (400).

Fix:
Only the body-shape codes `FST_ERR_CTP_INVALID_MEDIA_TYPE`, `FST_ERR_CTP_EMPTY_JSON_BODY` and
`FST_ERR_CTP_INVALID_JSON_BODY` (the set `BODY_SHAPE_ERRORS`) map to `400 invalid_url`. All other
framework 4xx errors go through the existing generic branch: they keep their status, with error
`bad_request`. In the TW-1 test, only the `BUG` marker comment was replaced; the assertion is
unchanged. New test: a Content-Length that does not match the body answers `400 bad_request`, not
`invalid_url`. The existing tests for bad JSON, a wrong content type and an empty body still pass with
`invalid_url`.

Validation:
- `npm test -w api -- test/api.test.ts` — Pass

### CR-3 — Wrong method with a malformed JSON body answers 400 invalid_url instead of 405

Files changed:
- `api/src/app.ts`
- `api/test/api.test.ts`

Problem:
The 405 routes were ordinary handlers, so Fastify parsed a JSON body for PUT/PATCH/DELETE before the
handler ran. A malformed body produced `400 invalid_url`.

Fix:
The 405 routes now answer in a route-level `onRequest` hook, which runs before body parsing, with the
same `Allow` header and the same `405 method_not_allowed` body. The route handler is never reached; it
throws only as a safeguard. New tests: `PUT /api/links`, `PATCH /api/links` and `DELETE /api/links/x`
with `Content-Type: application/json` and body `{nope` answer `405 method_not_allowed` with `Allow`.
The existing 405 and CORS-on-405 tests still pass.

Validation:
- `npm test -w api -- test/api.test.ts` — Pass

### TW-2 — Malformed URL errors bypass the contract error body

Files changed:
- `api/src/app.ts`
- `api/test/api.test.ts`

Problem:
Fastify's built-in `onBadUrl` answered `FST_ERR_BAD_URL` directly. The body was
`{error, code, message, statusCode}` with content type `application/json`, and the onSend CORS hook
did not run.

Fix:
Added the Fastify `frameworkErrors` option. It answers through the app's `sendError` with error
`bad_request`, the framework error's 4xx status (400 as fallback) and `application/json; charset=utf-8`.
This covers FST_ERR_BAD_URL, FST_ERR_MAX_PARAM_LENGTH and FST_ERR_ASYNC_CONSTRAINT. The CORS logic was
moved out of the onSend hook into a local `applyCors` function, with no change in behaviour. The onSend
hook and `frameworkErrors` both call it, so the CORS headers are present on these responses. In the
TW-2 test, only the `BUG` marker comment was replaced. New test: a malformed URL with an allowed
`Origin` gets `access-control-allow-origin`.

Validation:
- `npm test -w api -- test/api.test.ts` — Pass

## Not fixed

None.

## Validation summary

Focused tests:
- `npm test -w api -- test/api.test.ts` with HEAD's `api/src/app.ts` temporarily restored (regression check) — 11 failed, 122 passed. Every failure is one of the new or unmarked tests for CR-1/CR-2/CR-3/TW-1/TW-2. The fixed app.ts was then put back.
- `npm test -w api -- test/api.test.ts` with the fix — Pass, 133/133

Full test suite:
- `npm test -w api` — Pass, 7 files, 194/194 tests

Lint/type-check/build:
- `npx eslint api` — Pass
- `npm run typecheck -w api` — Pass

`.taskcheck`:
- `sh .taskcheck` — Pass ("check: ok"; api 194/194, web 2/2)

Remaining unresolved findings:
0

Not re-measured: coverage. The code changed after the test-writer's run, so per AGENTS.md the
test-writer and code-reviewer must run again on the final code.

## Round 1 final status

All validated findings fixed and validation passed.

# Round 2

Date: 2026-12-08

Scope: second-round findings CR-4, CR-5, CR-6 from `reviews/tbb-api/review.md` and TW-3 (= CR-6)
from `reviews/tbb-api/tests.md`. All approved by the parent worker; all in `api/src/app.ts`.

## Fixed findings (round 2)

### CR-4 — OPTIONS with a body answered 400 invalid_url instead of the 204 preflight

Files changed:
- `api/src/app.ts`
- `api/test/api.test.ts`

Problem:
Fastify 5 parses bodies for OPTIONS, and the error handler mapped body-parse errors
(`BODY_SHAPE_ERRORS`) to `400 invalid_url` on every route, so `OPTIONS /api/links` with a malformed
JSON body or an unsupported content type answered 400 instead of 204.

Fix:
Both changes the reviewer suggested, since each is small. The OPTIONS route on each known path now answers the
preflight in a route-level `onRequest` hook, before the body is parsed. This is the same pattern as
the CR-3 405 routes. The headers and the 204 are unchanged. In addition, the `invalid_url` mapping of
body-parse errors now applies only to `POST /api/links` (`request.routeOptions.url`). Any other route
falls through to the existing "4xx keeps status, `bad_request`" rule. New tests: OPTIONS with a malformed JSON body or
an `application/xml` body on `/api/links`, and with a malformed JSON body on `/r/x`. Each expects a
204 with an empty body, CORS allow-origin and allow-methods.

Validation:
- `npm test -w api -- test/api.test.ts` — Pass

### CR-5 — TRACE / QUERY on a known path answered 404 instead of 405

Files changed:
- `api/src/app.ts`
- `api/test/api.test.ts`

Problem:
The 405 routes covered only the hard-coded GET/HEAD/POST/PUT/DELETE/PATCH. Fastify 5.12.8 also routes
TRACE and QUERY, which fell through to `404 not_found`.

Fix:
Removed the hard-coded `ALL_METHODS`. The 405 method list is now derived from
`app.supportedMethods` (Fastify 5.12.8: GET, HEAD, TRACE, DELETE, OPTIONS, PATCH, PUT, POST,
QUERY), without OPTIONS, which has its own preflight route. The rest of the filter is unchanged.
Because the 405 is answered in `onRequest`, QUERY gets 405 even without a Content-Type. Fastify would
otherwise reject that with `FST_ERR_ROUTE_MISSING_CONTENT_TYPE`. New tests: TRACE on `/api/links`,
`/r/x` and `/healthz`, QUERY on `/api/links` (no content type) and on `/api/links/x/stats` (JSON
content type). Each expects `405 method_not_allowed` with an Allow header that contains GET and not
the method itself.

Validation:
- `npm test -w api -- test/api.test.ts` — Pass

### CR-6 / TW-3 — Slug over 100 characters answered 414 bad_request instead of 404 not_found

Files changed:
- `api/src/app.ts`

Problem:
Fastify's `maxParamLength` (100) rejects longer path parameters with `FST_ERR_MAX_PARAM_LENGTH`
(414) before routing. `frameworkErrors` passed that through as `414 bad_request`, while the contract
answers an unknown slug with `404 not_found`.

Fix:
`frameworkErrors` maps `FST_ERR_MAX_PARAM_LENGTH` to `404 not_found` in the contract format, with
CORS applied first. Every path parameter in this API is a slug of at most 32 characters, so an
over-long one is an unknown slug. I chose this over raising `maxParamLength` because it covers every
length, so there is no new upper bound that would still answer 414. All other framework errors keep
the existing behavior. The 3 TW-3 tests in `api/test/api.test.ts` are unchanged and now pass.

Validation:
- `npm test -w api -- test/api.test.ts` — Pass. The 3 TW-3 tests that failed before now pass.

## Not fixed (round 2)

None.

## Validation summary (round 2)

Focused tests:
- `npm test -w api -- test/api.test.ts` — Pass, 152/152 (includes the 3 TW-3 tests and 8 new CR-4/CR-5 tests)
- Not run: the new CR-4/CR-5 tests against the previous `app.ts`. The temporary file swap was not
  permitted in this session. The reviewer's probes already confirmed the old behavior (400 for OPTIONS,
  404 for TRACE).

Full test suite:
- `npm test -w api` (via `.taskcheck`) — Pass, 7 files, 213/213

Lint/type-check/build:
- `npx eslint api` — Pass
- `npm run typecheck -w api` — Pass

`.taskcheck`:
- `sh .taskcheck` — Pass ("check: ok"; board, lint and typecheck ok; api 213/213, web 2/2)

Remaining unresolved findings:
0

The production code changed after the second review. Per AGENTS.md, the test-writer and code-reviewer
must run again on the final code.

## Final status

All validated findings fixed and validation passed.
