# Code Review

Date: 2026-12-08

Task: tbb-web - Static frontend (list, create, stats)

Scope: final re-review of the whole task, `git diff ed98c13 HEAD -- web docs eslint.config.js package.json`, final code at 3eaf31a. Committed changes only. The untracked `.apiwt/` directory was ignored. This review focused on round-2 fix commit 3eaf31a (CR-1, CR-2) and on any new problems it introduces. The rest of the task code is unchanged since the previous review at ded41a0/6f6d0a7, where it was reviewed in full.

Requirements:
- `tasks/tbb-web.md` acceptance criteria (committed version at HEAD)
- `docs/testbed-spec.md` section 2 (API shapes, error body, paging, stats, "Frontend (b only)")
- `docs/testbed-environments.md` (`API_BASE_URL`, one image per version)
- `docs/ARCHITECTURE.md`, `AGENTS.md` project notes
- Parent instructions (final re-review, confirm CR-1/CR-2 fixes, report only validated findings)
- Prior reports `reviews/tbb-web/review.md` (previous revision), `reviews/tbb-web/fixes.md` (rounds 1 and 2), `reviews/tbb-web/tests.md`

Git range:
- Branch: main
- HEAD: 3eaf31a31f002dcfabbdcbbde2ee779cb146de85
- Base/start: ed98c13
- Commits reviewed: 6 task code commits (0a1344a, 6124942, 6dc9071, ded41a0, 6f6d0a7, 3eaf31a). The other commits in the range only touch `tasks/` (claim/verify/assume/heartbeat) or belong to tbb-api.

Summary: 0 P0, 0 P1, 0 P2, 0 P3

## P0 Critical

None.

## P1 High

None.

## P2 Medium

None.

## P3 Low

None.

## Previous findings

- **CR-1 (P3, field errors only in `aria-errormessage`): resolved.** In `web/src/views/create.ts:141-147`, `setDescribedBy` adds an id to `aria-describedby` or removes it. It keeps the other ids and does not add the same id twice. `showError` (line 96) adds the error box id, and `clearErrors` (line 74) removes it on every submit. With an error shown, the slug input reads `slug-help slug-error`. Afterwards it goes back to `slug-help`, and the url input loses the attribute. `aria-errormessage` is still set. The tests in `web/test/views-edge.test.ts` check the url error, the move of the error to the slug field, a repeated error (no duplicate id) and the cleanup after success.
- **CR-2 (P3, `main` focusable but never focused): resolved.** In `web/src/app.ts:93-96`, the `hashchange` handler now calls `main.focus()` after the new view is in `main`, because `render()` calls `replaceChildren` synchronously. The first render and the public `render()` do not move focus. A new test checks both: focus stays on the page after mount and moves to `main` after navigating to `#/new`. No in-page fragment links (such as a skip link) exist that could trigger an unwanted route change plus focus move. All app links are hash routes from `router.ts`.

## Checked without findings

- The round-2 diff is limited to `web/src/app.ts`, `web/src/views/create.ts`, `web/test/views-edge.test.ts` and `reviews/tbb-web/fixes.md`. It adds no new dependencies, makes no API contract changes and makes no scope changes.
- Focus in the create view still moves to the field with the error (`input.focus()` after `setDescribedBy`). This does not conflict with the navigation focus, because form submission does not change the hash.
- Acceptance criteria, XSS handling (text nodes and `setAttribute` only, no `innerHTML`), escaping of runtime config in `40-config-js.sh`, out-of-order answer handling, loading and error states (TW-1 fix) and the test coverage were reviewed at the previous revision and have not changed since. The conclusions in the previous review still hold.
- Evidence: criteria 2 and 4 have recorded, repeatable evidence in `tasks/tbb-web.md`. Criteria 1 and 3 are not yet marked verified in the task file. Recording that evidence is the parent's job before `done`.
- Not run by this reviewer: the Vitest suite. The command was denied in this session. `fixes.md` round 2 reports `npm test -w web` passing (79 tests), `npx eslint web` and `npm run -w web typecheck`. The parent should confirm this with `.taskcheck` once the untracked `.apiwt/` directory is moved out of the repo (it breaks `npx eslint .`, see `fixes.md` round 1).

## Review conclusion

No material issues found.
