# Test Report

Date: 2026-12-08

Task: tbb-web - Static frontend (list, create, stats)

Scope: base `ed98c13df85a3d1afc3208815cc61f388cf5f7f6` .. final code revision `1846d6c` as given by the parent worker (re-run after the TW-1 fix and the `style.css` bar row height change). HEAD moved several times during this pass (the agent runner rewrites the `tasks/` commits: seen `1846d6c`, `5e60d7796e776641dc911e4bc88881be2ffa76de`, `ded41a0083d7decbe84f5c0d704a6fabecb9c573`). The measured code is the same for all of them: `git rev-parse <rev>:web` = `ab0ec647b91fc12c70d867eb7a2a43c22ac5d554` for 1846d6c, 5e60d77 and ded41a0. Task-owned code commits (hashes as at 5e60d77): `d36aa79` (views, API client, /config.js, tests), `0f5052d` (more tests, bar chart row height), `c9d8766` (TW-1 fix in `list.ts`/`stats.ts`), `5e60d77` (browser check evidence under `reviews/`). Diff limited to `web/`, `docs/ARCHITECTURE.md`, `eslint.config.js`, `package-lock.json`. Uncommitted inputs at measurement: only `web/test/views-edge.test.ts` (2 tests added in this pass); the untracked `.apiwt/` worktree is not part of this task and was not touched.

Requirements:
- `tasks/tbb-web.md` acceptance criteria
- `docs/testbed-spec.md` section 2 (API shapes, error body, paging, stats shape, "Frontend (b only)")
- `AGENTS.md`, `docs/ARCHITECTURE.md` conventions (Vitest, happy-dom, `.taskcheck`)
- Parent instructions: confirm the web suite passes after the TW-1 fix, add tests only if warranted, re-measure coverage with `npm run coverage -w web`
- `reviews/tbb-web/fixes.md` (TW-1 fix description)

## Test files changed

- `web/test/views-edge.test.ts` (this pass: 2 tests added; earlier pass: new file)
- Earlier pass, unchanged now: `web/test/api.test.ts`, `web/test/logic.test.ts`

No existing test was changed, weakened, skipped or removed.

## Tests added or updated

Count: 2 in this pass (75 tests before, 77 after); 34 in total by this helper across both passes (43 -> 77).

This pass: the TW-1 fix changes the contract of the views (a render failure now ends in the error box and `ready` resolves instead of rejecting). The original TW-1 tests only tolerate a rejection (`ready.catch(...)`) and check that some alert exists, so two stricter tests pin the fixed behavior:
- `list view edge cases > resolves (no unhandled rejection) and shows the generic message for an answer of the wrong shape`
- `stats view edge cases > resolves and shows the generic message and a way back for a stats answer of the wrong shape`

The `style.css` change (bar row height) is visual only and not unit-testable; it is covered by the browser check (AC4).

## Requirement coverage

