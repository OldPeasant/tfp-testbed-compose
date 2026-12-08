# Code Review

Date: 2026-12-08

Task: tbb-deploy - Compose files for three environments

Scope: committed changes of the task, `git diff 3e1ae894..59e3625` (deploy/compose.yaml, deploy/dev.env, deploy/qa.env, deploy/prod.env, scripts/deploy/up.sh, docs/ARCHITECTURE.md). The untracked `api/test/deploy-compose.test.ts` (test-writer work in progress) is not part of the reviewed scope.

Requirements:
- tasks/tbb-deploy.md acceptance criteria 1-4 and the recorded assumptions (`python tasks.py assumptions`)
- docs/testbed-environments.md sections 2-6 (authoritative, read-only)
- docs/testbed-spec.md sections 5-6 (authoritative, read-only)
- AGENTS.md project notes (no logic in compose files beyond wiring, 127.0.0.1 bindings), docs/ARCHITECTURE.md, docs/QUALITY.md

Git range:
- Branch: main
- HEAD: 59e3625ec6864e94f0f0b31b53f1cbeeaf6603ab
- Base/start: 3e1ae894aacd153a4ab0be16cfa2665419b22dab
- Commits reviewed: 2 (727d2a4, 59e3625)

Summary: 0 P0, 0 P1, 2 P2, 1 P3

## What was checked

- Section 5 wiring: `migrate` depends on `db` `service_healthy`; `seed` (`seed --if-empty`) on `migrate` `service_completed_successfully`; `api` on `seed` `service_completed_successfully`; `web` has no dependency; one-shots use `restart: "no"`, long-running services `unless-stopped`. Matches the compose paragraph of section 5.
- FAULT_* are taken by `${FAULT_X:-default}` interpolation in the shared `x-app-env` anchor, no `env_file:` anywhere, so shell variables passed by the harness override `--env-file` (section 5, last bullet; section 6).
- Harness compatibility: only `APP_VERSION` (required, `:?`), `APP_COMMIT` (default `unknown`) and `FAULT_*` must come from the shell; everything else is in `deploy/<env>.env`, which carries no `APP_VERSION`/`APP_COMMIT` and has all faults off (section 4).
- Ports: api 818x, web 819x, db 548x, each published on `127.0.0.1` only (section 2); `BASE_URL`, `CORS_ORIGINS`, `API_BASE_URL` per section 2.
- Images `${IMAGE_REGISTRY:-localhost:5001}/tfp-testbed-b/{api,web}:${APP_VERSION}`; migrate, seed and api use the same api image (section 3, build once).
- `api` joins `default` and external `tfp-testbed-obs`; top-level `networks:` declares `default: {}` (podman-compose note, section 2). `OTEL_EXPORTER_OTLP_ENDPOINT` defaults to `http://otel-collector:4318`.
- Postgres 17 (`postgres:17-alpine`) with `pg_isready` healthcheck and named volume `db-data`. Both images are Alpine based (`node:24-alpine`, `nginx-unprivileged:1-alpine`), so the busybox `wget` healthchecks of api (`/readyz`) and web (`/config.js`) are available.
- Live state (read-only `docker ps -a`, `docker network ls`, `docker volume ls`): projects tfp-testbed-b-dev, tbb-verify-qa and tbb-verify-prod run side by side, each with its own `<project>_default` network and `<project>_db-data` volume, all ports on 127.0.0.1, one-shots `Exited (0)`, api/web/db `healthy`. After the QA fault redeploy, QA's db and web kept their creation time (09:47:51) while api, migrate and seed were recreated (09:48:57). curl, `docker inspect` and `docker compose config` were not permitted in this review session, so the HTTP results rely on the parent's evidence.
- up.sh: `set -eu`, runs from the repo root, validates env and the 12-hex version, only accepts `FAULT_*=` trailing arguments, preflights the external network, `--wait-timeout 120` matches the 2-minute limit of section 5 step 5.

## P0 Critical

None.

## P1 High

None.

## P2 Medium

