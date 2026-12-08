# Code Review

Date: 2026-12-08

Task: tbb-scaffold - TypeScript workspaces skeleton, check with lint, typecheck and tests against Postgres

Scope: committed task changes 6fa712778a0eb189309bdc065378b5d2345a7181..a4f8a8b33c21a8649bb65d95cedf1001cc3d04f1 (commits 2acf55d, 5b8469f, a4f8a8b). First pass covered 2acf55d and 5b8469f; this re-review adds a4f8a8b (test files only: `api/test/cli.test.ts`, `api/test/db.test.ts`, `web/test/mount.test.ts`, plus review/test reports). Production code is unchanged since the first pass.

Requirements:
- tasks/tbb-scaffold.md acceptance criteria and recorded assumptions
- SPEC.md "Stack", "Layout", "Commands"
- docs/testbed-spec.md section 6 (settings), section 7 (tests against a real Postgres)
- docs/testbed-environments.md (ports for project b, used by the documentation examples)
- AGENTS.md project notes, docs/QUALITY.md

Git range:
- Branch: main
- HEAD: a4f8a8b33c21a8649bb65d95cedf1001cc3d04f1
- Base/start: 6fa712778a0eb189309bdc065378b5d2345a7181
- Commits reviewed: 3

Summary: 0 P0, 0 P1, 0 P2, 2 P3

## Method

Read the full diff (excluding the lockfile body) and every changed file in full: root `package.json`,
`.nvmrc`, `tsconfig.base.json`, `eslint.config.js`, `.dockerignore`, `.gitignore`,
`scripts/check.sh`, `.taskcheck`, `api/` (package.json, tsconfigs, vitest config, `src/app.ts`,
`src/cli.ts`, `test/setup.ts`, `test/db.ts`, `test/smoke.test.ts`, Dockerfile), `web/` (package.json,
tsconfig, vite config, index.html, `src/main.ts`, test, Dockerfile) and `docs/ARCHITECTURE.md`.
Checked the lockfile for the resolved versions (typescript 6.0.3, vitest 5.1.2, vite 8.4.1,
fastify 5.12.8, tsx 4.23.15, `@testbed/api` and `@testbed/web` as workspace links) and the
typescript-eslint 8.75.0 peer range (`typescript >=4.8.4 <6.1.0`, satisfied by the lockfile).
Read-only inspection only. Running commands was not permitted in this session, so the reviewer
relied on the parent's reported runs (`sh .taskcheck` on a clean clone in 6 s, both `docker build`s,
container smoke checks) and did not repeat them.

Criteria checked:
1. Workspaces `api`/`web`, `.nvmrc` 24, `engines` `>=24 <25` on root and both workspaces, `strict`
   (plus `noUncheckedIndexedAccess`), ESLint flat config with type-aware typescript-eslint, Vitest and
   `@vitest/coverage-v8`, lockfile committed: met.
2. `shortlinks` CLI with `serve` (Fastify, `/healthz` -> 200 `{"status":"ok"}`), `migrate`/`seed`
   stubs exiting 1 with "not implemented", unknown command exits 2 with usage: met. The entrypoint
   check (`realpathSync(argv[1])` vs `import.meta.url`) works through the image symlink
   `/usr/local/bin/shortlinks`, the npm bin link and `tsx src/cli.ts`.
3. Vitest globalSetup starts one `postgres:17-alpine` container per run (tmpfs, random
   `127.0.0.1` port, removed in teardown and on setup failure), `createTestDatabase()` gives an empty
   database from `template0`, the smoke test asserts major version 17 and no tables: met. Readiness
   polling cannot succeed early on the image's init-time temporary server (it listens on the Unix
   socket only). Concurrent runs by several agents on one Docker daemon do not collide (unique
   container, random port, random database names, no global cleanup by label).
4. `scripts/check.sh` runs board check, `npm ci` when `node_modules` is missing or the lockfile is
   newer, `eslint .`, `tsc --noEmit` in both workspaces, tests in both workspaces; `.taskcheck` calls
   it: met (timing to be recorded by the parent with `verify`).
5. `api/Dockerfile`: multi-stage, production deps only, compiled JS, entrypoint `shortlinks`,
   command `serve`, `USER node`; `web/Dockerfile`: Vite build served by nginx-unprivileged: met.
6. `docs/ARCHITECTURE.md`: install (Linux/macOS), run, test, coverage command and report location
   (`api/coverage/`, `web/coverage/`, Git-ignored), every section 6 setting with project b example
   values matching docs/testbed-environments.md: met.

