# Code Review

Date: 2026-12-08

Task: tbb-api - Short-links API, migrations and baseline seed

Scope: sixth (final) review, on the final code revision. This covers the committed changes of the task,
`git diff ca0aa372..b893e99bf9bb44e82b06af0600a76fdf4f97129c` (merge-base with origin/main .. last code
commit). The later commit 9570089 changes only `reviews/tbb-api/tests.md` (`git diff --stat b893e99..HEAD`)
and is not code. The focus is commit b893e99, which adds one test to `api/test/cli.test.ts`
("serve starts without a Fastify deprecation or other process warning on stderr"). Production code is
unchanged since the fifth review (ddeb676). Only committed changes were reviewed; the working tree was
clean.

Requirements:
- tasks/tbb-api.md acceptance criteria and the recorded assumptions
- docs/testbed-spec.md sections 2-4
- SPEC.md, docs/ARCHITECTURE.md, AGENTS.md
- previous review revisions, reviews/tbb-api/fixes.md, reviews/tbb-api/tests.md (fifth pass)

Git range:
- Branch: main
- HEAD: 9570089 (reports only); last code commit b893e99bf9bb44e82b06af0600a76fdf4f97129c
- Base/start: ca0aa372fcaa2967727cfab4cf50ad3f90fab6d1 (merge-base with origin/main)
- Commits reviewed: 13 (a118ea1, 6d841ee, 6efcd62, b2c41ea, 07e6cd1, f2a4932, f241d52, b6d8ba4, 137b6c6,
  ddeb676, 918acf2, b893e99, 9570089); 6efcd62, 07e6cd1, f241d52, 137b6c6, 918acf2 and 9570089 contain
  tests and/or reports, the rest were covered in earlier passes and are unchanged since.

Commands run:
- `git log --oneline ca0aa372..HEAD`, `git show b893e99`, `git diff --stat b893e99..HEAD`
- Read `api/test/cli.test.ts` (helpers `freePort`, `getWhenUp`, `runCli` and the new test),
  `api/src/app.ts` / `api/src/cli.ts` logger and stderr usage (`logger: false`; stderr only for usage and
  error messages, so the stderr assertion cannot be confused by request logs)
- `npm test` in `api/` (equivalent to `npm test -w api`; the `-w api` form fails when run from inside
  `api/` with "No workspaces found") -> 7 files, 291 passed (291)
- `npx vitest run test/cli.test.ts -t "deprecation"` -> 1 passed
- `npm run typecheck` in `api/` -> `tsc --noEmit -p tsconfig.json`, no errors

Assessment of the new test (b893e99):
- It runs `serve` in a fresh child process, which is the right choice: Fastify emits each deprecation
  warning once per process, so the shared test worker could hide it.
- It proves the `routerOptions.maxParamLength` setting is in effect in that process (DELETE on a 101-char
  slug returns 405 with `Allow: GET, HEAD, OPTIONS`; with the default limit of 100 it would be the 404
  fallback), without needing a database.
- The stderr regex `/FSTDEP|FastifyWarning|DeprecationWarning|Warning:/` matches Node's warning format
  (`(node:pid) [FSTDEP022] FastifyWarning: ...`), so it would have failed with the earlier top-level
  `maxParamLength`. The server is always stopped in `finally`, and `runCli` has a 20 s SIGKILL guard, so no
  process is left behind.
- No production code changed, no tests were weakened or removed.

Summary: 0 P0, 0 P1, 0 P2, 0 P3 open. Earlier findings CR-1..CR-9 are resolved.

## Earlier findings: dispositions

- [x] **CR-1 (P2) | Location header with invalid characters**: resolved in round 1. Unchanged.
- [x] **CR-2 / TW-1 (P3) | 413 answered as invalid_url**: resolved in round 1. Unchanged.
- [x] **CR-3 (P3) | 405 lost to body parsing**: resolved in round 1. Unchanged.
- [x] **TW-2 | frameworkErrors bypassed the contract error body**: resolved in round 1. Unchanged.
- [x] **CR-4 (P3) | OPTIONS with a body answered 400 invalid_url**: resolved in round 2. Unchanged.
- [x] **CR-5 (P3) | TRACE / QUERY on a known path answered 404**: resolved in round 2. Unchanged.
- [x] **CR-6 / TW-3 (P3) | Slug over 100 characters answered 414**: resolved in round 2. Unchanged.
- [x] **CR-7 (P3) | Over-long slugs answered outside the router**: resolved in round 3. Unchanged.
- [x] **CR-8 (P3) | Top-level `maxParamLength` deprecated (FSTDEP022)**: resolved in round 4; now also
  covered by a regression test in a fresh process (b893e99, TW-5).
- [x] **CR-9 (P3) | Stale over-long-slug assumption**: resolved by superseding assumption #10. Unchanged.

## P0 Critical

None.

## P1 High

None.

## P2 Medium

None.

## P3 Low

None.

## Review conclusion

No material issues found. The only code change since the fifth review is a sound regression test for
CR-8 (no Fastify deprecation or other process warning when `serve` starts, router limit in effect).
Production code is unchanged, and there are no regressions against the tbb-api acceptance criteria or
docs/testbed-spec.md sections 2-4 (`npm test` in `api/`: 291/291, typecheck pass).
