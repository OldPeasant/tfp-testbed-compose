# Code Review

Date: 2026-12-08

Task: tbb-ci GitHub Actions workflow (thin)

Scope: final revision, committed changes `git merge-base HEAD origin/main`..HEAD = 3ccbfdab22fb7a5c61bda50c1e59d4a8d3de58d0..b68e8dda263a0b15ab14310bd68477a25866fa83 (`.github/workflows/ci.yml`, `scripts/ci/test.sh`, `scripts/ci/build.sh`, `scripts/ci/scan.sh`, `.gitignore`, `api/test/ci-scripts.test.ts`). Re-review after the fixes for CR-1..CR-4 (previous revision) and TW-2/TW-3.

Requirements:
- `tasks/tbb-ci.md` acceptance criteria and its 4 recorded assumptions
- `docs/testbed-environments.md` section 3 (version = first 12 hex characters of the commit sha; build once, never from a dirty tree), via the task and the previous review
- `AGENTS.md` "Project notes" (no logic in workflow files; logic in `scripts/`, where it is tested)
- `docs/QUALITY.md` (report format)
- Previous report (CR-1..CR-4), `reviews/tbb-ci/fixes.md`, `reviews/tbb-ci/tests.md`
- Parent instructions: pinned action SHAs checked by the parent with `git ls-remote --tags` (checkout fbc6f399... = v5.1.0, setup-node a0853c24... = v5.0.0, upload-artifact 330a01c4... = v5.0.0); green Actions run 48021085196 for the pre-fix commit

Git range:
- Branch: main
- HEAD: b68e8dda263a0b15ab14310bd68477a25866fa83
- Base/start: 3ccbfdab22fb7a5c61bda50c1e59d4a8d3de58d0 (`origin/main`, read from `.git/refs/remotes/origin/main`)
- Commits reviewed: 3 (002257b workflow and scripts; 2ba3520 tests and review reports; b68e8dd fixes: skip existing tags, pin actions by sha, guard dirty local pushes, keep scan report on findings)
- Uncommitted changes: none per the session's git status snapshot (clean)

Method: Bash was not available to this reviewer (permission denied), so git commands, shellcheck, the test suite and network lookups could not be run. The final files were read in full with the Read tool; refs were read from `.git/`; the commit list is from the session's git log snapshot. The pinned action SHAs and the GitHub run were not independently re-checked; the parent's `git ls-remote` evidence is relied on for the SHA-to-tag mapping.

Summary: 0 P0, 0 P1, 1 P2, 2 P3

## P0 Critical

None.

## P1 High

None.

## P2 Medium

- [ ] **CR-1 | The final workflow and build path have not run on GitHub; the green run is of the pre-fix code**
    - File: `.github/workflows/ci.yml:20-47`, `scripts/ci/build.sh:51-70`
    - Category: Tests
    - Problem: The only GitHub evidence is run 48021085196 for commit ac83781, which predates the fixes (and is no longer in the history after the rebase). Since then the workflow itself changed (all five `uses:` now reference commit SHAs; a job-level `concurrency` group on the build job) and `build.sh` gained the `docker manifest inspect` gate. None of this has executed on GitHub: the SHA references are only verified as tag mappings, and the `manifest inspect` behaviour against GHCR (exit status for a missing tag in a not-yet-existing or existing package, after `docker login` with `GITHUB_TOKEN`) is only exercised by a fake `docker` in `api/test/ci-scripts.test.ts`.
    - Why it matters: Criterion 4 asks for a green run of "a commit of this task"; the literal wording is met by ac83781, but the evidence does not cover the code being shipped. A wrong SHA or a GHCR answer the fake does not model would make the first post-`done` run on main fail, with no image for that version.
    - Suggested fix: Before `done`, push the final commit to `wip/tbb-ci` (the workflow triggers on `wip/**`) and record that run's link as criterion-4 evidence; ideally re-run its build job once so the "exists, skipped" path is seen working against GHCR too.

## P3 Low

- [ ] **CR-2 | `manifest inspect` treats every error as "tag missing" and then rebuilds and pushes over the tag**
    - File: `scripts/ci/build.sh:57-61`
    - Category: Correctness
    - Problem: `docker manifest inspect "$ref" >/dev/null 2>&1` is used as a boolean: any non-zero exit (network error, registry 5xx, rate limit, auth failure) is handled like "no such manifest", so the script builds a new image and pushes it to the existing version tag. The comment on line 57 promises the tag "is never rebuilt or overwritten", which only holds when the registry answers correctly.
    - Why it matters: In the rare case of a transient registry error on a re-run or on the `main` run of a sha already built on `wip/<id>`, the version tag gets a different digest, which is exactly what the "build once" fix (previous CR-1) is meant to prevent. Likelihood is low because a registry that fails the inspect will often fail the push as well.
    - Suggested fix: Capture the inspect stderr; skip on exit 0, build only when the error says the manifest is unknown (`no such manifest` / `manifest unknown`), and fail the job on any other error. Confirm on GHCR which message a not-yet-existing package returns before tightening (see CR-1), and add a fake-docker test for the "other error" case.

