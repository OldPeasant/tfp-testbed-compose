# Architecture: how to install, run, test

What to build is in `SPEC.md` and the contract `docs/testbed-spec.md`; this file is how the repo is
put together and how to work with it.

## Layout

| Path | What |
|---|---|
| `package.json`, `package-lock.json` | npm workspaces `api` and `web`; shared dev tools (TypeScript, ESLint, Vitest) |
| `.nvmrc`, `engines` | Node 24 |
| `tsconfig.base.json` | strict TypeScript settings, extended by each workspace |
| `eslint.config.js` | ESLint (typescript-eslint, type-aware) for both workspaces |
| `api/src/cli.ts` | the `shortlinks` CLI (`serve`, `migrate`, `seed`), entrypoint of the API image |
| `api/src/app.ts` | `buildApp()`: the Fastify app without listening (tests use `app.inject()`) |
| `api/migrations/` | SQL migrations |
| `api/test/` | Vitest; `setup.ts` starts the disposable Postgres, `db.ts` hands out empty databases |
| `web/` | Vite + TypeScript static frontend: `web/src/` (`api.ts` client, `views/` list/create/stats, hash routes `#/`, `#/new`, `#/links/<slug>`), tests in `web/test/` (happy-dom) |
| `web/docker/` | nginx site and the start script that writes `/config.js` from `API_BASE_URL` |
| `api/Dockerfile`, `web/Dockerfile` | images; build context is the repo root |
| `deploy/compose.yaml`, `deploy/<env>.env` | one environment (db, migrate, seed, api, web) and the settings of DEV/QA/PROD |
| `scripts/deploy/up.sh` | the documented compose deploy command, for machines without TFP's harness |
| `scripts/check.sh` | the project check (`.taskcheck` and CI call it) |

## Install (Linux, macOS)

Needs Node 24 (with npm), Docker (for the API tests and images) and Python 3 (for `tasks.py`).

```sh
nvm install        # or any Node 24 install; .nvmrc says 24
npm ci             # installs both workspaces from package-lock.json
```

On macOS, Docker Desktop (or colima) works; the test setup only uses the `docker` CLI and a port
published on `127.0.0.1`. With Podman, set `CONTAINER_CLI=podman`.

## Run

```sh
npm run -w api cli -- serve            # API on PORT (default 8080), TypeScript run directly (tsx)
npm run -w api cli -- migrate          # apply migrations
npm run -w api cli -- seed --if-empty  # baseline dataset (seed --reset: only with APP_ENV=dev)
npm run -w web dev                     # frontend dev server (Vite)
```

Built and in containers (build context is the repo root):

```sh
docker build -t shortlinks-api -f api/Dockerfile .   # entrypoint shortlinks, default command serve, user node
docker build -t shortlinks-web -f web/Dockerfile .   # nginx (unprivileged) serving web/dist on port 8080
docker run --rm -p 127.0.0.1:8080:8080 shortlinks-api
docker run --rm shortlinks-api migrate
```

The deployed stack (`deploy/compose.yaml`, DEV/QA/PROD) is described in
`docs/testbed-environments.md` section 5. Deploys normally go through TFP's harness
(`testbed/deploy b <env> <version>`). Without it, `scripts/deploy/up.sh` runs the same documented
command for images that already exist (locally or in `localhost:5001`) and needs the external network
`tfp-testbed-obs` (the shared stack creates it):

```sh
docker build -f api/Dockerfile -t localhost:5001/tfp-testbed-b/api:<version> .
docker build -f web/Dockerfile -t localhost:5001/tfp-testbed-b/web:<version> .
sh scripts/deploy/up.sh dev <version>                        # project tfp-testbed-b-dev, ports 8181/8191/5481
sh scripts/deploy/up.sh qa <version> FAULT_ERROR_RATE=1      # a fault for this deploy only
sh scripts/deploy/up.sh -p my-test qa <version>              # another compose project name
```

`deploy/<env>.env` holds the settings of each environment (ports, `BASE_URL`, `CORS_ORIGINS`,
`API_BASE_URL`, `LOG_LEVEL`, all `FAULT_*` off); `APP_VERSION`/`APP_COMMIT` come from the deploy.
Compose lets shell variables override `--env-file`, so `up.sh` unsets those settings before calling
compose; only `FAULT_*` (the five documented names), `IMAGE_REGISTRY` and
`OTEL_EXPORTER_OTLP_ENDPOINT` from the shell override them on purpose. `COMPOSE` replaces the compose
command (e.g. `podman-compose`) and `CONTAINER_CLI` the CLI of the network check (default `docker`).

## Test

```sh
sh .taskcheck          # = scripts/check.sh: board check, npm ci if needed, lint, tsc --noEmit, tests
npm run lint           # ESLint only
npm run typecheck      # tsc --noEmit in both workspaces
npm test               # Vitest in both workspaces
npm test -w api        # one workspace
```

API tests run against a real Postgres 17: Vitest's global setup (`api/test/setup.ts`) starts one
disposable `postgres:17-alpine` container per run (data on tmpfs, port published on a random
`127.0.0.1` port) and removes it afterwards. A test gets its own empty database with
`createTestDatabase()` from `api/test/db.ts` (and drops it with `drop()`). Set
`TEST_DATABASE_URL` to an admin URL of an existing Postgres (e.g. a CI service) to skip the
container. No SQLite, no database mocks (testbed-spec section 7).

## Coverage

```sh
npm run coverage            # both workspaces
npm run coverage -w api     # one workspace
```

Vitest with `@vitest/coverage-v8`, covering `src/**`. A text summary is printed; the reports go to
`api/coverage/` and `web/coverage/` (`index.html` for the HTML report, `coverage-summary.json`).
Both are Git-ignored.

## Settings (environment variables)

From `docs/testbed-spec.md` section 6 (and section 5 for faults). All are read at startup.

| Variable | Example | Meaning |
|---|---|---|
| `APP_ENV` | `dev`, `qa`, `prod` | environment; `seed --reset` refuses unless `dev` |
| `APP_VERSION` | `3f9c2a1b7d4e` | version, set by the deploy |
| `APP_COMMIT` | full sha | commit the image was built from |
| `TESTBED_PROJECT` | `b` | which demo project |
| `DATABASE_URL` | `postgres://shortlinks:shortlinks@localhost:5481/shortlinks` | database (never logged) |
| `BASE_URL` | `http://localhost:8181` | prefix of `short_url` |
| `PORT` | `8080` | HTTP port (default `8080`) |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |
| `CORS_ORIGINS` | `http://localhost:8191` | allowed origins, comma-separated, default none |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | `http://otel-collector:4318` | OTLP/HTTP; unset = no trace export |
| `FAULT_ERROR_RATE`, `FAULT_LATENCY_MS`, `FAULT_LATENCY_JITTER_MS`, `FAULT_SLOW_QUERY_MS`, `FAULT_ROUTES` | `0` | fault injection, all off by default (section 5) |

Frontend container: `API_BASE_URL` (e.g. `http://localhost:8181`), written at container start to
`/config.js` (`window.__APP_CONFIG__`) by `web/docker/40-config-js.sh`, so one image serves every
environment. The dev server uses `web/public/config.js` (`http://localhost:8080`). The API must
list the frontend's origin in `CORS_ORIGINS`.

Test-only: `TEST_DATABASE_URL` (use an existing Postgres), `CONTAINER_CLI` (default `docker`).
