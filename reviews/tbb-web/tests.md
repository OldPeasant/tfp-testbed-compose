# Test Report

Date: 2026-12-08

Task: tbb-web - Static frontend (list, create, stats)

Scope: base `ed98c13df85a3d1afc3208815cc61f388cf5f7f6` .. final code revision `3eaf31a31f002dcfabbdcbbde2ee779cb146de85` (HEAD at measurement), as given by the parent worker. This is the final re-run after the round 2 fixes (CR-1, CR-2, `reviews/tbb-web/fixes.md`). Task-owned code commits (`git log ed98c13..HEAD`): `0a1344a` (views, API client, /config.js, tests), `6124942` (more tests, bar chart row height), `6dc9071` (TW-1 fix in `list.ts`/`stats.ts`), `6f6d0a7` (TW-1 regression tests, reports), `3eaf31a` (CR-1 in `create.ts`, CR-2 in `app.ts`, tests). Diff limited to `web/`, `docs/ARCHITECTURE.md`, `eslint.config.js`, `package-lock.json`, `reviews/`. Uncommitted inputs at measurement: `web/test/views-edge.test.ts` (1 test added in this pass). `reviews/tbb-web/review.md` was also modified in the working tree by another helper (not by this one, not an input to the tests). The untracked `.apiwt/` worktree is not part of this task and was not touched.

Requirements:
- `tasks/tbb-web.md` acceptance criteria
- `docs/testbed-spec.md` section 2 (API shapes, error body, paging, stats shape, "Frontend (b only)")
- `AGENTS.md`, `docs/ARCHITECTURE.md` conventions (Vitest, happy-dom, `.taskcheck`)
- `reviews/tbb-web/review.md` findings CR-1, CR-2 and `reviews/tbb-web/fixes.md` round 2 (fix descriptions)
- Parent instructions: check the CR-1/CR-2 tests suffice, add tests where needed, run web tests, typecheck, `npx eslint web`, re-measure coverage

## Test files changed

- `web/test/views-edge.test.ts` (this pass: 1 test added; earlier passes: new file, then 2 TW-1 tests)
- Earlier passes, unchanged now: `web/test/api.test.ts`, `web/test/logic.test.ts`

No existing test was changed, weakened, skipped or removed.

## Tests added or updated

Count: 1 in this pass (79 tests at 3eaf31a, 80 after).

Review of the round 2 tests in 3eaf31a:
- CR-1 (`aria-describedby` for field errors): "shows an invalid slug at the slug field and focuses it" (extended) and "links a field error through aria-describedby only while it is shown" cover adding the id to the url input (no prior ids), adding it next to `slug-help` on the slug input, moving the error between fields, no duplicate on a repeated error, and the cleanup after success (attribute removed from url, `slug-help` kept on slug). Sufficient; `create.ts` stays at 100% statements/branches/functions/lines.
- CR-2 (focus `main` on navigation only): "moves focus to the content on navigation but not on the first render" covers the first render and the hashchange path. The fix also states that the public `render()` does not move focus, and focus must not move after `unmount`. Added in this pass:
  - `app shell routing > does not move focus on an explicit render or on navigation after unmount`

## Requirement coverage

