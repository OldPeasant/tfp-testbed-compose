# Code Review

Date: 2026-12-08

Task: tbb-deploy - Compose files for three environments

Scope: re-review of the final task code. Full task scope `git diff 3e1ae894..469294d` excluding `tasks/` and `reviews/` (deploy/compose.yaml, deploy/dev.env, deploy/qa.env, deploy/prod.env, scripts/deploy/up.sh, docs/ARCHITECTURE.md, api/test/deploy-compose.test.ts), with focus on the fix commit (`git diff 4e0414c..469294d`) for CR-1 and CR-3 of the previous review and on the new tests in `api/test/deploy-compose.test.ts`. During this review the task commits were rebased onto main 3fdf600 (new HEAD 580958af7ee10b7bd0b6131be24b83cb3c0fcd80); `git diff --stat 469294d 580958a -- . ':!tasks' ':!reviews'` is empty, so the reviewed code is identical at both hashes.

Requirements:
- tasks/tbb-deploy.md acceptance criteria 1-4 and the recorded assumptions
- docs/testbed-environments.md sections 2-6 and docs/testbed-spec.md section 5 (authoritative, read-only)
- AGENTS.md project notes, docs/ARCHITECTURE.md, docs/QUALITY.md
- previous review (CR-1..CR-3) and reviews/tbb-deploy/fixes.md

Git range:
- Branch: main
- HEAD: 469294d (as supplied; rebased during the review to 580958af7ee10b7bd0b6131be24b83cb3c0fcd80 with an identical code tree)
- Base/start: 3e1ae894aacd153a4ab0be16cfa2665419b22dab
- Commits reviewed: 4 (727d2a4, 59e3625, 4e0414c, 469294d; after the rebase 778c45c, c3184f6, 5e9d229, 580958a)

Summary: 0 P0, 0 P1, 0 P2, 0 P3

## Previous findings

- CR-1 (stray shell settings override deploy/<env>.env): resolved for `up.sh`. `scripts/deploy/up.sh:66` unsets `APP_ENV BASE_URL CORS_ORIGINS LOG_LEVEL API_PORT WEB_PORT DB_PORT API_BASE_URL` before the network check and compose call. Cross-checked against every `${...}` interpolation in `deploy/compose.yaml`: the remaining shell-sourced names are `APP_VERSION`/`APP_COMMIT` (set by the script), the five `FAULT_*` (section 6), `IMAGE_REGISTRY` and `OTEL_EXPORTER_OTLP_ENDPOINT`, which are documented as deliberate overrides in the up.sh header (lines 15-19) and docs/ARCHITECTURE.md:71-74. `unset` of unset variables is fine under `set -eu`. Test `does not pass stray environment settings ...` (deploy-compose.test.ts:405-415) sets all eight to local-dev values and asserts compose sees only APP_VERSION/APP_COMMIT; the fake docker's grep now records these names, so the test would fail on the old script.
- CR-2 (criterion 4's 500 depends on tbb-faults): handled by the parent with `verify --skip` plus an assumption, as recommended. Not re-assessed here.
- CR-3 (network preflight hard-wired to docker): resolved. `up.sh:68-70` uses `"${CONTAINER_CLI:-docker}"` for the check and in the hint, consistent with the project's existing `CONTAINER_CLI` name. Covered by two tests (deploy-compose.test.ts:443-462) with a fake `podman`, including that docker is not used for the check and the hint names podman.

## Other changes in the fix commit

- FAULT argument filter (`up.sh:49-57`) now accepts exactly the five documented names from testbed-spec section 5; prefixes/extensions (`FAULT_LATENCY=1`, `FAULT_ROUTES_X=all`) do not match the case patterns, and non-identifier names now get the usage message instead of an `export` shell error. FAULT_* inherited from the environment are still passed through unvalidated, as documented; compose only interpolates the five names, so other ones are inert.
- An invalid version now prints the usage line (exit 2), and the bad-argument table asserts the exact usage line for all 19 cases.
- `FAULT_ROUTES=redirect` in the tests replaced by the valid value `resolve`.
- No change to deploy/compose.yaml or the env files, so the section 2-5 wiring verified in the previous review is unchanged.

## New tests

Read in full (deploy-compose.test.ts:237-469). The sandbox copies only up.sh, puts fake CLIs first on PATH and passes a minimal env, so nothing leaks from the machine and no compose project is touched. Assertions check observable behaviour (exit code, stderr text, the arguments and environment compose receives). The fake `podman` logs `"$*"` as one field, which matches the `["podman", "network inspect tfp-testbed-obs"]` expectation. I could not execute the suite in this session (running tests was not permitted); the fixer reports `npx vitest run test/deploy-compose.test.ts` 62 passed and `sh .taskcheck` passing.

## P0 Critical

None.

## P1 High

None.

## P2 Medium

None.

## P3 Low

None.

## Notes for the parent (not findings)

- The CR-1 protection lives in `up.sh` only. TFP's harness (`testbed/deploy`, outside this repo) runs the compose command directly, so it relies on its own clean environment; the compose header (deploy/compose.yaml:6) already says settings come from the env file "or the deploy's shell". Nothing to change in this task.
- At the time of this review the working tree held uncommitted test additions in `api/test/deploy-compose.test.ts` (`a stray APP_VERSION in its shell is replaced by the version argument`, `names the rejected argument and the five accepted FAULT_* names`), presumably from the test-writer. Both are consistent with `up.sh:54` and `up.sh:63-64`. They are outside the committed scope reviewed here; once committed they change only test code.
- The previous note on evidence wording still applies: a FAULT redeploy recreates QA's `migrate`, `seed` and `api` (shared `x-app-env` anchor), while db and web stay untouched.

## Review conclusion

No material issues found. CR-1 and CR-3 are resolved without regressions; CR-2 is left to the parent's evidence handling (criterion 4 skipped with a reason).
