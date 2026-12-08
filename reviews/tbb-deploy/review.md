# Code Review

Date: 2026-12-08

Task: tbb-deploy - Compose files for three environments

Scope: final task code at revision a1bc2f22a459e3f584d58657a52bdf2c1566a546. Full task scope `git diff f387bec9..a1bc2f22` excluding `tasks/` and `reviews/` (deploy/compose.yaml, deploy/dev.env, deploy/qa.env, deploy/prod.env, scripts/deploy/up.sh, docs/ARCHITECTURE.md, api/test/deploy-compose.test.ts). Focus of this round: the fix commit for CR-1 and CR-3 of the first review (originally 469294d, now 975aa01 after rebases; the code tree is unchanged by the rebases) and the test-only commit a1bc2f2 (`git diff 975aa01 a1bc2f2 -- api/test`: two new up.sh tests, 14 lines). `git diff --stat 580958a a1bc2f2 -- . ':!tasks' ':!reviews'` shows only those 14 test lines, so no production code changed since the CR-1/CR-3 re-review.

Requirements:
- tasks/tbb-deploy.md acceptance criteria 1-4 and the recorded assumptions
- docs/testbed-environments.md sections 2-6 and docs/testbed-spec.md section 5 (authoritative, read-only)
- AGENTS.md project notes, docs/ARCHITECTURE.md, docs/QUALITY.md
- first review (CR-1..CR-3) and reviews/tbb-deploy/fixes.md

Git range:
- Branch: main
- HEAD: a1bc2f22a459e3f584d58657a52bdf2c1566a546 (reviewed revision)
- Base/start: f387bec90b1a3a6fb6eb88c2a11818527ad5952a (task's assume commit, `git merge-base HEAD origin/main`; was 3e1ae894 before the rebases)
- Commits reviewed: 5 (7d76881, c391c4d, 4bf99dd, 975aa01, a1bc2f2)

Summary: 0 P0, 0 P1, 0 P2, 0 P3

## Previous findings

- CR-1 (stray shell settings override deploy/<env>.env): resolved for `up.sh`. `scripts/deploy/up.sh:66` unsets `APP_ENV BASE_URL CORS_ORIGINS LOG_LEVEL API_PORT WEB_PORT DB_PORT API_BASE_URL` before the network check and compose call. Cross-checked against every `${...}` interpolation in `deploy/compose.yaml`: the remaining shell-sourced names are `APP_VERSION`/`APP_COMMIT` (set by the script), the five `FAULT_*` (section 6), `IMAGE_REGISTRY` and `OTEL_EXPORTER_OTLP_ENDPOINT`, which are documented as deliberate overrides in the up.sh header (lines 15-19) and docs/ARCHITECTURE.md:71-74. `unset` of unset variables is fine under `set -eu`. Test `does not pass stray environment settings ...` (deploy-compose.test.ts:405-415) sets all eight to local-dev values and asserts compose sees only APP_VERSION/APP_COMMIT; the fake docker's grep records these names, so the test would fail on the old script.
- CR-2 (criterion 4's 500 depends on tbb-faults): handled by the parent with `verify --skip` plus an assumption, as recommended. Not re-assessed here.
- CR-3 (network preflight hard-wired to docker): resolved. `up.sh:68-70` uses `"${CONTAINER_CLI:-docker}"` for the check and in the hint, consistent with the project's existing `CONTAINER_CLI` name. Covered by two tests with a fake `podman`, including that docker is not used for the check and the hint names podman.

## Other changes in the fix commit

- FAULT argument filter (`up.sh:49-57`) accepts exactly the five documented names from testbed-spec section 5; prefixes/extensions (`FAULT_LATENCY=1`, `FAULT_ROUTES_X=all`) do not match the case patterns, and non-identifier names get the usage message instead of an `export` shell error. FAULT_* inherited from the environment are still passed through unvalidated, as documented; compose only interpolates the five names, so other ones are inert.
- An invalid version prints the usage line (exit 2), and the bad-argument table asserts the exact usage line for all 19 cases.
- `FAULT_ROUTES=redirect` in the tests replaced by the valid value `resolve`.
- No change to deploy/compose.yaml or the env files, so the section 2-5 wiring verified in the first review is unchanged.

## Tests

Read the up.sh tests in full (deploy-compose.test.ts:237-483). The sandbox copies only up.sh, puts fake CLIs first on PATH and passes a minimal env, so nothing leaks from the machine and no compose project is touched. Assertions check observable behaviour (exit code, stderr text, the arguments and environment compose receives). The fake `podman` logs `"$*"` as one field, which matches the `["podman", "network inspect tfp-testbed-obs"]` expectation.

The two tests added in a1bc2f2:
- `a stray APP_VERSION in its shell is replaced by the version argument`: passes `APP_VERSION=fedcba987654` in the environment and expects compose to see the version argument. Matches `up.sh:63-64` (`APP_VERSION="$version"`, then export), and guards the "version only comes from the deploy" part of criterion 2 for this script.
- `names the rejected argument and the five accepted FAULT_* names`: `FAULT_FOO=1` exits 2 and stderr contains `'FAULT_FOO=1'` and all five names. Matches the message at `up.sh:54`. It overlaps partly with the table case `an undocumented FAULT_ name` (exit 2 + usage), but asserts the diagnostic content, which the table does not; not redundant.

Both tests are correct and behaviour-based. I could not execute the suite in this session (running tests was not permitted); the fixer reports `npx vitest run test/deploy-compose.test.ts` 62 passed and `sh .taskcheck` passing before these two tests were added, so the parent's final validation should cover them.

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
- Evidence wording: a FAULT redeploy recreates QA's `migrate`, `seed` and `api` (shared `x-app-env` anchor), while db and web stay untouched.

## Review conclusion

No material issues found. CR-1 and CR-3 are resolved without regressions, the two new tests are correct, and CR-2 is left to the parent's evidence handling (criterion 4 skipped with a reason).