| Requirement | Tests | Command | Result |
|---|---|---|---|
| AC1 list view, paged 20 per page (offset, pager, 1/20/21/50 boundaries, out-of-range page, empty list, singular count) | `views.test.ts` list view; `views-edge.test.ts` "says 1 link in the singular", "shows exactly 20 rows and no next page at the 20-link boundary", "offers the last page when an in-range page comes back empty", "shows the loading state until the answer arrives"; `logic.test.ts` paging | `npm --prefix web test` | Pass |
| AC1 create view shows the new short link or the API's error message (field errors, form error, network error, double submit, clearing old result/errors, text-only rendering) | `views.test.ts` create view; `views-edge.test.ts` create view edge cases, "maps API error codes to the form fields" | `npm --prefix web test` | Pass |
| AC1 stats view: total, last hit, 7-day bars; errors shown | `views.test.ts` stats view; `views-edge.test.ts` "says 1 hit in the singular", "shows the error when the link lookup fails even though the stats answered", "shows the slug as text in the title while loading and on error" | `npm --prefix web test` | Pass |
| Loading state ends after a failure, incl. a malformed 200 answer (TW-1) | `views-edge.test.ts` "ends the loading state with an error when the answer has the wrong shape", "ends the loading state with an error when the stats answer has the wrong shape", and the 2 new "resolves ... generic message" tests | `npm --prefix web test` | Pass (TW-1 fixed) |
| App shell: routing on hash change, unmount, out-of-order answers (older success / older failure arriving last), invalid config | `views-edge.test.ts` app shell routing; `views.test.ts` app shell | `npm --prefix web test` | Pass |
| AC2 `API_BASE_URL` read at runtime from `/config.js` written at container start | `config-js.test.ts` (writes, escapes, empty, newline); `logic.test.ts` readConfig | `npm --prefix web test` | Pass (script run with `sh` directly; the container start itself was not run by this helper) |
| AC3 unit tests for the API client and view logic, in `.taskcheck` | `api.test.ts`, `logic.test.ts`, `views*.test.ts` | `npm --prefix web test`; `sh .taskcheck` | Unit tests Pass; `.taskcheck` Fail (lint error in untracked `.apiwt/`, not task code, see below) |
| AC4 checked in a browser against a running API | none by this helper (parent's `reviews/tbb-web/browser/check.mjs` + screenshots) | not run | Not run: browser check is the parent worker's verification |

## Focused test execution

Command:

`npm --prefix /home/eric/work/tfp-testbed-compose-agents/agent-1/web test` (vitest run)

Result:

Pass: 5 files, 77 passed, 0 failed.

`npx eslint web` (repo root) -> Pass (no output). `npm --prefix web run typecheck` (`tsc --noEmit`, includes `test/`) -> Pass.

## Full test execution

Command:

`npm run --silent test --workspaces` (repo root; API suite starts a disposable Postgres)

Result:

Pass: api workspace 33/33 passed; web workspace 77/77 passed.

## .taskcheck

Result:

Fail, for a reason outside this task. `sh .taskcheck` ran `npm ci`, then stopped at repo-wide lint with 2 `no-undef` errors in `/home/eric/work/tfp-testbed-compose-agents/agent-1/.apiwt/browsercheck/check.mjs` (lines 21, 24). `.apiwt/` is an untracked temporary worktree, not part of the task commits; the parent must remove it (or move it out of the repo) before running `.taskcheck` for `done`. Lint of the task code (`npx eslint web`), typecheck and all tests pass.

## Bugs found

None open.

TW-1 (a 200 answer of the wrong shape left the list/stats view loading forever) from the previous pass is fixed by commit `c9d8766` (`list.ts`/`stats.ts` now use `.then(onSuccess).catch(onError)`). The two original TW-1 tests pass, and the two new tests confirm that `ready` resolves (no unhandled rejection in `app.ts` `void render()`) and that the generic `errorText` message is shown (with the "Back to all links" link on the stats view).

## Coverage

Status: verified (official command, exit 0, fresh report).

Metric: whole-file coverage of task-changed production files.
Changed-line coverage: not measured (every file in scope is new in this task except `web/src/main.ts`, which the existing config excludes, so whole-file coverage is close to changed-line coverage; no separate intersection was computed).

Evidence:
- Task id, immutable base, measured HEAD, and task-owned commits/file-scope source: `tbb-web`; base `ed98c13df85a3d1afc3208815cc61f388cf5f7f6`; final code revision `1846d6c` given by the parent; HEAD at measurement `5e60d7796e776641dc911e4bc88881be2ffa76de`, later `ded41a0083d7decbe84f5c0d704a6fabecb9c573`; all three have `web/` tree `ab0ec647b91fc12c70d867eb7a2a43c22ac5d554`. Task commits listed under Scope, from `git log ed98c13..HEAD` and `git diff --stat ed98c13..HEAD`.
- Source/test snapshot identifier (including uncommitted inputs): sha256 over `sha256sum web/src/*.ts web/src/views/*.ts web/src/style.css web/docker/40-config-js.sh web/test/*.ts` = `71454d1dc1c5db65726de2e9323dcf169db706604df805fcce06f0b15819e468`, identical before and after the coverage run. Only uncommitted input: `web/test/views-edge.test.ts` sha256 `5a71d03835a7ab1d1ac270156d6aa1870d738d0dbb9892a98f5c78392109e539`; production files equal HEAD.
- Exact included files: `web/src/{api,app,config,dom,format,paging,router}.ts`, `web/src/views/{common,create,list,stats}.ts`. Excluded: `web/src/main.ts` (excluded by the existing `vite.config.ts` coverage config; entry point exercised only in a browser), `web/src/style.css` (not executable), `web/docker/40-config-js.sh` (shell, not instrumentable by v8; covered behaviorally by `config-js.test.ts`), `web/docker/default.conf`, `web/Dockerfile`, `web/index.html`, `web/public/config.js`, `web/vite.config.ts` (configuration). No scoped file is missing from the report.
- Provider/version, command, working directory, and test selection: `@vitest/coverage-v8` via vitest 5.1.2; `npm run coverage` in `web/` (`vitest run --coverage`, same as `npm run coverage -w web`); all tests, 77 passed, none skipped or filtered.
- Run start/completion time and exit status: started 09:12:09 (+0100), duration 448 ms, exit 0.
- Generated report paths and report hashes/run identifier: `web/coverage/coverage-summary.json` (mtime 2026-12-08 09:12:09.686), sha256 `151578b28fb520f6b358a553596a59b9f1011533a99f2e29bcdf945961f9e396`, plus `web/coverage/index.html` (Git-ignored). The hash equals the previous pass's filtered run because the counters are identical; the file was regenerated by this run (mtime).
- Evidence outputs are fresh and inputs stayed unchanged: yes (report mtime from this run; snapshot hash unchanged across the run).
- Final run after latest test additions and production fixes: yes (after the TW-1 fix `c9d8766`, the `style.css` change and the 2 tests added in this pass).

Values below use covered/total (percentage); zero-denominator or unsupported metrics are N/A.

| Changed file | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| `web/src/api.ts` | 32/32 (100%) | 20/20 (100%) | 9/9 (100%) | 29/29 (100%) |
| `web/src/app.ts` | 31/32 (96.87%) | 8/9 (88.88%) | 6/7 (85.71%) | 28/28 (100%) |
| `web/src/config.ts` | 9/9 (100%) | 12/12 (100%) | 1/1 (100%) | 9/9 (100%) |
| `web/src/dom.ts` | 10/10 (100%) | 15/15 (100%) | 1/1 (100%) | 8/8 (100%) |
| `web/src/format.ts` | 22/22 (100%) | 10/10 (100%) | 7/7 (100%) | 17/17 (100%) |
| `web/src/paging.ts` | 5/5 (100%) | 4/4 (100%) | 3/3 (100%) | 5/5 (100%) |
| `web/src/router.ts` | 21/21 (100%) | 21/21 (100%) | 5/5 (100%) | 19/19 (100%) |
| `web/src/views/common.ts` | 5/5 (100%) | 2/2 (100%) | 3/3 (100%) | 4/4 (100%) |
| `web/src/views/create.ts` | 55/55 (100%) | 14/14 (100%) | 10/10 (100%) | 51/51 (100%) |
| `web/src/views/list.ts` | 19/19 (100%) | 10/10 (100%) | 7/7 (100%) | 19/19 (100%) |
| `web/src/views/stats.ts` | 14/14 (100%) | 7/8 (87.5%) | 6/6 (100%) | 13/13 (100%) |
| **Total (summed counters)** | 223/224 (99.55%) | 123/125 (98.4%) | 58/59 (98.3%) | 202/202 (100%) |

The total covers the 11 files above; `web/src/main.ts` and the non-TS files listed under "Excluded" are not in it.

Before this helper's first pass (same config, original 43 tests): statements 211/224 (94.19%), branches 110/125 (88%), functions 55/59 (93.22%), lines 198/202 (98.01%).

| File and uncovered lines/branch locations | Required behavior or risk | Action/test added or reason left uncovered |
|---|---|---|
| `web/src/app.ts:73,76` (`String(err)` branch for a non-Error throw; the no-op `unmount` stub returned when not configured) | none: `readConfig` only throws `ConfigError`; the stub has no behavior | Justified gap; "not configured" is tested by `views.test.ts` "explains a missing configuration" and `views-edge.test.ts` "explains an invalid configuration" |
| `web/src/views/stats.ts:41` (`heights[i] ?? 0`) | defensive: `barHeights` returns one height per day, so the fallback cannot happen | Justified gap |

## Unable to test

- AC4 (browser check against a running API with the baseline): not run by this helper; the parent's browser check (`reviews/tbb-web/browser/`) is the evidence. This includes the `style.css` bar row height change, which is visual only.
- AC2 end-to-end (nginx image running `40-config-js.sh` from `/docker-entrypoint.d/` and serving `/config.js`): the script is tested directly with `sh`; no container was built or started here.
- `.taskcheck` cannot pass in this checkout until the untracked `.apiwt/` directory is removed (parent action, not a code defect).

## Summary

Tests and task-scoped coverage are sufficient; no production defects found. TW-1 is fixed and pinned by 2 additional tests; the web suite (77/77) and the full workspace suite pass. `.taskcheck` fails only on lint of the untracked `.apiwt/` directory, which the parent must remove before `done`.