- [ ] **CR-3 | Scan report is not uploaded when `scan.sh` exits non-zero**
    - File: `.github/workflows/ci.yml:46-51`
    - Category: Correctness
    - Problem: `scan.sh` now keeps the report and propagates Trivy's status when `SCAN_EXIT_CODE != 0` (commit b68e8dd, "keep scan report on findings"), but the `upload-artifact` step has no `if:` condition, so it is skipped whenever the scan step fails. The kept report therefore never reaches the `trivy-deps` artifact in exactly the case the fix was made for.
    - Why it matters: With the default `SCAN_EXIT_CODE=0` (recorded assumption: report only) CI is unaffected today; it becomes relevant as soon as someone enables gating, when the findings report that `scan.py import` needs is lost.
    - Suggested fix: Add `if: ${{ !cancelled() }}` to the upload step (pure wiring; `if-no-files-found: error` still flags a run that produced no report), or record that the upload intentionally happens only on success.

## Previous findings

- Previous CR-1 (same commit built and pushed more than once): resolved. `build.sh:57-61` skips build and push for a tag that already exists when `PUSH=1`; the build job is serialized per sha (`ci.yml:30-32`); tests cover one/both tags existing and `PUSH=0` not querying the registry. Residual error-handling weakness reported as CR-2 above.
- Previous CR-2 (no tests for the scripts): resolved. `api/test/ci-scripts.test.ts` runs the real scripts with a fake `docker` on `PATH` (version derivation, lower-cased prefix, token on stdin only, invalid COMMIT/PUSH/SCAN_REPORT, failure propagation, dirty-tree guard, skip-existing, scan exit status) and checks the workflow shape; it lives in the `api` workspace and therefore runs in `scripts/check.sh`.
- Previous CR-3 (actions on mutable tags): resolved. All five `uses:` reference 40-hex commit SHAs with the tag as a comment; a test enforces the format. SHA-to-tag mapping per the parent's `git ls-remote --tags` evidence (not re-checked here).
- Previous CR-4 (dirty tree tagged with HEAD sha): resolved. `build.sh:22-25,47-49` refuses `PUSH=1` with a sha from `git rev-parse HEAD` and a non-empty `git status --porcelain`, before any docker call; `COMMIT`/`GITHUB_SHA` bypass it as documented. Tests cover dirty, clean and both bypasses.
- TW-2: `scan.sh:32-55` is correct under `set -eu`: `cmd > "$tmp" || status=$?` is an `||` list, so `set -e` does not fire and the status is captured; a non-empty temp file is moved into place, an empty one removed with status forced to non-zero. TW-3: `PUSH` is validated to `0|1` first (`build.sh:16-20`).

## Criteria check

1. Jobs `test`, `build`, `scan`; the only `run:` steps are `sh scripts/ci/{test,build,scan}.sh`; other steps are checkout, setup-node (`.nvmrc`) and upload-artifact, per the recorded assumption. `test.sh` execs `scripts/check.sh`. Met.
2. `build.sh` builds `api` and `web` with their Dockerfiles from the repo root, tags `ghcr.io/<lower-cased owner/repo>/{api,web}:<first 12 chars of GITHUB_SHA>`, logs in via `--password-stdin`, pushes, and does not overwrite an existing tag. Met in code; the post-fix path is not yet shown on GitHub (CR-1).
3. `scan.sh` runs pinned `aquasec/trivy:0.77.0@sha256:...` `fs --scanners vuln --format json` on a read-only mount into `reports/trivy-deps.json` (git-ignored); the workflow uploads it as `trivy-deps` with `if-no-files-found: error`. Met (upload on non-zero scan exit: CR-3).
4. Green run 48021085196 exists for pre-fix commit ac83781 (per the parent). Literally met; the final revision is not yet evidenced (CR-1).
5. Node from `.nvmrc` (24) in `test`; Postgres comes from the same `check.sh` / `api/test/setup.ts` in CI and locally. Met.

## Review conclusion

Material issues found; fix before completing the task. There are no P0/P1 defects, and all four earlier findings are resolved. Before `done`, the final revision should get its own green GitHub Actions run, recorded as evidence (CR-1). CR-2 and CR-3 are low-priority hardening items; fix them or give them an explicit disposition.
