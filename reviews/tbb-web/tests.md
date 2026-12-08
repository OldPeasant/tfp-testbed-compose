# Test Report

Date: 2026-12-08

Task: tbb-web - Static frontend (list, create, stats)

Scope: base `ed98c13df85a3d1afc3208815cc61f388cf5f7f6` .. task commit `5b4e22063920d1edb83992e5986ed9886fab9661` (= HEAD at measurement, branch `main`), diff limited to `web/`, `docs/`, `eslint.config.js` as given by the parent worker. Task ownership: the parent named commit 5b4e220 as the only task commit; `git diff --stat ed98c13 5b4e220` confirms it only changes `web/`, `docs/ARCHITECTURE.md`, `eslint.config.js`, `package-lock.json` and `tasks/`. Uncommitted inputs at measurement: only the test files listed below (plus an untracked `.apiwt/` directory that is not part of this task and was not touched).

Requirements:
- `tasks/tbb-web.md` acceptance criteria
- `docs/testbed-spec.md` section 2 (API shapes, error body, paging, stats shape, "Frontend (b only)")
- `AGENTS.md`, `docs/ARCHITECTURE.md` conventions (Vitest, happy-dom, `.taskcheck`)
- Parent instructions: review/improve tests for the API client and view logic (paging, error display)

## Test files changed

- `web/test/api.test.ts` (5 tests added)
- `web/test/logic.test.ts` (6 tests added, `h` and more `format` imports)
- `web/test/views-edge.test.ts` (new, 21 tests)

No existing test was changed, weakened, skipped or removed.

## Tests added or updated

Count: 32 (43 tests before, 75 after)

## Requirement coverage

| Requirement | Tests | Command | Result |
|---|---|---|---|
| AC1 list view, paged 20 per page (offset, pager, 1/20/21/50 boundaries, out-of-range page, empty list, singular count) | `views.test.ts` list view (existing); `views-edge.test.ts` "says 1 link in the singular", "shows exactly 20 rows and no next page at the 20-link boundary", "offers the last page when an in-range page comes back empty", "shows the loading state until the answer arrives"; `logic.test.ts` paging | `npx vitest run` in `web/` | Pass |
| AC1 create view shows the new short link or the API's error message (field errors for `invalid_url` / `invalid_slug` / `slug_taken`, form error otherwise, network error, double submit, clearing old result/errors, text-only rendering) | `views.test.ts` create view (existing); `views-edge.test.ts` "shows an invalid slug at the slug field and focuses it", "shows an unreachable API above the button and keeps the input", "sends one request when the form is submitted twice while pending", "clears the previous result and form error when submitting again", "shows the created link's data as text, not markup", "maps API error codes to the form fields" | `npx vitest run` in `web/` | Pass |
| AC1 stats view: total, last hit, 7-day bars; errors shown | `views.test.ts` stats view (existing); `views-edge.test.ts` "says 1 hit in the singular", "shows the error when the link lookup fails even though the stats answered", "shows the slug as text in the title while loading and on error" | `npx vitest run` in `web/` | Pass |
| Loading state ends after a failure (malformed 200 answer) | `views-edge.test.ts` "ends the loading state with an error when the answer has the wrong shape", "ends the loading state with an error when the stats answer has the wrong shape" | `npx vitest run` in `web/` | Fail (TW-1) |
| App shell: routing on hash change, unmount, out-of-order answers (older success / older failure arriving last), invalid config | `views-edge.test.ts` "follows hash changes and stops after unmount", "keeps the newest page when an older answer arrives last", "keeps the newest page when an older request fails last", "explains an invalid configuration without calling the API"; `views.test.ts` app shell (existing) | `npx vitest run` in `web/` | Pass |
| AC2 `API_BASE_URL` read at runtime from `/config.js` written at container start | `config-js.test.ts` (existing: writes, escapes, empty, newline); `logic.test.ts` readConfig incl. new "refuses whitespace, a non-string value and a non-object config" | `npx vitest run` in `web/` | Pass (script tested via `sh` directly; the actual container start was not run here) |
| AC3 unit tests for the API client and view logic, in `.taskcheck` | `api.test.ts` incl. new "reports a JSON error body without an error code by its status", "falls back to the code when the error message is empty", "escapes characters a slug must not use to leave its path segment", "keeps a path in the base URL", "uses the global fetch when none is given" | `npx vitest run` in `web/`; `sh .taskcheck` | Unit tests Pass; `.taskcheck` Fail (lint error in untracked `.apiwt/`, see below) |
| AC4 checked in a browser against a running API | none | not run | Not run: browser check is the parent worker's manual verification; out of this helper's scope |

