---
title: Compose files for three environments
status: done
owner: dell26/agent-1
deps: [tbb-api, tbb-web]
touches: [deploy,api/Dockerfile,web/Dockerfile]
prio: 2
lease_until: 
---
## Goal

The app deploys to DEV/QA/PROD with docker compose the way `docs/testbed-environments.md` section 5
describes, driven by TFP's harness (`testbed/deploy b <env> <version>`).

## Acceptance criteria
- [x] `deploy/compose.yaml` with `db` (Postgres 17, healthcheck, named volume), `migrate`, `seed`
      (`--if-empty`), `api`, `web` and the dependency order of environments.md section 5; `api`
      also on the external network `tfp-testbed-obs`.
  - verified (2026-12-08 09:56+0100 by dell26/agent-1): deploy/compose.yaml: db postgres:17-alpine + pg_isready healthcheck + volume db-data, migrate (db healthy) -> seed --if-empty (migrate completed) -> api (seed completed), web; api on default + external tfp-testbed-obs. docker compose up -d --wait for 3 projects -> all healthy, migrate/seed Exited 0; docker ps shows api on <proj>_default,tfp-testbed-obs; api/test/deploy-compose.test.ts (docker compose config --format json assertions) -> 62 passed
- [x] `deploy/dev.env`, `qa.env`, `prod.env` with the ports and settings of environments.md sections
      2 and 4, all faults off; the version only comes from the deploy (`APP_VERSION`).
  - verified (2026-12-08 09:56+0100 by dell26/agent-1): deploy/{dev,qa,prod}.env: APP_ENV, BASE_URL 818x, CORS_ORIGINS 819x, API_BASE_URL, LOG_LEVEL=info, ports 818x/819x/548x, FAULT_* 0/all, no APP_VERSION/APP_COMMIT (version from shell or --env-file of the deploy; compose fails with :? without it); asserted in deploy-compose.test.ts -> passed; live: curl /config.js on 8191/8192/8193 -> API_BASE_URL 8181/8182/8183
- [x] All three environments up at the same time as separate compose projects, isolated (own
      network, volume, ports): `curl localhost:818<1|2|3>/version` reports the version and env,
      `/r/seed-001` redirects, the frontend on `819<1|2|3>` lists links. Use TFP's `testbed/deploy`
      if it exists (`tb-harness`), otherwise the documented `docker compose` command, and say which.
  - verified (2026-12-08 09:56+0100 by dell26/agent-1): No tb-harness here: documented command 'docker compose -p <proj> -f deploy/compose.yaml --env-file deploy/<env>.env --env-file <APP_VERSION=781450438b32 file> up -d --wait' with locally built images (docker build of commit 7814504..., not pushed), projects tfp-testbed-b-dev, tbb-verify-qa, tbb-verify-prod (see assumption) up together: curl localhost:818{1,2,3}/version -> version 781450438b32 env dev/qa/prod; /r/seed-001 -> 302 https://example.com/seed/001 on all three; separate networks <proj>_default and volumes <proj>_db-data, ports bound 127.0.0.1; frontends 819{1,2,3} in headless Firefox (puppeteer-core) -> list renders 50 seed links, 0 console errors; CORS allow-origin http://localhost:8192 on 8182
- [~] Redeploying the same version with `FAULT_ERROR_RATE=1` on QA makes `/r/seed-001` answer 500
      on QA only.
  - skipped (2026-12-08 09:56+0100 by dell26/agent-1): FAULT_ERROR_RATE=1 is passed and applied correctly (sh scripts/deploy/up.sh -p tbb-verify-qa qa 781450438b32 FAULT_ERROR_RATE=1 -> only QA's api/migrate/seed recreated, docker inspect: QA api FAULT_ERROR_RATE=1, DEV/PROD 0; redeploy without it -> 0), but the 500 itself needs fault injection in the app (task tbb-faults, still todo): /r/seed-001 on QA still 302
- ASSUMPTION (2026-12-08 09:49+0100 by dell26/agent-1): tb-harness (testbed/deploy) is not available in this clone, and the shared stack is not running: verified with the documented docker compose command (via scripts/deploy/up.sh and docker compose --env-file deploy/<env>.env --env-file <version file>), with images built locally from a clean commit and not pushed, and the external network tfp-testbed-obs created by hand for the test and removed afterwards
- ASSUMPTION (2026-12-08 09:49+0100 by dell26/agent-1): AGENTS.md forbids touching QA/PROD compose projects by hand, so the three-environment check ran DEV as tfp-testbed-b-dev and QA/PROD as projects tbb-verify-qa/-prod with deploy/qa.env and deploy/prod.env (same ports, settings, isolation); all torn down afterwards
- ASSUMPTION (2026-12-08 09:49+0100 by dell26/agent-1): api gets OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318 (overridable) in compose, not in the env files, because it is the same for every environment (environments.md section 2); api and web have wget healthchecks (/readyz, /config.js) so up --wait waits for readiness; web does not depend on api (section 5 lists no dependency)
- ASSUMPTION (2026-12-08 09:56+0100 by dell26/agent-1): Criterion 4's 500 could not be observed because fault injection (tbb-faults) is not implemented yet; the deploy side (shell FAULT_ERROR_RATE overriding deploy/qa.env for QA only) is verified live and by tests. Re-check the 500 once tbb-faults is done.
- done by dell26/agent-1: `sh scripts/check.sh` passed in 16s on 7c02248fc; criteria verified 3/4, skipped #4
