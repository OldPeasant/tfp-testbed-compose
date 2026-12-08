# Code Review

Date: 2026-12-08

Task: tbb-web - Static frontend (list, create, stats)

Scope: final re-review of the whole task, `git diff ed98c13 725fd67 -- web docs eslint.config.js package.json`, final code at 725fd6799b2ebdf7a2359656193d58dd82804914. Committed changes only. The untracked `.apiwt/` directory was ignored. This review focused on:
- round-2 fix commit 3eaf31a (CR-1, CR-2);
- commit 725fd67, which adds one test and changes no production code (`git diff 3eaf31a 725fd67 -- web` only touches `web/test/views-edge.test.ts`).

The rest of the task code has not changed since the previous review at ded41a0/6f6d0a7, where it was reviewed in full.

Requirements:
- `tasks/tbb-web.md` acceptance criteria (committed version at HEAD)
- `docs/testbed-spec.md` section 2 (API shapes, error body, paging, stats, "Frontend (b only)")
- `docs/testbed-environments.md` (`API_BASE_URL`, one image per version)
- `docs/ARCHITECTURE.md`, `AGENTS.md` project notes
- Parent and coordinator instructions (final re-review of 725fd67, confirm the CR-1/CR-2 fixes, report only validated findings)
- Prior reports `reviews/tbb-web/fixes.md` (rounds 1 and 2) and `reviews/tbb-web/tests.md`

Git range:
- Branch: main
- HEAD: 725fd6799b2ebdf7a2359656193d58dd82804914
- Base/start: ed98c13
- Commits reviewed: 7 task commits (0a1344a, 6124942, 6dc9071, ded41a0, 6f6d0a7, 3eaf31a, 725fd67). The other commits in the range only touch `tasks/` (claim/verify/assume/heartbeat) or belong to tbb-api.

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

- **CR-1 (P3, field errors only in `aria-errormessage`): resolved.**
  - In `web/src/views/create.ts:141-147`, `setDescribedBy` adds an id to `aria-describedby` or removes it. It keeps the other ids and never adds the same id twice.
  - `showError` (line 96) adds the error box id. `clearErrors` (line 74) removes it on every submit. With an error shown, the slug input has `slug-help slug-error`. After the error is cleared it goes back to `slug-help`, and the url input loses the attribute.
  - `aria-errormessage` is still set.
  - Tests in `web/test/views-edge.test.ts` cover the url error, moving the error to the slug field, a repeated error (no duplicate id) and the cleanup after a successful submit.
- **CR-2 (P3, `main` focusable but never focused): resolved.**
  - In `web/src/app.ts:93-96`, only the `hashchange` handler calls `main.focus()`. It runs after `render()` has put the new view into `main` (`replaceChildren` runs synchronously).
  - The first render and the public `render()` do not move focus.
  - The app has no in-page fragment links (such as a skip link) that could trigger an unwanted route change plus focus move. All app links are hash routes from `router.ts`.

## Change since 3eaf31a (725fd67)

- The new test "does not move focus on an explicit render or on navigation after unmount" (`web/test/views-edge.test.ts:369-389`) checks that:
  - calling `render()` keeps focus where it was;
  - after `unmount()`, a hash change neither moves focus nor renders the new view.
- The test is meaningful. `beforeEach` resets the hash to `""`, so `go("#/new")` is a real hash change, and `go` waits for happy-dom's asynchronous `hashchange`.
- The `afterEach` hook calls `unmount()` on the same app a second time. This is harmless, because removing an event listener twice has no effect.
- No production code changed in 725fd67.

## Checked without findings

- The round-2 code diff (3eaf31a) touches only `web/src/app.ts`, `web/src/views/create.ts` and `web/test/views-edge.test.ts`. It adds no dependencies, does not change the API contract and does not change the scope.
- In the create view, focus still moves to the field with the error. This does not conflict with the navigation focus, because submitting the form does not change the hash.
- The following were reviewed at the previous revision and have not changed since. The conclusions there still hold:
  - the acceptance criteria;
  - XSS handling (text nodes and `setAttribute` only, no `innerHTML`);
  - runtime config escaping in `40-config-js.sh`;
  - handling of out-of-order answers;
  - loading and error states (TW-1 fix);
  - test coverage.
- Evidence: criteria 2 and 4 have recorded, repeatable evidence in `tasks/tbb-web.md`. Criteria 1 and 3 are not marked verified in the task file at the time of this review. The parent must record them before `done`.
- Not run by this reviewer: the Vitest suite (the command was denied in this session). Round 2 of `fixes.md` reports that `npm test -w web`, `npx eslint web` and `npm run -w web typecheck` pass. The parent should confirm this with `.taskcheck` once the untracked `.apiwt/` directory is out of the repo. That directory makes `npx eslint .` fail (see round 1 of `fixes.md`).

## Review conclusion

No material issues found.
