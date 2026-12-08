---
title: TypeScript workspaces skeleton, check with lint, typecheck and tests against Postgres
status: done
owner: dell26/agent-1
deps: []
touches: [package.json,package-lock.json,.nvmrc,tsconfig.base.json,eslint.config.js,api/package.json,api/tsconfig.json,api/src/cli.ts,api/test/setup.ts,api/test/smoke.test.ts,api/Dockerfile,web/package.json,web/tsconfig.json,web/Dockerfile,scripts/check.sh,.taskcheck,.dockerignore,docs/ARCHITECTURE.md]
prio: 1
lease_until: 
---
## Goal

Every later task has one fast check: lint, typecheck and tests, the API tests against a real,
disposable Postgres.

## Acceptance criteria
- [x] npm workspaces `api/` and `web/`, Node 24 pinned (`.nvmrc`, `engines`), TypeScript strict,
      ESLint, Vitest with `@vitest/coverage-v8`; `package-lock.json` committed.
  - verified (2026-12-08 08:59+0100 by dell26/agent-1): inspected package.json (workspaces api, web; engines node >=24 <25), .nvmrc=24, tsconfig.base.json strict, eslint.config.js (typescript-eslint type-aware), vitest 5.1.2 + @vitest/coverage-v8 5.1.2, package-lock.json committed; npm ci on clean clone /tmp/tbb-clean-1 -> ok
- [x] `api`: a `shortlinks` CLI with `serve`, `migrate`, `seed` (stubs that exit non-zero with "not
      implemented" are fine except `serve`, which answers `/healthz`, on Fastify).
  - verified (2026-12-08 08:59+0100 by dell26/agent-1): docker run tbb-api:scaffold (serve) + curl 127.0.0.1:18080/healthz -> 200 {"status":"ok"} (Fastify); docker run tbb-api:scaffold migrate -> exit 1 'shortlinks migrate: not implemented'; api/test/cli.test.ts covers serve/migrate/seed/unknown -> pass
- [x] API test setup starts a disposable Postgres 17 container (Docker) once per run and gives tests
      an empty database; one smoke test uses it.
  - verified (2026-12-08 08:59+0100 by dell26/agent-1): api/test/setup.ts globalSetup starts postgres:17-alpine via docker once per run; smoke.test.ts checks server_version_num 17xxxx and no tables in the DB from createTestDatabase(); npm test -w api -> pass; docker ps --filter label=tfp-testbed-b=test-postgres afterwards -> empty
- [x] `scripts/check.sh` runs lint, `tsc --noEmit` and tests of both workspaces; `.taskcheck` calls
      it. It passes on a clean clone and takes < 2 min (time recorded in the evidence).
  - verified (2026-12-08 08:59+0100 by dell26/agent-1): git clone to /tmp/tbb-clean-1, sh .taskcheck (board check, npm ci, eslint, tsc --noEmit both workspaces, vitest both) -> check: ok, rc=0, 6 s; at final a4f8a8b sh .taskcheck -> pass (~7.5 s)
- [x] `api/Dockerfile` (entrypoint `shortlinks`, default command `serve`, non-root) and
      `web/Dockerfile` (nginx serving the built files) build with `docker build`.
  - verified (2026-12-08 08:59+0100 by dell26/agent-1): docker build -f api/Dockerfile . -> built; inspect: Entrypoint [shortlinks] Cmd [serve] User node, docker exec id -> uid=1000(node); docker build -f web/Dockerfile . -> built (nginx-unprivileged), curl 127.0.0.1:18090/ -> built index.html with /assets/index-*.js
- [x] `docs/ARCHITECTURE.md`: install (Linux/macOS), run, test, coverage command (where the report
      goes), env vars of `docs/testbed-spec.md` section 6.
  - verified (2026-12-08 08:59+0100 by dell26/agent-1): docs/ARCHITECTURE.md written: install Linux/macOS, run, test, coverage (npm run coverage -> api/coverage, web/coverage; ran it via test-writer -> pass), env vars of testbed-spec section 6 + FAULT_*

## Notes
- Project `SPEC.md` "Stack" and "Layout".
- ASSUMPTION (2026-12-08 08:54+0100 by dell26/agent-1): Test Postgres is started with the plain docker CLI (no testcontainers dependency) in Vitest globalSetup; each test gets an empty DB via createTestDatabase() (CREATE DATABASE ... TEMPLATE template0). TEST_DATABASE_URL skips the container (CI service), CONTAINER_CLI=podman for Podman.
- ASSUMPTION (2026-12-08 08:54+0100 by dell26/agent-1): web image uses nginxinc/nginx-unprivileged (listens on 8080, non-root); /config.js injection of API_BASE_URL is left to tbb-web (its acceptance criterion), compose maps the port (tbb-deploy).
- ASSUMPTION (2026-12-08 08:54+0100 by dell26/agent-1): API image runs compiled JS (tsc -> api/dist) with /usr/local/bin/shortlinks symlinked to dist/cli.js; locally 'npm run -w api cli' runs the TS source via tsx. Fastify logger is off until tbb-signals adds pino JSON logs.
- done by dell26/agent-1: `sh scripts/check.sh` passed in 7s on 202545985; criteria verified 6/6