## Focused test execution

Command:

`cd web && npx vitest run` (also `npm test -w web`), repeated 3 times for stability

Result:

Fail: 73 passed, 2 failed (both TW-1). Results identical on every run.

`npx eslint web` -> Pass (no output). `npm run -w web typecheck` -> Pass (tsconfig includes `test/`).

## Full test execution

Command:

`npm run --silent test --workspaces` (repo root; API suite starts a disposable Postgres)

Result:

Fail: api workspace 33/33 passed; web workspace 73 passed, 2 failed (TW-1).

## .taskcheck

Result:

Fail. `sh .taskcheck` (`scripts/check.sh`) stopped at `npx eslint .` with 2 `no-undef` errors in `/home/eric/work/tfp-testbed-compose-agents/agent-1/.apiwt/browsercheck/check.mjs` (lines 20, 23). That directory is untracked, not part of this task's commits and not written by this helper; the parent should delete it or move it out of the repo before running `.taskcheck`. Once past lint, the web tests would fail on TW-1. The check also ran `npm ci` because the lockfile was newer than `node_modules/.package-lock.json`.

## Bugs found

### A 200 answer of the wrong shape leaves the list/stats view loading forever

Finding ID:

`TW-1`

Test:

`views-edge.test.ts > list view edge cases > ends the loading state with an error when the answer has the wrong shape`;
`views-edge.test.ts > stats view edge cases > ends the loading state with an error when the stats answer has the wrong shape`

Production source:

`web/src/views/list.ts:13` and `web/src/views/stats.ts:12` (also `web/src/app.ts:92,95`, `void render()`)

Requirement:

Views show the API error instead of their content (testbed-spec section 2 "Frontend"); a loading state must end after a failure. `web/src/views/common.ts` `errorText` already defines a generic message ("Something went wrong while showing this page. Reload to try again.") for non-API failures, but no code path reaches it from a view.

Expected behavior:

When the API (or anything at `API_BASE_URL`, e.g. a misconfigured proxy) answers 200 with JSON that is not a link page / stats object (e.g. `{"total": 5}` or `{"slug": "seed-001"}`), the loading text is replaced by an error box (`role="alert"`), as for any other failure.

Actual behavior:

Both views use `promise.then(onSuccess, onError)`. An exception thrown inside `onSuccess` (`renderList` reading `result.items.length`, `renderStats` reading `stats.hits_by_day`) is not passed to `onError`; `ready` rejects with a `TypeError`, the view keeps showing "Loading links…" / "Loading hits…" forever, and in the app the rejection is unhandled (`void render()`). A fix such as `.then(onSuccess).catch(onError)` (or a try/catch inside the success handler) would show the generic `errorText` message.

Severity:

Low (needs an off-contract answer; the real API follows the contract, but the spinner never ends and the error is silent)

Fix required:

`Yes — production code must be fixed by the parent worker / fixer.`

## Coverage

Status: partial-failed for the official command; verified for a run with the 2 TW-1 tests filtered out.

The official `npm run coverage -w web` exited 1 (TW-1 tests fail) and wrote no report (Vitest cleaned `web/coverage/` and does not report on failure). The numbers below come from the same provider and config with only the two failing TW-1 tests deselected by name; they are therefore coverage of the 73 passing tests.

Metric: whole-file coverage of task-changed production files.
Changed-line coverage: not measured (the files are all new in this task except `web/src/main.ts`, so whole-file coverage is close to changed-line coverage for them; no separate intersection was computed).

