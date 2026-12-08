# Fix Report

Date: 2026-12-08

Task: tbb-deploy - Compose files for three environments

Scope: current task; findings CR-1 and CR-3 of `reviews/tbb-deploy/review.md`, the FAULT name
observation of `reviews/tbb-deploy/tests.md`, and the review note on the usage line /
`FAULT_ROUTES=redirect`, as supplied by the parent worker. Files changed: `scripts/deploy/up.sh`,
`api/test/deploy-compose.test.ts`, `docs/ARCHITECTURE.md`. `deploy/compose.yaml` unchanged.

## Fixed findings

### CR-1 — Stray shell settings silently override deploy/<env>.env

Files changed:
- `scripts/deploy/up.sh`
- `api/test/deploy-compose.test.ts`
- `docs/ARCHITECTURE.md`

Problem:
Compose gives shell variables precedence over `--env-file` for interpolation, so `APP_ENV`,
`BASE_URL`, `CORS_ORIGINS`, `LOG_LEVEL`, `API_PORT`, `WEB_PORT`, `DB_PORT` or `API_BASE_URL`
exported in the deploying shell (the normal local-dev workflow) overrode the environment's env file
without any error.

Fix:
`up.sh` now runs `unset APP_ENV BASE_URL CORS_ORIGINS LOG_LEVEL API_PORT WEB_PORT DB_PORT API_BASE_URL`
before the network check and the compose call. `IMAGE_REGISTRY` and `OTEL_EXPORTER_OTLP_ENDPOINT`
stay deliberate overrides (with `FAULT_*`, `APP_VERSION`, `APP_COMMIT`); the header comment and
docs/ARCHITECTURE.md say so. Compose file semantics unchanged (the harness still interpolates
APP_VERSION, APP_COMMIT, FAULT_*). The fake `docker` in the tests now also records these settings and
the two overrides as seen by compose. New tests: a shell with `APP_ENV=dev` and all other settings
set to local-dev values, deploying `qa`, passes only `APP_VERSION`/`APP_COMMIT` to compose; a shell
with `IMAGE_REGISTRY` and `OTEL_EXPORTER_OTLP_ENDPOINT` passes both through.

Validation:
- `cd api && npx vitest run test/deploy-compose.test.ts` — Pass (62 tests)

### CR-3 — Network preflight hard-wired to the docker CLI

Files changed:
- `scripts/deploy/up.sh`
- `api/test/deploy-compose.test.ts`
- `docs/ARCHITECTURE.md`

Problem:
The network check always called `docker network inspect`, although the header advertises
`COMPOSE=podman-compose`; on a Podman-only machine the script reported a missing network.

Fix:
The check uses `"${CONTAINER_CLI:-docker}" network inspect tfp-testbed-obs` (the project's existing
name for the container CLI), and the hint prints `${CONTAINER_CLI:-docker} network create ...`.
Documented in the header and in docs/ARCHITECTURE.md. New tests: `CONTAINER_CLI=podman` runs the
check with a fake `podman` (docker not used for it), and the missing-network hint names `podman`.

Validation:
- `cd api && npx vitest run test/deploy-compose.test.ts` — Pass

### TW-1 — FAULT_ argument filter accepts undocumented names

Files changed:
- `scripts/deploy/up.sh`
- `api/test/deploy-compose.test.ts`

Problem:
The glob `FAULT_[A-Z_]*=*` accepted names such as `FAULT_Xabc=1` or `FAULT_FOO=1`; a name that is not
a shell identifier failed inside `export` with a shell error instead of the usage message.

Fix:
Only `FAULT_ERROR_RATE`, `FAULT_LATENCY_MS`, `FAULT_LATENCY_JITTER_MS`, `FAULT_SLOW_QUERY_MS` and
`FAULT_ROUTES` (`=<value>`) are accepted; anything else exits 2 with an error naming them and the
usage line. New rejection cases: `FAULT_FOO=1`, `FAULT_Xabc=1`, `FAULT_error_rate=1`,
`FAULT_LATENCY=1`, `FAULT_ROUTES_X=all`, `FAULT_-X=1`; plus a positive test that all five documented
names are passed to compose.

Validation:
- `cd api && npx vitest run test/deploy-compose.test.ts` — Pass

### RN-1 — Invalid version exits 2 without the usage line; invalid FAULT_ROUTES value in tests

Files changed:
- `scripts/deploy/up.sh`
- `api/test/deploy-compose.test.ts`

Problem:
An invalid version printed only the error and exited 2, unlike the other bad-argument paths that
print the usage line. The tests used `FAULT_ROUTES=redirect`, which is not a valid value
(testbed-spec section 5: `all` or `resolve`).

Fix:
The version check now calls `usage` (still exit 2). The bad-argument test table now asserts that the
exact usage line is on stderr for every case (previously it only matched `^(up|usage): `). All four
`redirect` occurrences in the tests are now `resolve`.

Validation:
- `cd api && npx vitest run test/deploy-compose.test.ts` — Pass

## Not fixed

### CR-2 — Criterion 4 cannot be verified within this task

Status:
Out of scope

Reason:
Not supplied to the fixer; it concerns how the parent records evidence (`tasks.py verify --skip`),
which is TFP task state owned by the parent worker. No code change involved.

## Validation summary

Focused tests:
- `cd api && npx vitest run test/deploy-compose.test.ts` — Pass (1 file, 62 tests; was 51)

Full test suite:
- run by `sh .taskcheck` — Pass (api 9 files / 405 tests, web 5 files / 80 tests)

Lint/type-check/build:
- `sh .taskcheck` (board check, ESLint, tsc --noEmit) — Pass

`.taskcheck`:
- Pass

Regression note: the new tests were not executed against the previous `up.sh` (swapping the file was
not permitted in this session). By inspection they fail on it: the previous script did not unset
`APP_ENV` and friends (stray-settings test), always called `docker` for the check (`CONTAINER_CLI`
tests), accepted `FAULT_FOO=1` etc. (exit 0 instead of 2), and printed no usage line for bad versions.

Remaining unresolved findings:
0 of the supplied findings (CR-2 left to the parent, see above)

## Final status

All validated findings fixed and validation passed.
