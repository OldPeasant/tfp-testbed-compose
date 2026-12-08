# Code Review

Date: 2026-12-08

Task: tbb-api - Short-links API, migrations and baseline seed

Scope: committed changes of the task, `git diff cc0e80a..HEAD` (commits ccf3c59, ba25cb5). Uncommitted test files possibly added concurrently by the test-writer were not reviewed.

Requirements:
- tasks/tbb-api.md acceptance criteria and recorded assumptions (`python tasks.py assumptions`)
- docs/testbed-spec.md sections 2-4 (sections 5/6 checked only for hooks)
- SPEC.md, docs/ARCHITECTURE.md, AGENTS.md
- api/Dockerfile, api/tsconfig.build.json, .dockerignore (integration of migrations directory)

Git range:
- Branch: main
- HEAD: ba25cb5fef5f777f9cd64491ab3fb8c2d3b84851
- Base/start: cc0e80a3113c2f228a5c7132ddecf302741eb36f
- Commits reviewed: 2

Commands run (read-only):
- `git log --oneline cc0e80a..HEAD`, `git diff --stat cc0e80a..HEAD`, `git status --short`
- read in full: api/src/{app,links,db,config,migrate,seed,cli}.ts, api/migrations/001_links_hits.sql, api/test/helpers.ts, test case lists of api/test/{api,seed,cli,smoke}.test.ts, api/Dockerfile, api/tsconfig.build.json, .dockerignore
- `grep` in node_modules/fastify/lib/{errors,reply}.js for content-type-parser error codes and `writeHead` handling
- A runtime probe with `app.inject()` was not permitted in this session; findings CR-1..CR-3 are derived from the code and the Fastify/Node sources and should be confirmed with a test.

Summary: 0 P0, 0 P1, 1 P2, 2 P3

Verified as correct (no finding): table/column definitions match section 3 exactly (extra indexes allowed); all section 2 endpoints, status codes, error codes, JSON fields, list order, paging bounds, `seed-` reservation, generated 7-char slugs, `short_url`, RFC 3339 ms timestamps, 7-day `hits_by_day` in UTC, `top` ordering; resolve updates `links` and inserts into `hits` in one transaction with header truncation to 256; seed values and insertion order (zero-padded slug ordering = `i` order), `--reset` uses `TRUNCATE ... RESTART IDENTITY` in one transaction and exits 2 unless `APP_ENV=dev`; migrations dir resolves to `api/migrations` from both `api/src` and `api/dist` (rootDir `src`), and the Dockerfile copies `api/migrations`; hooks left for signals (`setQueryObserver`, comments in `buildApp`) and faults; tests exist for each item named in criterion 2 and 3.

## P0 Critical

None.

## P1 High

None.

## P2 Medium

- [ ] **CR-1 | URLs accepted by POST can make every resolve of that link fail (Location header with invalid characters)**
    - File: `api/src/links.ts:42` (`isValidUrl`), `api/src/app.ts:223` (resolve sets `location`)
    - Category: Correctness
    - Problem: `isValidUrl` checks the raw string with `new URL(value)`, but the WHATWG parser silently strips ASCII tab/CR/LF and accepts non-ASCII characters (it percent-encodes them in `href`). The raw, unnormalized string is stored and later sent as `Location`. Node's header validation (`/[^\t\x20-\x7e\x80-\xff]/`) rejects CR/LF and any character above U+00FF, so e.g. `https://example.com/日本` or a URL containing `\r\n` is accepted with 201, but `res.writeHead` throws `ERR_INVALID_CHAR` on `GET /r/{slug}` (Fastify `safeWriteHead` rethrows, reply.js:586-596). By then the hit has already been committed, so each attempt counts a hit without redirecting.
    - Why it matters: resolve is the hot path; a link created through the public API turns into a permanently failing redirect (500 or a broken response) and inflates `hits`. Header injection itself is blocked by Node, but only by failing the request.
    - Suggested fix: either reject URLs containing characters outside printable ASCII / any control characters with `400 invalid_url`, or send a percent-encoded `Location` (e.g. `new URL(url).href`) while keeping the stored `url` as given. Record the choice with `assume` (the contract does not define IRIs) and add a test for a non-ASCII and a CR/LF URL covering create + resolve.

## P3 Low

- [ ] **CR-2 | 413 "body too large" is answered as 400 invalid_url, contradicting the recorded assumption**
    - File: `api/src/app.ts:105-108`
    - Category: Correctness
    - Problem: The error handler maps every error whose code starts with `FST_ERR_CTP_` to `400 invalid_url`. Fastify's `FST_ERR_CTP_BODY_TOO_LARGE` (413) and `FST_ERR_CTP_INVALID_CONTENT_LENGTH` also carry that prefix (node_modules/fastify/lib/errors.js:105-121), so they never reach the "other 4xx keep their status with `bad_request`" branch that task assumption #2 explicitly names for 413.
    - Why it matters: the behavior differs from the documented assumption that humans review, and a >1 MiB body gets a misleading status/code.
    - Suggested fix: map only the body-shape codes (`FST_ERR_CTP_INVALID_MEDIA_TYPE`, `FST_ERR_CTP_EMPTY_JSON_BODY`, `FST_ERR_CTP_INVALID_JSON_BODY`, or check `statusCode === 400/415`) to `invalid_url`, and let 413 fall through; add a test with a body over the limit.

- [ ] **CR-3 | Wrong method with a malformed JSON body answers 400 invalid_url instead of 405**
    - File: `api/src/app.ts:105-108` together with the 405 routes at `api/src/app.ts:118-125`
    - Category: Correctness
    - Problem: The 405 handlers are regular Fastify routes, so for methods with a body (PUT, PATCH, DELETE) Fastify runs the JSON content-type parser before the handler. `PUT /api/links` with `Content-Type: application/json` and an invalid body fails in parsing, and the generic `FST_ERR_CTP_` mapping returns `400 invalid_url` for a path/method that has no `url` semantics; the spec requires `405 method_not_allowed` for a wrong method on a known path.
    - Why it matters: small contract deviation from section 2 for an edge case; project (a) will likely answer 405 here, and the two projects are compared.
    - Suggested fix: limit the `invalid_url` mapping to `POST /api/links` (e.g. check `request.routeOptions.url === "/api/links" && request.method === "POST"`), or answer the 405 routes before body parsing (e.g. an `onRequest` hook / `preParsing`), and add a test case such as `PUT /api/links` with body `{bad`.

## Review conclusion

Material issues found; fix before completing the task. (No P0/P1; CR-1 is a resilience issue on the resolve hot path that should be fixed or explicitly assumed; CR-2 and CR-3 are small contract/assumption mismatches.)
