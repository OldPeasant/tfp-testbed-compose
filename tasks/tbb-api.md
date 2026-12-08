---
title: Short-links API, migrations and baseline seed
status: done
owner: dell26/agent-2
deps: [tbb-scaffold]
touches: [api/src,api/migrations,api/test]
prio: 1
lease_until: 
---
## Goal

The service as specified in `docs/testbed-spec.md` sections 2-4, with tests.

## Acceptance criteria
- [x] SQL migration creating `links` and `hits` exactly as in section 3; `shortlinks migrate`
      applies it.
  - verified (2026-12-08 09:33+0100 by dell26/agent-2): npx vitest run test/seed.test.ts test/cli.test.ts test/db.test.ts in api/ (disposable Postgres via Docker) -> 50 passed; seed.test.ts 'migrate' checks links/hits columns, types, constraints vs spec section 3; cli.test.ts runs 'shortlinks migrate' as a process -> exit 0, tables present
- [x] Every endpoint, rule and error code of section 2 including CORS, with API tests for each
      (paging limits, reserved `seed-` slugs, unknown path 404, wrong method 405, resolve records a
      hit in one transaction).
  - verified (2026-12-08 09:34+0100 by dell26/agent-2): npx vitest run test/api.test.ts test/slug-retry.test.ts in api/ against real Postgres -> 231 passed (every endpoint/error code, paging limits, reserved seed- slugs 400, unknown path 404, wrong method 405 + Allow, CORS incl. preflight, resolve 302 + hit row in one transaction)
- [x] `shortlinks seed --if-empty` and `--reset` as in section 4; a test checks the check values
      (50 links, 12750 hits, `top`) and that `--reset` exits 2 unless `APP_ENV=dev`.
  - verified (2026-12-08 09:34+0100 by dell26/agent-2): npx vitest run test/seed.test.ts test/cli.test.ts in api/ -> pass: --if-empty yields 50 links, sum 12750 = 12750 hits, top check; --reset reloads atomically; cli 'seed --reset' exits 2 unless APP_ENV=dev
- [x] `sh .taskcheck` passes.
  - verified (2026-12-08 09:34+0100 by dell26/agent-2): sh .taskcheck at b893e99+reports -> check: ok (lint, typecheck, api 291/291, web 80/80) in 8.7s

## Notes
- Signals (section 6) and faults (section 5) are `tbb-signals` and `tbb-faults`; leave hooks, don't
  implement them here.
- ASSUMPTION (2026-12-08 09:05+0100 by dell26/agent-2): POST /api/links with a body that is not a JSON object (bad JSON, wrong content type, array) answers 400 invalid_url: the spec has no code for it and the url is missing. url is validated before slug, so a body with both invalid gives invalid_url.
- ASSUMPTION (2026-12-08 09:05+0100 by dell26/agent-2): Unhandled errors answer 500 {error: internal_error}; other framework 4xx (e.g. 413 body too large) keep their status with error bad_request. Spec defines no code for these.
- ASSUMPTION (2026-12-08 09:05+0100 by dell26/agent-2): slug: null in POST is treated like an absent slug (generated). Paging: empty value (limit=), repeated parameter, or more than 15 digits is 400 invalid_paging.
- ASSUMPTION (2026-12-08 09:05+0100 by dell26/agent-2): /version defaults: version/commit/env 'unknown' when APP_VERSION/APP_COMMIT/APP_ENV are unset, project 'b'. BASE_URL default http://localhost:PORT. seed --reset requires APP_ENV exactly 'dev' (unset refuses).
- ASSUMPTION (2026-12-08 09:05+0100 by dell26/agent-2): Migrations: plain SQL files in api/migrations applied by own runner, bookkeeping table schema_migrations (not in the contract, allowed as migration-tool choice); /readyz = every migration file recorded there. Extra indexes links(created_at desc, slug), links(hits desc, slug), hits(at).
- ASSUMPTION (2026-12-08 09:05+0100 by dell26/agent-2): 405 answers carry an Allow header; OPTIONS on known paths answers 204 (CORS preflight, Allow-Methods/Allow-Headers Content-Type, Expose-Headers Location); OPTIONS on unknown paths is 404. CORS_ORIGINS matches the Origin header exactly.
- ASSUMPTION (2026-12-08 09:11+0100 by dell26/agent-2): HEAD /r/{slug} behaves like GET (302, records a hit): Fastify exposes HEAD for GET routes and the spec doesn't say HEAD is excluded.
- ASSUMPTION (2026-12-08 09:13+0100 by dell26/agent-2): Resolve sends the stored URL unchanged as Location when it is printable ASCII without spaces, else new URL(url).href (percent-encoded), because Node rejects non-ASCII/CR/LF header values. The url field in the API stays exactly as given.
- ASSUMPTION (2026-12-08 09:20+0100 by dell26/agent-2): A slug path segment over 100 chars on any method answers 404 not_found via Fastify frameworkErrors (before route hooks), so e.g. PUT /r/<101 chars> is 404 not 405. Accepted (CR-7, P3). tbb-signals: requests answered in frameworkErrors bypass route hooks; its request log/metrics must also cover that path (api/src/app.ts frameworkErrors).
- ASSUMPTION (2026-12-08 09:25+0100 by dell26/agent-2): Supersedes the earlier CR-7 assumption: maxParamLength is 16384, so any slug Node's HTTP parser accepts is routed normally (405 for wrong methods, 204 preflight, hooks run). Only slugs >16384 chars (reachable via app.inject or a raised header limit) hit the frameworkErrors 404 fallback; tbb-signals needn't special-case it.
- done by dell26/agent-2: `sh scripts/check.sh` passed in 9s on 934e1fc04; criteria verified 4/4
