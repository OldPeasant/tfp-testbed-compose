# Code Review

Date: 2026-12-08

Task: tbb-web - Static frontend (list, create, stats)

Scope: `git diff ed98c13 HEAD -- web docs eslint.config.js package.json reviews/tbb-web/browser` (plus `package-lock.json`, checked for the `happy-dom` addition). Committed changes only; the untracked `.apiwt/`, `browsercheck/` and `run-api.sh` were ignored.

Requirements:
- `tasks/tbb-web.md` acceptance criteria (committed version at HEAD)
- `docs/testbed-spec.md` section 2 (API shapes, error body, paging, stats, "Frontend (b only)")
- `docs/testbed-environments.md` (ports, `API_BASE_URL`, `CORS_ORIGINS`, one image per version)
- `docs/ARCHITECTURE.md`, `AGENTS.md` project notes (Node 24, TS strict, Vitest, no logic in wiring files)
- Parent instructions (focus: correctness, XSS/config injection, accessibility basics, maintainability)
- Prior reports `reviews/tbb-web/tests.md`, `reviews/tbb-web/fixes.md`

Git range:
- Branch: main
- HEAD: ded41a0083d7decbe84f5c0d704a6fabecb9c573 (the parent named 1846d6c; `git diff 1846d6c HEAD` over the scoped paths is empty, so the code reviewed is identical)
- Base/start: ed98c13
- Commits reviewed: 4 task commits (0a1344a views/client/config/tests, 6124942 test-writer tests and bar fix, 6dc9071 TW-1 fix, ded41a0 browser check evidence); the other commits in the range only touch `tasks/` (claim/verify/assume/heartbeat) or belong to tbb-api

Summary: 0 P0, 0 P1, 0 P2, 2 P3

## P0 Critical

None.

## P1 High

None.

## P2 Medium

None.

## P3 Low

- [ ] **CR-1 | Field errors in the create form are linked only through `aria-errormessage`**
    - File: `web/src/views/create.ts:35-36,89-94`
    - Category: Quality (accessibility)
    - Problem: For `invalid_url`, `invalid_slug` and `slug_taken` the message goes into `#url-error` / `#slug-error`, which have no live-region role, and the input gets `aria-invalid` plus `aria-errormessage` before it is focused. The error is not part of the input's `aria-describedby` (the slug input only describes `slug-help`). `aria-errormessage` is not announced by every screen reader/browser pair, so after focus moves to the field, some users hear "invalid" without the API's message.
    - Why it matters: the criterion "shows ... the API's error message" is met visually, but assistive technology may not get the message reliably. The form-level error (`role="alert"`) does not have this problem.
    - Suggested fix: also add the error box id to the input's `aria-describedby` while the error is shown (for the slug field next to `slug-help`), and remove it in `clearErrors`. Extend the existing test "shows an invalid slug at the slug field and focuses it" to check this.

- [ ] **CR-2 | `main` is made focusable for route changes but never focused**
    - File: `web/src/app.ts:61,79-89`; `web/src/style.css:132-134`
    - Category: Quality (accessibility / dead setup)
    - Problem: `mount` creates `<main id="content" tabindex="-1">` and the stylesheet hides its focus outline, which is the usual setup for moving focus to the content on a client-side route change. But `render()` only swaps `main`'s children and updates `document.title`, and nothing calls `main.focus()` (no `focus` call in `web/src` except `create.ts:94`). After a hash change from the nav or pager, keyboard and screen-reader focus stays on the link that was clicked, and nothing announces the new view.
    - Why it matters: this is a small accessibility gap, and the `tabindex`/CSS setup looks intentional but has no effect.
    - Suggested fix: on `hashchange` renders (not the first render), focus `main` (or the new view's `h1`) after `main.replaceChildren(view.el)`. Otherwise remove the unused `tabindex` and the `main:focus` rule.

## Checked without findings

- Acceptance criterion 1: three views without a UI framework. The list requests `limit=20&offset=(page-1)*20` and handles the pager, out-of-range pages and an empty list. Create shows the `short_url` or the API's `message`, mapped to a field by error code, with a guard against double submit. Stats shows `hits`, `last_hit_at` ("Never" for null) and 7 bars, with the last bar marked as today. Nothing beyond these views. API shapes and error handling match testbed-spec section 2.
- XSS: every piece of API data goes through `h()` as text nodes or `setAttribute` (`web/src/dom.ts`). There is no `innerHTML`. The only API-controlled `href` is `short_url`, which the API builds from `BASE_URL`, and the user-supplied `url` is shown as text only. Config error messages are rendered as text too.
- Config injection: `40-config-js.sh` refuses multi-line values and escapes `\`, `"` and `<`. The output is a standalone JS file. An unescaped CR would only cause a syntax error, and then the app shows "not configured". `readConfig` accepts only http/https URLs. `config.js` is served with `no-store`. The image copies the dist with `--chown=101` so the unprivileged entrypoint can rewrite it.
- Out-of-order answers: each render builds a new view element and an old answer only writes into its detached element. A test covers both an older success and an older failure arriving last.
- Loading and error states: the TW-1 fix (`.then().catch()`) makes every failure, including a render failure, end in an error box.
- Tests: 75 Vitest tests (happy-dom) cover the client, paging, routing, config, error display and the start script, and run via `npm test --workspaces` in `scripts/check.sh`. The removed `main.test.ts`/`mount.test.ts` only tested the scaffold placeholder that this task replaced.
- Evidence: criteria 2 and 4 have recorded, repeatable evidence (image build plus a run with two `API_BASE_URL` values; Playwright Chromium against the API image with baseline data). The screenshots in `reviews/tbb-web/browser/screenshots/` match the claims. Criteria 1 and 3 are not yet marked verified in the task file, which is left to the parent.

## Review conclusion

No material issues found. Both findings are optional low-priority accessibility improvements.
