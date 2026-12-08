# Code Review

Date: 2026-12-08

Task: tbb-scaffold - TypeScript workspaces skeleton, check with lint, typecheck and tests against Postgres

Scope: committed task changes 6fa712778a0eb189309bdc065378b5d2345a7181..5b8469f2a336c9cac1c7ea72f32233f65755fd6d (commits 2acf55d, 5b8469f). Uncommitted test-writer changes were left out.

Requirements:
- tasks/tbb-scaffold.md acceptance criteria and recorded assumptions
- SPEC.md "Stack", "Layout", "Commands"
- docs/testbed-spec.md section 6 (settings), section 7 (tests against a real Postgres)
- docs/testbed-environments.md (ports for project b, used by the documentation examples)
- AGENTS.md project notes, docs/QUALITY.md

Git range:
- Branch: main
- HEAD: 5b8469f2a336c9cac1c7ea72f32233f65755fd6d
- Base/start: 6fa712778a0eb189309bdc065378b5d2345a7181
- Commits reviewed: 2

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

No material issues found. The two P3 items are optional cleanups and do not block completing the
task.