- [ ] **CR-1 | Any setting in the deploy's shell silently overrides deploy/<env>.env, not only FAULT_***
    - File: `deploy/compose.yaml:10-23`, `deploy/compose.yaml:67`, `deploy/compose.yaml:69`, `deploy/compose.yaml:86-89`; `scripts/deploy/up.sh:49-64`
    - Category: Correctness
    - Problem: Every environment setting is read by `${...}` interpolation (`APP_ENV`, `BASE_URL`, `CORS_ORIGINS`, `LOG_LEVEL`, `API_PORT`, `WEB_PORT`, `DB_PORT`, `API_BASE_URL`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `IMAGE_REGISTRY`). Compose gives shell variables precedence over `--env-file` for interpolation, so these are overridden by whatever the invoking shell happens to export, exactly like FAULT_*. docs/ARCHITECTURE.md (Run, Settings) tells developers to run the API locally with these same variable names (`APP_ENV`, `BASE_URL`, `LOG_LEVEL`, `OTEL_EXPORTER_OTLP_ENDPOINT`, ...), so exporting them in a shell is the normal local workflow. `scripts/deploy/up.sh qa <version>` from such a shell deploys QA with e.g. `APP_ENV=dev` (wrong `/version` env, wrong Prometheus/Loki identity, and `seed --reset` no longer refuses in QA), `BASE_URL` pointing at another port, or `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318` (no traces from inside the container). up.sh neither clears these nor checks `/version` afterwards, and `up -d --wait` still exits 0.
    - Why it matters: The contract (section 5) intends the shell to override only `APP_VERSION`, `APP_COMMIT` and `FAULT_*`; section 4 makes `deploy/<env>.env` the source of every other setting. A leaked variable produces a wrongly configured QA/PROD without any error, which is exactly the kind of mistake the env files exist to prevent.
    - Suggested fix: In up.sh, unset the non-deploy settings before calling compose (e.g. `unset APP_ENV BASE_URL CORS_ORIGINS LOG_LEVEL API_PORT WEB_PORT DB_PORT API_BASE_URL OTEL_EXPORTER_OTLP_ENDPOINT IMAGE_REGISTRY`, or run compose under `env -u ...`), and/or after `up` check that `/version` on `127.0.0.1:$API_PORT` reports the version and env (section 5 step 5). Mention the precedence in the compose header comment so the harness side is aware too. Add a test case (shell `APP_ENV=dev` + `up.sh qa` still yields `APP_ENV=qa`).

- [ ] **CR-2 | Criterion 4 cannot be verified within this task and must not be ticked from the env-propagation evidence**
    - File: `tasks/tbb-deploy.md:24-25`
    - Category: Tests
    - Problem: Criterion 4 requires `/r/seed-001` to answer 500 on QA after a redeploy with `FAULT_ERROR_RATE=1`. The 500 is implemented by `tbb-faults` (status `todo`), which is not among this task's deps (`tbb-api`, `tbb-web`). The live evidence shows only that QA's api was recreated with the variable while DEV/PROD were untouched; it does not show the 500.
    - Why it matters: AGENTS.md "Evidence": a criterion is met only when it was seen working. Recording the propagation check as the criterion's evidence would claim behaviour nobody observed.
    - Suggested fix: Record criterion 4 with `python tasks.py verify tbb-deploy 4 --skip "<500 needs tbb-faults (todo); verified only that FAULT_ERROR_RATE=1 reaches QA's api and recreates only QA>"` plus an `assume` line, or have a human add the dependency / a follow-up check after tbb-faults lands. Parent's decision.

## P3 Low

- [ ] **CR-3 | up.sh's COMPOSE override advertises podman-compose but the preflight always calls the docker CLI**
    - File: `scripts/deploy/up.sh:13`, `scripts/deploy/up.sh:56-60`
    - Category: Quality
    - Problem: The header documents `COMPOSE=podman-compose`, but the network check is hard-wired to `docker network inspect tfp-testbed-obs`. On a Podman-only machine (no `docker` binary) the check fails and the script reports "the external network tfp-testbed-obs is missing", which is misleading; the path is untested.
    - Why it matters: A documented option that fails with a wrong diagnosis costs debugging time.
    - Suggested fix: Use a container CLI variable for the preflight (the project already uses `CONTAINER_CLI` for the tests, docs/ARCHITECTURE.md), or distinguish "docker not found" from "network missing", or drop the podman-compose example from the header.

## Notes for the parent (not findings)

- The QA fault redeploy recreated `migrate` and `seed` as well as `api` (they share the `x-app-env` anchor including FAULT_*), see container creation times above. That is harmless (one-shots re-run idempotently, db and web untouched), but evidence wording such as "recreated only QA's api" should say "only QA's api and one-shots; db and web untouched".
- The untracked `api/test/deploy-compose.test.ts` (outside the reviewed scope) expects the usage line on stderr for invalid versions (`version too short`, `version in upper case`, `version is a branch name`, ...), but `up.sh:37-40` prints only `up: version must be 12 lowercase hex characters` and exits 2 without calling `usage`. Those cases will fail as written unless the test or the script changes. The same file uses `FAULT_ROUTES=redirect`, which is not a valid value per testbed-spec section 5 (`all` or `resolve`); it only exercises interpolation there, but a valid value would be less confusing.
- Committed scope has no automated test of the compose file or up.sh; the test-writer's pending file covers it once committed.

## Review conclusion

Material issues found; fix before completing the task. The compose wiring itself matches environments.md section 5 and the image, port and network rules of sections 2-3. CR-1 should be fixed (or explicitly accepted with a reason) and CR-2 resolved by recording criterion 4 as skipped, not as passed.
