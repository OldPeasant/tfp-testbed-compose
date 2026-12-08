# Code Review

Date: 2026-12-08

Task: tbb-ci GitHub Actions workflow (thin)

Scope: final revision, committed changes `git merge-base HEAD origin/main`..HEAD = 4103cf51109e7376eb90153503811282d0070f1c..725289046d956a2561205f53ad546ba50f6dc57c (`.github/workflows/ci.yml`, `scripts/ci/test.sh`, `scripts/ci/build.sh`, `scripts/ci/scan.sh`, `.gitignore`, `api/test/ci-scripts.test.ts`). This is a re-review: the production code was reviewed in full at 3fbdbba (pre-rebase b68e8dd); the only code change since is 7252890, which adds 6 test cases to `api/test/ci-scripts.test.ts` (`git diff HEAD~1 -- api/test`). `git diff HEAD~1 --stat -- .github scripts` is empty, so the workflow and scripts are unchanged.

Requirements:
- `tasks/tbb-ci.md` acceptance criteria and its 4 recorded assumptions
- `docs/testbed-environments.md` section 3 (version = first 12 hex characters of the commit sha; build once, never from a dirty tree), via the task and the previous review
- `AGENTS.md` "Project notes" (no logic in workflow files; logic in `scripts/`, where it is tested)
- `docs/QUALITY.md` (report format)
- Previous reports (CR-1..CR-4 of the first review), `reviews/tbb-ci/fixes.md`, `reviews/tbb-ci/tests.md`
- Parent instructions: pinned action SHAs checked by the parent with `git ls-remote --tags` (checkout fbc6f399... = v5.1.0, setup-node a0853c24... = v5.0.0, upload-artifact 330a01c4... = v5.0.0); the parent will record the GitHub Actions run of the final commit as criterion-4 evidence before `done`

Git range:
- Branch: main
- HEAD: 725289046d956a2561205f53ad546ba50f6dc57c
- Base/start: 4103cf51109e7376eb90153503811282d0070f1c (`git merge-base HEAD origin/main`, equal to `origin/main`)
- Commits reviewed: 4 (0c663f9 workflow and scripts; 7c59c65 tests and review reports; 3fbdbba fixes: skip existing tags, pin actions by sha, guard dirty local pushes, keep scan report on findings; 7252890 more script tests and re-review reports)
- Uncommitted changes: none (session git status: clean)

Method: the test diff of 7252890 and the final `scripts/ci/build.sh`, `scripts/ci/scan.sh`, `.github/workflows/ci.yml` and `api/test/ci-scripts.test.ts` were read in full and each new assertion was traced against the script code. The test suite was not run by this reviewer (the `api` Vitest global setup starts a Postgres container, and later Bash calls were denied in this session); test results are those reported in `reviews/tbb-ci/tests.md`. The pinned action SHAs and GitHub runs were not independently re-checked.

Summary: 0 P0, 0 P1, 1 P2, 2 P3

## P0 Critical

None.

## P1 High

None.

## P2 Medium

- [ ] **CR-1 | The final workflow and build path have not yet been shown on GitHub; the recorded green run is of the pre-fix code**
    - File: `.github/workflows/ci.yml:20-47`, `scripts/ci/build.sh:55-70`
    - Category: Tests
    - Problem: The only GitHub evidence so far is run 48021085196 for commit ac83781, which predates the fixes (and is no longer in the history after the rebase). Since then the workflow itself changed (all five `uses:` reference commit SHAs; a job-level `concurrency` group on the build job) and `build.sh` gained the `docker manifest inspect` gate. These changes are only exercised by a fake `docker` in `api/test/ci-scripts.test.ts`; the SHA references are verified only as tag mappings, and the GHCR answer to `manifest inspect` for a missing tag is not modelled against the real registry.
    - Why it matters: Criterion 4 asks for a green run of "a commit of this task"; the literal wording is met by ac83781, but the evidence does not cover the code being shipped. A wrong SHA or a GHCR answer the fake does not model would make the first post-`done` run on main fail, with no image for that version.
    - Suggested fix: As the parent plans: push the final commit (7252890 or its rebased equivalent) to `wip/tbb-ci` (the workflow triggers on `wip/**`) and record that run's link and result as criterion-4 evidence before `done`; ideally re-run its build job once so the "exists, skipped" path is seen against GHCR too. This finding is resolved once that evidence is recorded.

## P3 Low

- [ ] **CR-2 | `manifest inspect` treats every error as "tag missing" and then rebuilds and pushes over the tag**
    - File: `scripts/ci/build.sh:57-61`
    - Category: Correctness
    - Problem: `docker manifest inspect "$ref" >/dev/null 2>&1` is used as a boolean: any non-zero exit (network error, registry 5xx, rate limit, auth failure) is handled like "no such manifest", so the script builds a new image and pushes it to the existing version tag. The comment on line 57 promises the tag "is never rebuilt or overwritten", which only holds when the registry answers correctly.
    - Why it matters: In the rare case of a transient registry error on a re-run or on the `main` run of a sha already built on `wip/<id>`, the version tag gets a different digest, which is exactly what the "build once" fix is meant to prevent. Likelihood is low because a registry that fails the inspect will often fail the push as well.
    - Suggested fix: Capture the inspect stderr; skip on exit 0, build only when the error says the manifest is unknown (`no such manifest` / `manifest unknown`), and fail the job on any other error. Confirm on GHCR which message a not-yet-existing package returns before tightening (see CR-1), and add a fake-docker test for the "other error" case. Alternatively record an explicit disposition (accepted risk).

