---
title: Static frontend (list, create, stats)
status: in_progress
owner: dell26/agent-1
deps: [tbb-scaffold]
touches: [web]
prio: 2
lease_until: 2026-12-08T08:30:20Z
---
## Goal

The static frontend of `docs/testbed-spec.md` section 2 "Frontend", served separately from the API.

## Acceptance criteria
- [ ] Three views on Vite + TypeScript without a UI framework: list (paged, 20 per page), create
      (form; shows the new short link or the API's error message), stats of one link (total, last
      hit, 7-day bars). Visual direction with the `frontend-design` skill; nothing beyond these views.
- [x] `API_BASE_URL` is read at runtime from `/config.js`, written by the `web` container at start
      from its environment, so one image serves every environment.
  - verified (2026-12-08 09:05+0100 by dell26/agent-1): docker build -f web/Dockerfile . (image shortlinks-web:tbb-web); the same image run with API_BASE_URL set to http://localhost:8181 and to http://localhost:8183 -> GET /config.js returns window.__APP_CONFIG__ = { API_BASE_URL: <that value> } with Cache-Control no-store, container log '40-config-js.sh: wrote ...'; index.html loads /config.js before the app bundle; web/test/config-js.test.ts covers escaping, unset and newline
- [ ] Unit tests (Vitest) for the API client and the view logic (paging, error display); in
      `.taskcheck`.
- [ ] Checked in a browser against a locally running API (`shortlinks serve` + Postgres with the
      baseline): list shows `seed-*` links, creating a link works, stats show bars. Say how it was
      checked (screenshot path or the tool used).