| Requirement | Tests | Command | Result |
|---|---|---|---|
| AC1 list view, paged 20 per page (offset, pager, 1/20/21/50 boundaries, out-of-range page, empty list, singular count) | `views.test.ts` list view; `views-edge.test.ts` list view edge cases; `logic.test.ts` paging | `npm test -w web` | Pass |
| AC1 create view shows the new short link or the API's error message (field errors, form error, network error, double submit, clearing old result/errors, text-only rendering) | `views.test.ts` create view; `views-edge.test.ts` create view edge cases | `npm test -w web` | Pass |
| CR-1 field errors linked via `aria-describedby` while shown, removed after | `views-edge.test.ts` "shows an invalid slug at the slug field and focuses it", "links a field error through aria-describedby only while it is shown" | `npm test -w web` | Pass |
| AC1 stats view: total, last hit, 7-day bars; errors shown | `views.test.ts` stats view; `views-edge.test.ts` stats view edge cases | `npm test -w web` | Pass |
| Loading state ends after a failure, incl. a malformed 200 answer (TW-1) | `views-edge.test.ts` "ends the loading state with an error when ... wrong shape" (2), "resolves ... generic message" (2) | `npm test -w web` | Pass |
| App shell: routing on hash change, unmount, out-of-order answers, invalid config | `views-edge.test.ts` app shell routing; `views.test.ts` app shell | `npm test -w web` | Pass |
| CR-2 focus moves to `main` on navigation, not on first render, explicit `render()` or after unmount | `views-edge.test.ts` "moves focus to the content on navigation but not on the first render", "does not move focus on an explicit render or on navigation after unmount" | `npm test -w web` | Pass |
| AC2 `API_BASE_URL` read at runtime from `/config.js` written at container start | `config-js.test.ts`; `logic.test.ts` readConfig | `npm test -w web` | Pass (script run with `sh` directly; container start not run by this helper) |
| AC3 unit tests for the API client and view logic, in `.taskcheck` | `api.test.ts`, `logic.test.ts`, `views*.test.ts`, `config-js.test.ts` | `npm test -w web` | Pass (`.taskcheck` not run in this pass, see below) |
| AC4 checked in a browser against a running API | none by this helper (parent's `reviews/tbb-web/browser/check.mjs` + screenshots) | not run | Not run: browser check is the parent worker's verification; CR-1/CR-2 are attribute/focus changes checked here in happy-dom only |

## Focused test execution

Command:

`npm test -w web` (vitest run, repo root)

Result:

Pass: 5 files, 80 passed, 0 failed.

`npm run -w web typecheck` (`tsc --noEmit -p tsconfig.json`, includes `test/`) -> Pass (no errors).
`npx eslint web` (repo root) -> Pass (no output).

## Full test execution

Command:

`npm run --silent test --workspaces` (repo root; API suite starts a disposable Postgres)

Result:

Pass: api workspace 3 files, 33/33 passed; web workspace 5 files, 80/80 passed.

## .taskcheck

Result:

Not run in this pass. In the previous pass `sh .taskcheck` failed only at repo-wide lint on the untracked `.apiwt/browsercheck/check.mjs` (2 `no-undef` errors), not on task code; `.apiwt/` is still present. The parent must remove it before running `.taskcheck` for `done`. Its task-relevant parts (lint of `web`, typecheck, all workspace tests) pass above.

## Bugs found

None open.

TW-1 (fixed in `6dc9071`) stays fixed. CR-1 and CR-2 fixes in `3eaf31a` behave as described in `fixes.md`; no defect found in them.

## Coverage

Status: verified (official command, exit 0, fresh report).

Metric: whole-file coverage of task-changed production files.
Changed-line coverage: not measured (every file in scope is new in this task except `web/src/main.ts`, which the existing config excludes, so whole-file coverage is close to changed-line coverage; no separate intersection was computed).

Evidence:
- Task id, immutable base, measured HEAD, and task-owned commits/file-scope source: `tbb-web`; base `ed98c13df85a3d1afc3208815cc61f388cf5f7f6`; HEAD `3eaf31a31f002dcfabbdcbbde2ee779cb146de85` (`HEAD:web` tree `98edcc093198d1e3bd9f294287d186ed9a5c55da`); commits listed under Scope, from `git log ed98c13..HEAD` and the parent's instructions.
- Source/test snapshot identifier (including uncommitted inputs): sha256 over `sha256sum web/src/*.ts web/src/views/*.ts web/src/style.css web/docker/40-config-js.sh web/test/*.ts` = `c152618ffd667de84fab03a6d377de5fe130509caffcd088e38762622841e8b8`, identical before and after the coverage run. Only uncommitted input: `web/test/views-edge.test.ts` sha256 `28659e7f9517d5f06f70e9d36963cc1af407ad12e2ff84de0251b904e50d3ddf`; production files equal HEAD.
- Exact included files: `web/src/{api,app,config,dom,format,paging,router}.ts`, `web/src/views/{common,create,list,stats}.ts`. Excluded: `web/src/main.ts` (excluded by the existing `vite.config.ts` coverage config; entry point exercised only in a browser), `web/src/style.css` (not executable), `web/docker/40-config-js.sh` (shell, not instrumentable by v8; covered behaviorally by `config-js.test.ts`), `web/docker/default.conf`, `web/Dockerfile`, `web/index.html`, `web/public/config.js`, `web/vite.config.ts` (configuration). No scoped file is missing from the report.
- Provider/version, command, working directory, and test selection: `@vitest/coverage-v8` via vitest 5.1.2; `npm run coverage -w web` from the repo root (`vitest run --coverage` in `web/`); all tests, 80 passed, none skipped or filtered.
- Run start/completion time and exit status: started 09:15:26 (+0100), duration 394 ms, exit 0 (all tests passed, summary printed).
- Generated report paths and report hashes/run identifier: `web/coverage/coverage-summary.json` (mtime 2026-12-08 09:15:27.202), sha256 `16543a126e70657cf0eaf61d1af0d32b058d957f8467982ec5949ec599f1e19f`, plus `web/coverage/index.html` (Git-ignored).
- Evidence outputs are fresh and inputs stayed unchanged: yes (report mtime from this run, hash differs from the previous pass; snapshot hash unchanged across the run).
- Final run after latest test additions and production fixes: yes (after `3eaf31a` and the test added in this pass).

Values below use covered/total (percentage); zero-denominator or unsupported metrics are N/A.

| Changed file | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| `web/src/api.ts` | 32/32 (100%) | 20/20 (100%) | 9/9 (100%) | 29/29 (100%) |
| `web/src/app.ts` | 32/33 (96.97%) | 8/9 (88.89%) | 6/7 (85.71%) | 29/29 (100%) |
| `web/src/config.ts` | 9/9 (100%) | 12/12 (100%) | 1/1 (100%) | 9/9 (100%) |
| `web/src/dom.ts` | 10/10 (100%) | 15/15 (100%) | 1/1 (100%) | 8/8 (100%) |
| `web/src/format.ts` | 22/22 (100%) | 10/10 (100%) | 7/7 (100%) | 17/17 (100%) |
| `web/src/paging.ts` | 5/5 (100%) | 4/4 (100%) | 3/3 (100%) | 5/5 (100%) |
| `web/src/router.ts` | 21/21 (100%) | 21/21 (100%) | 5/5 (100%) | 19/19 (100%) |
| `web/src/views/common.ts` | 5/5 (100%) | 2/2 (100%) | 3/3 (100%) | 4/4 (100%) |
| `web/src/views/create.ts` | 64/64 (100%) | 22/22 (100%) | 12/12 (100%) | 57/57 (100%) |
| `web/src/views/list.ts` | 19/19 (100%) | 10/10 (100%) | 7/7 (100%) | 19/19 (100%) |
| `web/src/views/stats.ts` | 14/14 (100%) | 7/8 (87.5%) | 6/6 (100%) | 13/13 (100%) |
| **Total (summed counters)** | 233/234 (99.57%) | 131/133 (98.5%) | 60/61 (98.36%) | 209/209 (100%) |

The total covers the 11 files above; `web/src/main.ts` and the non-TS files listed under "Excluded" are not in it.

Compared with the previous pass (revision 1846d6c, 223/224, 123/125, 58/59, 202/202): the added counters are the CR-1 helper `setDescribedBy` in `create.ts` (+9 statements, +8 branches, +2 functions, +6 lines, all covered) and the `main.focus()` call in `app.ts` (+1 statement, +1 line, covered).

| File and uncovered lines/branch locations | Required behavior or risk | Action/test added or reason left uncovered |
|---|---|---|
| `web/src/app.ts:73,76` (`String(err)` branch for a non-Error throw; the no-op `unmount` stub returned when not configured) | none: `readConfig` only throws `ConfigError`; the stub has no behavior | Justified gap; "not configured" is tested by `views.test.ts` "explains a missing configuration" and `views-edge.test.ts` "explains an invalid configuration" |
| `web/src/views/stats.ts:41` (`heights[i] ?? 0`) | defensive: `barHeights` returns one height per day, so the fallback cannot happen | Justified gap |

## Unable to test

- AC4 (browser check against a running API): not run by this helper; the parent's browser check (`reviews/tbb-web/browser/`) is the evidence. Real screen-reader announcement of `aria-describedby` (CR-1) and visible focus on navigation (CR-2) in a real browser were not checked here; happy-dom verifies the attributes and `document.activeElement` only.
- AC2 end-to-end (nginx image running `40-config-js.sh` and serving `/config.js`): the script is tested directly with `sh`; no container was built or started here.
- `.taskcheck`: not run in this pass; it cannot pass in this checkout until the untracked `.apiwt/` directory is removed (parent action, not a code defect).

## Summary

Tests and task-scoped coverage are sufficient; no production defects found. The CR-1/CR-2 tests in `3eaf31a` cover the fixes; 1 test was added to pin that an explicit `render()` and navigation after `unmount` do not move focus. Web suite 80/80, API suite 33/33, typecheck and `npx eslint web` pass.