No secrets or credentials are in the diff (the only password is the throwaway `test` of the
disposable test container).

### Re-review of a4f8a8b (tests added by the test-writer)

Read the three new test files in full against `api/src/cli.ts`, `api/test/db.ts`, `api/test/setup.ts`,
`web/src/main.ts`, the existing `web/test/main.test.ts` and both Vitest configs; confirmed with
`git diff --stat 5b8469f..a4f8a8b` that no production or configuration file changed. Did not re-run the
suite; the parent reports `sh .taskcheck` passing at a4f8a8b and the test report records 7.5 s.

- Correctness: the `parsePort` cases match the implementation (decimal digits only, 1..65535,
  default 8080 for unset/empty). Dispatch tests assert exact stderr text and return codes. The
  subprocess tests run `node --import tsx` directly (no wrapper process), so SIGTERM reaches the CLI
  itself and exit code 0 really comes from the handler in `serve`; the readiness poll cannot win
  before the handlers are installed because they are registered in the same continuation as
  `app.listen`. The symlink test resolves through `realpathSync` as the image symlink does.
  `db.test.ts` checks per-call isolation, URL credentials/host and `DROP ... WITH (FORCE)` with an
  open connection (the terminated client has an `error` listener, so no unhandled error).
  `mount.test.ts` resets modules before the import, so the top-level mount code runs against its stub.
- Leaks: in-process `serve` captures the SIGTERM/SIGINT handlers instead of installing them on the
  worker and mocks `process.exit`; both are restored in `afterEach`. Subprocesses have a 20 s SIGKILL
  guard (below the 30 s test timeout) and are stopped in `finally`; the symlink temp dir is removed
  in `finally`; every test database is dropped in `finally`. No new container is started (the tests
  use the run's single Postgres from `setup.ts`). Only on an assertion failure in the in-process
  `serve` test does its Fastify server stay open until the Vitest worker exits; this is a failure-path
  only effect and not reported as a finding.
- Flakiness and speed: `freePort` has the usual small close-then-reuse window, acceptable for a test
  helper; readiness is polled rather than slept. Five short subprocesses add about 2 s; the check
  stays well under the 2 min budget.

No new findings.

## P0 Critical

None.

## P1 High

None.

## P2 Medium

None.

## P3 Low

- [ ] **CR-1 | Test Postgres container leaks when the test run is killed**
    - File: `api/test/setup.ts:50`
    - Category: Quality
    - Problem: the container is started `--detach --rm` and removed only by the teardown function
      returned at line 75 (or the catch block). If the Vitest process is killed before teardown
      (for example `tasks.py done` killing `.taskcheck` at its 15 min timeout, a SIGKILL, or a crashed
      run), the Postgres container keeps running indefinitely. The `tfp-testbed-b=test-postgres` label
      is set but nothing uses it to reap stale containers.
    - Why it matters: several agents run the check on the same Docker daemon many times a day;
      orphaned containers accumulate memory and ports until someone removes them by hand.
    - Suggested fix: keep the per-run design (no global cleanup, which would kill other agents'
      runs), but make orphans self-limiting, e.g. label the container with its start time and remove
      only labelled containers older than a generous age (such as 1 h) at setup, or document
      `docker rm -f $(docker ps -q --filter label=tfp-testbed-b=test-postgres)` in
      docs/ARCHITECTURE.md "Test".

- [ ] **CR-2 | ARCHITECTURE.md describes `/config.js` injection as existing behaviour**
    - File: `docs/ARCHITECTURE.md:101`
    - Category: Quality
    - Problem: the doc says the frontend container's `API_BASE_URL` is "injected at container start
      as `/config.js`", but `web/Dockerfile` serves only the built files; the injection is deferred
      to tbb-web by a recorded assumption. Similarly line 20 says CI calls `scripts/check.sh`, and no
      workflow exists yet.
    - Why it matters: someone running the documented `docker build`/`docker run` of the web image
      with `API_BASE_URL` set will expect it to take effect; the doc is the run guide for later tasks.
    - Suggested fix: mark these as pending ("added by tbb-web", "CI: added by the CI task") or leave
      them out until the tasks that implement them update the doc.

## Review conclusion

No material issues found. The new tests in a4f8a8b are correct, clean up after themselves and add no
findings. The two P3 items (CR-1, CR-2) are optional cleanups and do not block completing the task.
