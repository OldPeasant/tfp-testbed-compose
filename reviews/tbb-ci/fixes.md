# Fix Report

Date: 2026-12-08

Task: tbb-ci GitHub Actions workflow (thin)

Scope: current task; approved findings CR-1, CR-3, CR-4 from `reviews/tbb-ci/review.md` and TW-2, TW-3 from `reviews/tbb-ci/tests.md`, applied as uncommitted changes on top of 4e479db (`scripts/ci/build.sh`, `scripts/ci/scan.sh`, `.github/workflows/ci.yml`, `api/test/ci-scripts.test.ts`). File modes unchanged (scripts stay 755).

## Fixed findings

### CR-1 — The same commit is built and pushed more than once, overwriting the version tag

Files changed:
- `scripts/ci/build.sh`
- `.github/workflows/ci.yml`
- `api/test/ci-scripts.test.ts`

Problem:
`build.sh` always built and pushed `<prefix>/{api,web}:<version>`, so a re-run, a manual dispatch or the `main` run of a sha already built on `wip/<id>` overwrote the tag with a new digest; per-ref concurrency let those runs race.

Fix:
With `PUSH=1`, before building each image `build.sh` runs `docker manifest inspect "$ref"` (after the registry login); if the tag exists it prints `build: $ref exists, skipped` and skips build and push for that image. `PUSH=0` does not query the registry. The `build` job got its own `concurrency: { group: build-${{ github.sha }}, cancel-in-progress: false }`; the workflow-level per-ref group is kept.

Validation:
- New tests: one existing tag is skipped, both existing means nothing built/pushed, PUSH=0 never queries the registry, the push path calls `manifest inspect` per image before building, the build job's concurrency is grouped by `github.sha`. The fake docker answers `manifest inspect` with not-found unless the ref is listed in `FAKE_DOCKER_EXISTING`.
- `npx vitest run test/ci-scripts.test.ts` (in `api/`) — Pass

### CR-3 — GitHub actions pinned by mutable tags

Files changed:
- `.github/workflows/ci.yml`
- `api/test/ci-scripts.test.ts`

Problem:
`actions/checkout@v5`, `actions/setup-node@v5` and `actions/upload-artifact@v5` were referenced by movable tags in jobs that include one holding `packages: write`.

Fix:
Pinned to the commit SHAs the parent supplied, with the tag as a comment: checkout `fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09 # v5.1.0`, setup-node `a0853c24544627f65ddf259abe73b1d18a591444 # v5.0.0`, upload-artifact `330a01c490aca151604b8cf639adc76d48f6c5d4 # v5.0.0`. The SHAs were not checked against GitHub here (no network lookup was done); the first workflow run on GitHub will show whether they resolve.

Validation:
- New test: all 5 `uses:` references are `owner/repo@<40 hex>`.
- `npx vitest run test/ci-scripts.test.ts` — Pass

### CR-4 — `build.sh` run outside CI can tag a dirty working tree with the HEAD sha

Files changed:
- `scripts/ci/build.sh`
- `api/test/ci-scripts.test.ts`

Problem:
Without `COMMIT`/`GITHUB_SHA`, the version came from `git rev-parse HEAD` while the build context was the working tree, and the default `PUSH=1` pushed it even when the tree had uncommitted changes.

Fix:
When neither `COMMIT` nor `GITHUB_SHA` is set (sha derived from HEAD) and `PUSH=1`, `build.sh` exits 2 with "working tree is dirty" if `git status --porcelain` is non-empty, before any docker call. If `COMMIT` or `GITHUB_SHA` is set, there is no check.

Validation:
- New tests: dirty tree + sha from HEAD + PUSH=1 exits 2 with no docker calls; clean tree (everything git-ignored) builds and pushes with HEAD's 12-char version; COMMIT or GITHUB_SHA set skips the check on a dirty tree.
- `npx vitest run test/ci-scripts.test.ts` — Pass

### TW-2 — `scan.sh` loses the report when Trivy exits non-zero on findings

Files changed:
- `scripts/ci/scan.sh`
- `api/test/ci-scripts.test.ts`

Problem:
With `SCAN_EXIT_CODE != 0` and findings, `set -e` stopped the script before the `mv`, so the report stayed at `$SCAN_REPORT.tmp`.

Fix:
`scan.sh` now saves Trivy's exit status. If the temp file is non-empty it is moved into place; otherwise it is removed and "Trivy wrote no report" is logged. A non-zero status is then returned. If Trivy exits 0 but writes nothing, the script fails with status 1 and leaves no report, because an empty report cannot be imported. This is a small addition to the requested behavior.

Validation:
- New test: `SCAN_EXIT_CODE=3` with the fake Trivy exiting 3 leaves a valid report at `reports/trivy-deps.json`, no `.tmp`, and the script exits 3. The existing failure test also checks that no `.tmp` file remains.
- `npx vitest run test/ci-scripts.test.ts` — Pass

### TW-3 — `build.sh` silently treats any `PUSH` other than `1` as "do not push"

Files changed:
- `scripts/ci/build.sh`
- `api/test/ci-scripts.test.ts`

Problem:
Values such as `PUSH=true` silently disabled the push.

Fix:
`PUSH` (default `1`) is checked first. Anything except `0` or `1` exits 2 with "PUSH must be 0 or 1" before any git or docker call. An empty `PUSH` still means the default, as before.

Validation:
- New tests: `PUSH` = `true`, `yes`, `2` and `01` each exit 2 with no docker calls.
- `npx vitest run test/ci-scripts.test.ts` — Pass

## Not fixed

None. CR-2 (missing tests) was already handled by the test-writer and was not in the supplied list. TW-1 (file modes) was not in the supplied list either; the working tree was clean at the start and modes were left unchanged.

## Validation summary

Focused tests:
- `npx vitest run test/ci-scripts.test.ts` (in `api/`) — Pass, 46 tests (one first run failed on a wrong count in my new pinning test: 5 `uses:` lines, not 4. I fixed the expected count, not the workflow.)

Full test suite:
- Run as part of `.taskcheck`: api 79 passed, web 80 passed.

Lint/type-check/build:
- `npx eslint .` — Pass (no output)
- `npm run --silent typecheck --workspaces` — Pass (no output)

`.taskcheck`:
- `sh .taskcheck` — Pass (`check: ok`)

Remaining unresolved findings:
0

## Final status

All validated findings fixed and validation passed.