- [ ] **CR-3 | Scan report is not uploaded when `scan.sh` exits non-zero**
    - File: `.github/workflows/ci.yml:46-51`
    - Category: Correctness
    - Problem: `scan.sh` keeps the report and propagates Trivy's status when `SCAN_EXIT_CODE != 0` ("keep scan report on findings"), but the `upload-artifact` step has no `if:` condition, so it is skipped whenever the scan step fails. The kept report therefore never reaches the `trivy-deps` artifact in exactly the case that change was made for.
    - Why it matters: With the default `SCAN_EXIT_CODE=0` (recorded assumption: report only) CI is unaffected today; it becomes relevant as soon as someone enables gating, when the findings report that `scan.py import` needs is lost.
    - Suggested fix: Add `if: ${{ !cancelled() }}` to the upload step (pure wiring; `if-no-files-found: error` still flags a run that produced no report), or record that the upload intentionally happens only on success.

## Review of the 7252890 test diff

No new findings. Each added case was traced against the unchanged scripts:

- `PUSH=0` with the sha from `git rev-parse HEAD` on a dirty tree: `build.sh:47` only guards `PUSH=1`, so the build runs with HEAD's first 12 characters and nothing is pushed; the test asserts exactly that (both tags, no `push`).
- Empty `PUSH`: `build.sh:16` uses `${PUSH:-1}`, so an empty value means push; the test asserts two pushes. Correct.
- No `COMMIT`/`GITHUB_SHA` outside a git repository: `GIT_CEILING_DIRECTORIES=dirname(sb.root)` stops discovery at the sandbox, so `git rev-parse HEAD` fails; whether `sh` exits on the failed command substitution or continues to the empty-COMMIT check (`build.sh:27-29`, exit 2), the status is non-zero and no docker call happens. The test asserts only "non-zero", which is the robust choice across `sh` implementations.
- Trivy exits 0 with no output: `scan.sh:116-125` removes the empty temp file, forces status 1 and prints "Trivy wrote no report"; the test checks status 1, the message, and that neither the report nor `.tmp` exists.
- Trivy exits 5 with no output: status 5 is kept and "Trivy exited with status 5" is printed; the test's `toContain("status 5")` matches that line.
- Workflow shape: `needs: test` on the build job, `packages: write` exactly once (inside the build job) and top-level `permissions: contents: read` match `ci.yml:9-10,27,33-35`. The regexes are anchored to the job indentation used elsewhere in the file.
- The `FAKE_DOCKER_RUN_EMPTY` addition to the fake keeps the previous default behaviour (prints the fake report unless set to `1`), so the existing scan tests are unaffected.

Flakiness and conventions: the new cases use the same per-test temp sandbox, minimal env, and `afterEach` cleanup as the existing ones; no network, timing or shared state is involved, and no existing assertion was weakened or removed.

## Previous findings (first review)

- Previous CR-1 (same commit built and pushed more than once): resolved. `build.sh:57-61` skips build and push for a tag that already exists when `PUSH=1`; the build job is serialized per sha (`ci.yml:30-32`); tests cover one/both tags existing and `PUSH=0` not querying the registry. Residual error-handling weakness reported as CR-2 above.
- Previous CR-2 (no tests for the scripts): resolved, and extended by 7252890 (see above).
- Previous CR-3 (actions on mutable tags): resolved. All five `uses:` reference 40-hex commit SHAs with the tag as a comment; a test enforces the format. SHA-to-tag mapping per the parent's `git ls-remote --tags` evidence (not re-checked here).
- Previous CR-4 (dirty tree tagged with HEAD sha): resolved. `build.sh:22-25,46-49` refuses `PUSH=1` with a sha from `git rev-parse HEAD` and a non-empty `git status --porcelain`, before any docker call; `COMMIT`/`GITHUB_SHA` bypass it as documented. Tests now cover dirty/`PUSH=1`, dirty/`PUSH=0`, clean, both bypasses, and no repository at all.
- TW-2/TW-3 (scan status handling under `set -eu`, `PUSH` validation): correct as previously analysed; the new empty-output tests confirm the status handling in `scan.sh:115-125`.

## Criteria check

1. Jobs `test`, `build`, `scan`; the only `run:` steps are `sh scripts/ci/{test,build,scan}.sh`; other steps are checkout, setup-node (`.nvmrc`) and upload-artifact, per the recorded assumption. `test.sh` execs `scripts/check.sh`. Met.
2. `build.sh` builds `api` and `web` with their Dockerfiles from the repo root, tags `ghcr.io/<lower-cased owner/repo>/{api,web}:<first 12 chars of GITHUB_SHA>`, logs in via `--password-stdin`, pushes, and does not overwrite an existing tag. Met in code; the post-fix path is not yet shown on GitHub (CR-1).
3. `scan.sh` runs pinned `aquasec/trivy:0.77.0@sha256:...` `fs --scanners vuln --format json` on a read-only mount into `reports/trivy-deps.json` (git-ignored); the workflow uploads it as `trivy-deps` with `if-no-files-found: error`. Met (upload on non-zero scan exit: CR-3).
4. Green run 48021085196 exists for pre-fix commit ac83781 (per the parent). Literally met; the final revision still needs its own run recorded (CR-1; the parent has stated it will record it before `done`).
5. Node from `.nvmrc` (24) in `test`; Postgres comes from the same `check.sh` / `api/test/setup.ts` in CI and locally. Met.

## Review conclusion

Material issues found; fix before completing the task. There are no P0/P1 defects, the 7252890 test additions are correct and add no new findings, and all four earlier findings are resolved. The one remaining blocking item is evidence, not code: CR-1 is resolved once a green GitHub Actions run of the final commit is recorded as criterion-4 evidence, as the parent plans. CR-2 and CR-3 are low-priority hardening items; fix them or record an explicit disposition in `quality.json`.
