---
title: Static frontend (list, create, stats)
status: done
owner: dell26/agent-1
deps: [tbb-scaffold]
touches: [web]
prio: 2
lease_until: 
---
## Goal

The static frontend of `docs/testbed-spec.md` section 2 "Frontend", served separately from the API.

## Acceptance criteria
- [x] Three views on Vite + TypeScript without a UI framework: list (paged, 20 per page), create
      (form; shows the new short link or the API's error message), stats of one link (total, last
      hit, 7-day bars). Visual direction with the `frontend-design` skill; nothing beyond these views.
  - verified (2026-12-08 09:16+0100 by dell26/agent-1): web/ is Vite + TS with no UI framework (dependencies: vite, happy-dom dev only); views list (#/, 20 per page via PAGE_SIZE, Newer/Older pager), create (#/new, shows short_url or the API error message at the field), stats (#/links/<slug>: total, last hit, 7 UTC-day bars); visual direction via frontend-design skill (cool paper, navy, cobalt bars, amber today); seen in Chromium: reviews/tbb-web/browser/screenshots/{list,list-mobile,create-ok,create-error,stats-new,stats-seed}.png
- [x] `API_BASE_URL` is read at runtime from `/config.js`, written by the `web` container at start
      from its environment, so one image serves every environment.
  - verified (2026-12-08 09:05+0100 by dell26/agent-1): docker build -f web/Dockerfile . (image shortlinks-web:tbb-web); the same image run with API_BASE_URL set to http://localhost:8181 and to http://localhost:8183 -> GET /config.js returns window.__APP_CONFIG__ = { API_BASE_URL: <that value> } with Cache-Control no-store, container log '40-config-js.sh: wrote ...'; index.html loads /config.js before the app bundle; web/test/config-js.test.ts covers escaping, unset and newline
- [x] Unit tests (Vitest) for the API client and the view logic (paging, error display); in
      `.taskcheck`.
  - verified (2026-12-08 09:17+0100 by dell26/agent-1): sh .taskcheck -> check: ok (lint, typecheck, api 33 passed, web 80 passed in web/test: api.test.ts client, logic.test.ts paging/router/config/format, views.test.ts + views-edge.test.ts paging and error display, config-js.test.ts); npm run coverage -w web -> statements 99.57%, branches 98.5%, lines 100% of web/src
- [x] Checked in a browser against a locally running API (`shortlinks serve` + Postgres with the
      baseline): list shows `seed-*` links, creating a link works, stats show bars. Say how it was
      checked (screenshot path or the tool used).
  - verified (2026-12-08 09:11+0100 by dell26/agent-1): API from origin/wip/tbb-api (5d24fb2, built with api/Dockerfile) migrate + seed --if-empty against postgres:17-alpine, serve with CORS_ORIGINS=http://127.0.0.1:18191; web image (web/Dockerfile) with API_BASE_URL=http://127.0.0.1:18080; headless Chromium via mcr.microsoft.com/playwright:v1.65.2-noble running reviews/tbb-web/browser/check.mjs -> list 20 rows seed-050 first, Page 1 of 3, paging to pages 2 and 3; create with slug -> short link shown; ftp:// -> API invalid_url message at URL field; slug seed-001 -> API invalid_slug message at slug field; after 3 hits the new link's stats show total 3, last hit, 7 bars with today=3; seed-050 stats total 500 (seed hits are in Jan 2026, so its 7-day bars are 0). Screenshots: reviews/tbb-web/browser/screenshots/*.png
- ASSUMPTION (2026-12-08 09:11+0100 by dell26/agent-1): Browser check ran against the unfinished API on origin/wip/tbb-api (tbb-api still in progress), not main; the frontend relies only on the contract (testbed-spec section 2), so a later API change within the contract needs no frontend change
- ASSUMPTION (2026-12-08 09:11+0100 by dell26/agent-1): Hash routing (#/, #/?page=N, #/new, #/links/<slug>) so nginx needs no rewrites; times shown in UTC (stats days are UTC days per the spec)
- ASSUMPTION (2026-12-08 09:11+0100 by dell26/agent-1): Missing/empty API_BASE_URL does not stop the web container; the page shows 'API_BASE_URL is not set' instead. Dev server default (web/public/config.js) is http://localhost:8080 (shortlinks serve default port)
- ASSUMPTION (2026-12-08 09:11+0100 by dell26/agent-1): happy-dom added as web devDependency for DOM view tests (Vitest), no UI framework at runtime
- done by dell26/agent-1: `sh scripts/check.sh` passed in 9s on 1ab414c2c; criteria verified 4/4
