# Code Review

Date: 2026-12-08

Task: tbb-api - Short-links API, migrations and baseline seed

Scope: fifth (final) review, on the code after the round 4 fix. This covers the committed changes of the
task, `git diff ca0aa372..ddeb676d45c9fda8ac1e32f20ba60bbd8a63fd67` (merge-base with origin/main .. HEAD).
The focus is the round 4 fix commit ddeb676 (`git diff 137b6c6..HEAD -- api/`: one line in
`api/src/app.ts`, top-level `maxParamLength: 16384` replaced by `routerOptions: { maxParamLength: 16384 }`).
Only committed changes were reviewed. The working tree was clean when the tests ran.

Requirements:
- tasks/tbb-api.md acceptance criteria and the recorded assumptions (`python tasks.py assumptions`)
- docs/testbed-spec.md sections 2-4
- SPEC.md, docs/ARCHITECTURE.md, AGENTS.md
- previous review revisions, reviews/tbb-api/fixes.md ("Round 4"), reviews/tbb-api/tests.md

Git range:
- Branch: main
- HEAD: ddeb676d45c9fda8ac1e32f20ba60bbd8a63fd67
- Base/start: ca0aa372 (merge-base with origin/main)
- Commits reviewed: 10 (a118ea1, 6d841ee, 6efcd62, b2c41ea, 07e6cd1, f2a4932, f241d52, b6d8ba4, 137b6c6,
  ddeb676). Earlier review revisions used other hashes for the same commits before a rebase onto main.

Commands run:
- `git log --oneline ca0aa372..HEAD`, `git status --short` (clean), `git diff 137b6c6..HEAD --stat`,
  `git diff 137b6c6..HEAD -- api/`
- Read `api/src/app.ts` lines 80-120 (Fastify construction, `frameworkErrors`), the long-slug tests in
  `api/test/api.test.ts` (lines 673-720), installed Fastify version (5.12.8, `api/package.json`
  `^5.12.8`)
- `python tasks.py assumptions` (read-only)
- `npm test -w api` -> 7 files, 290 passed (290); no `FSTDEP022` / `FastifyWarning` in the output
- `npm run typecheck -w api` -> pass (no errors; `routerOptions.maxParamLength` is typed)

Summary: 0 P0, 0 P1, 0 P2, 0 P3 open. Earlier findings CR-1..CR-9 are resolved.

## Earlier findings: dispositions

- [x] **CR-1 (P2) | Location header with invalid characters**: resolved in round 1. Unchanged.
- [x] **CR-2 / TW-1 (P3) | 413 answered as invalid_url**: resolved in round 1. Unchanged.
- [x] **CR-3 (P3) | 405 lost to body parsing**: resolved in round 1. Unchanged.
- [x] **TW-2 | frameworkErrors bypassed the contract error body**: resolved in round 1. Unchanged;
  `applyCors` still runs first in `frameworkErrors` (`api/src/app.ts:99`).
- [x] **CR-4 (P3) | OPTIONS with a body answered 400 invalid_url**: resolved in round 2. Unchanged.
- [x] **CR-5 (P3) | TRACE / QUERY on a known path answered 404**: resolved in round 2. Unchanged.
- [x] **CR-6 / TW-3 (P3) | Slug over 100 characters answered 414**: resolved in round 2. Unchanged.
- [x] **CR-7 (P3) | Over-long slugs answered outside the router**: resolved in round 3. Still effective
  after the round 4 change: the boundary test "a slug of exactly maxParamLength (16384) is routed; 16385
  uses the fallback" (`api/test/api.test.ts:708`) passes, so the option is applied through
  `routerOptions`.
- [x] **CR-8 (P3) | Top-level `maxParamLength` deprecated (FSTDEP022)**: resolved in round 4
  (`api/src/app.ts:96`, `routerOptions: { maxParamLength: 16384 }`). Verified: no FSTDEP022 warning in
  the `npm test -w api` output, typecheck passes, and the long-slug tests (405 for wrong methods, 204
  preflight, 404 for GET, 16384/16385 boundary) pass.
- [x] **CR-9 (P3) | Stale over-long-slug assumption**: resolved by the parent worker with superseding
  assumption #10 (2026-12-08 09:25), which states that slugs up to 16384 characters are routed normally
  (405, 204 preflight, hooks run) and only longer ones (inject or raised header limit) hit the
  `frameworkErrors` 404 fallback. It explicitly supersedes #9 and matches the current code.
- No regressions found against the tbb-api acceptance criteria or docs/testbed-spec.md sections 2-4. The
  round 4 change touches only router configuration; endpoints, status codes, error codes, paging, reserved
  `seed-` slugs, unknown path 404, wrong method 405, CORS, the single-transaction resolve, migrate and seed
  are unchanged. The full API suite passes (290/290).

## P0 Critical

None.

## P1 High

None.

## P2 Medium

None.

## P3 Low

None.

## Review conclusion

No material issues found. The round 4 fix for CR-8 is correct (same behavior, no deprecation warning,
typed), CR-9 is handled by a superseding assumption, and there are no regressions against the tbb-api
acceptance criteria or docs/testbed-spec.md sections 2-4 (`npm test -w api`: 290/290, typecheck pass).