Evidence:
- Task id, immutable base, measured HEAD, and task-owned commits/file-scope source: `tbb-web`; base `ed98c13df85a3d1afc3208815cc61f388cf5f7f6`; HEAD `5b4e22063920d1edb83992e5986ed9886fab9661`; task commit 5b4e220 as given by the parent, confirmed with `git diff --stat ed98c13 5b4e220`.
- Source/test snapshot identifier (including uncommitted inputs): sha256 over `sha256sum web/src/*.ts web/src/views/*.ts web/docker/40-config-js.sh web/test/*.ts` = `2200b0f45f344415153cb1df3cb67db9f27724a4ee5a78542be4d874b1461df1`, identical before and after the coverage run (production files unchanged vs HEAD; test files as listed above).
- Exact included files: `web/src/{api,app,config,dom,format,paging,router}.ts`, `web/src/views/{common,create,list,stats}.ts`. Excluded: `web/src/main.ts` (excluded by the existing `vite.config.ts` coverage config; 3-line entry point, exercised only in a browser), `web/src/style.css` (not executable), `web/docker/40-config-js.sh` (shell script, not instrumentable by v8; covered behaviourally by `config-js.test.ts`, 5 tests), `web/docker/default.conf`, `web/Dockerfile`, `web/index.html`, `web/public/config.js`, `web/vite.config.ts` (configuration). No scoped file is missing from the report.
- Provider/version, command, working directory, and test selection: `@vitest/coverage-v8` via vitest 5.1.2, node v24.21.0; `npx vitest run --coverage -t "^(?!.*wrong shape).*$"` in `web/`; 73 passed, 2 skipped (the TW-1 tests).
- Run start/completion time and exit status: started 09:08:04 local, duration 347 ms, exit 0. (Official `npm run coverage -w web` at 09:07:59: exit 1, no report.)
- Generated report paths and report hashes/run identifier: `web/coverage/coverage-summary.json` sha256 `151578b28fb520f6b358a553596a59b9f1011533a99f2e29bcdf945961f9e396` (Git-ignored), plus `web/coverage/index.html`.
- Evidence outputs are fresh and inputs stayed unchanged: yes; the failed official run deleted `web/coverage/`, so the summary read was produced by the filtered run; snapshot hash unchanged across the run.
- Final run after latest test additions and production fixes: yes for the test additions; no production fixes have been made yet (TW-1 open), so coverage must be re-measured after the fix.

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

Before this helper's tests (same config, original 43 tests): statements 211/224 (94.19%), branches 110/125 (88%), functions 55/59 (93.22%), lines 198/202 (98.01%).

| File and uncovered lines/branch locations | Required behavior or risk | Action/test added or reason left uncovered |
|---|---|---|
| `web/src/app.ts:73` (`render`/`unmount` no-op stubs returned when not configured, and the `String(err)` branch for a non-Error throw) | none: `readConfig` only throws `ConfigError`; the no-op stubs have no behaviour | Justified gap; "not configured" is tested by `views.test.ts` "explains a missing configuration" and `views-edge.test.ts` "explains an invalid configuration" |
| `web/src/views/stats.ts:41` (`heights[i] ?? 0`) | defensive: `barHeights` returns one height per day, so the fallback cannot happen | Justified gap |
| `web/src/views/list.ts:13`, `web/src/views/stats.ts:12` (exception in the success handler) | loading state must end after a failure | TW-1 tests added (currently failing) |

## Unable to test

- AC4 (browser check against `shortlinks serve` + Postgres with the baseline): not run by this helper; it is the parent worker's manual verification with a real browser.
- AC2 end-to-end (the nginx image running `40-config-js.sh` from `/docker-entrypoint.d/` and serving `/config.js` before `main.ts`): the script is tested directly with `sh`, but no container was built or started here. Needs the parent's docker / browser check.
- Visual design (frontend-design skill output, CSS): not unit-testable; covered only by the browser check.

## Summary

Tests added; production defects were discovered and must be passed to the `fixer` before task completion.
