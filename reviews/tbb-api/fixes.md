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

## Final status

All validated findings fixed and validation passed.
