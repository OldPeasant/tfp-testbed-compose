# Fix Report

Date: 2026-12-08

Task: tbb-web (static frontend for the short-link service)

Scope: current task; finding TW-1 from `reviews/tbb-web/tests.md`, base ed98c13, HEAD d5a22fd

## Fixed findings

### TW-1 — A 200 answer of the wrong shape leaves the list/stats view loading forever

Files changed:
- `web/src/views/list.ts`
- `web/src/views/stats.ts`

Problem:
Both views used `promise.then(onSuccess, onError)`. If `onSuccess` threw while rendering (for example `renderList` reading `result.items.length` on `{"total": 5}`, or `renderStats` reading `stats.hits_by_day` on `{"slug": "seed-001"}`), `onError` never saw the exception. The view stayed on "Loading…", `ready` rejected, and `void render()` in `web/src/app.ts` left that rejection unhandled.

Fix:
Changed both views to `promise.then(onSuccess).catch(onError)`. Now a render failure reaches the same error handler as an API failure. That handler replaces the loading state with `errorBox(err)`, which shows the generic `errorText` message for non-API errors, and `ready` resolves. A failed render never calls `replaceChildren`, because the spread arguments are evaluated first. No change was needed in `app.ts`, because each view owns its own element, and the out-of-order answer handling is unchanged. The tests were not changed.

Validation:
- `npm test -w web` — Pass (75/75, including both "wrong shape" tests in `web/test/views-edge.test.ts`)
- `npx eslint web` — Pass
- `npm run -w web typecheck` — Pass

## Not fixed

None.

## Validation summary

Focused tests:
- `npm test -w web` — Pass, 5 files, 75 tests

Full test suite:
- `npm run --silent test --workspaces` — Pass (api 33/33 with a disposable Postgres, web 75/75)

Lint/type-check/build:
- `npx eslint web` — Pass
- `npm run -w web typecheck` — Pass

`.taskcheck`:
- Fail. `sh .taskcheck` stops at `npx eslint .` with 2 `no-undef` errors in `.apiwt/browsercheck/check.mjs`. That directory is untracked, outside this task's changes, and the parent said not to touch it. The task's own files pass lint, typecheck and tests (see above). The parent must remove or move `.apiwt/` out of the repo before running `.taskcheck`.

Remaining unresolved findings:
0

## Final status

All validated findings fixed and validation passed. The exception is `.taskcheck`, which is blocked only by the untracked `.apiwt/` directory, not by this task's code.
