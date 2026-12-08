# Code Review

Date: 2026-12-08

Task: tbb-ci GitHub Actions workflow (thin)

Scope: committed changes 44a5f57d7d3fdb87de541389b8da57ba9de4b1dc..ac83781e2d3f15fb263189716cf760e22c8c817d (`.github/workflows/ci.yml`, `scripts/ci/test.sh`, `scripts/ci/build.sh`, `scripts/ci/scan.sh`, `.gitignore`)

Requirements:
- `tasks/tbb-ci.md` acceptance criteria and the 4 recorded assumptions
- `SPEC.md` (CI is thin and calls `scripts/` only)
- `docs/testbed-environments.md` section 3 (version = first 12 hex characters of the commit sha, build once)
- `AGENTS.md` "Project notes" (no logic in workflow files; logic goes in `scripts/` where it is tested)
- `docs/ARCHITECTURE.md`, `scripts/check.sh`, `api/test/setup.ts` (Postgres image), `.nvmrc`, `api/Dockerfile`, `web/Dockerfile`, `.dockerignore`
- `docs/QUALITY.md` (report format)

Git range:
- Branch: main
- HEAD: ac83781e2d3f15fb263189716cf760e22c8c817d
- Base/start: 44a5f57d7d3fdb87de541389b8da57ba9de4b1dc
- Commits reviewed: 1 (ac83781 "tbb-ci: thin GitHub Actions workflow and scripts/ci (test, build, scan)")
- Uncommitted changes: yes, mode-only changes (100755 -> 100644) on `scripts/ci/{build,scan,test}.sh`; not reviewed as code (see Notes)

Commands run (read-only):
- `git log --oneline 44a5f57..HEAD`, `git diff 44a5f57..HEAD`, `git diff`, `git status --short` -> one commit, 5 files, 146 insertions; uncommitted mode changes only
- `python tasks.py verify tbb-ci` -> all 5 criteria still unverified
- `git branch -a` -> no `origin/wip/tbb-ci` yet
- `gh run list -R <origin repo> -L 5` -> no workflow runs listed
- shellcheck / actionlint / `dash -n` could not be run (tool permission denied); POSIX portability checked by reading

Summary: 0 P0, 0 P1, 2 P2, 2 P3

## P0 Critical

None.

## P1 High

None.

## P2 Medium

- [ ] **CR-1 | The same commit is built and pushed more than once, overwriting the version tag**
    - File: `.github/workflows/ci.yml:4-7`, `scripts/ci/build.sh:39-49`
    - Category: Correctness
    - Problem: The workflow runs on push to `main` and `wip/**` and on `workflow_dispatch`. `build.sh` always runs `docker build` and `docker push` for `<prefix>/{api,web}:<12-char sha>` and never checks whether that tag already exists. When `tasks.py done` pushes a commit to main that was already pushed to `wip/<id>` (fast-forward, same sha), when a run is re-run, or when the workflow is dispatched by hand, a second image is built for the same version and pushed over the existing tag. The `concurrency` group is per ref (`ci-${{ github.ref }}`), so the `wip/<id>` and `main` runs for one sha can even build in parallel. Docker builds are not byte-reproducible (layer timestamps, `npm ci` resolution of the base image `node:24-alpine`, `nginx-unprivileged:1-alpine` floating tags), so the tag gets a new digest.
    - Why it matters: `docs/testbed-environments.md` section 3 requires "Build once: one image per version, the same image for DEV, QA and PROD", and the task goal says "built once into images". A version tag that changes digest after DEV has been deployed means QA/PROD can run a different image than the one that was verified under the same version.
    - Suggested fix: In `build.sh`, before building each image, skip build and push when the tag already exists in the registry (e.g. `docker manifest inspect "$ref" >/dev/null 2>&1` / `docker buildx imagetools inspect`) and log that it was reused. Optionally widen the concurrency group to the sha (`ci-${{ github.sha }}`) so two refs with the same commit do not race.

- [ ] **CR-2 | Contract-relevant logic in `build.sh` / `scan.sh` has no tests**
    - File: `scripts/ci/build.sh:14-31`, `scripts/ci/scan.sh:22-24`
    - Category: Tests
    - Problem: `build.sh` derives the image version (hex validation, length >= 12, `cut -c1-12`), lowercases `GITHUB_REPOSITORY` into the GHCR prefix, and decides login/push; `scan.sh` validates `SCAN_REPORT`. None of this is exercised by any test, and `scripts/check.sh` does not run anything over `scripts/ci/`. The commit adds no test files.
    - Why it matters: `AGENTS.md` "Project notes" says logic belongs in `scripts/` "where it is tested". The version format is part of the shared contract (environments.md section 3) that the deploy harness relies on; a regression (e.g. wrong length or an upper-case owner in the ref) would only surface as a failed or mis-tagged push on GitHub.
    - Suggested fix: Add a small test (e.g. a Vitest or shell test run by `check.sh`) that runs `build.sh` with `PUSH=0` and a stubbed `docker` on `PATH`, asserting the computed refs (`ghcr.io/<lowercased owner>/<repo>/api:<12 chars>`), and the exit code 2 cases (non-hex, short sha, missing `IMAGE_PREFIX`/`GITHUB_REPOSITORY`); and a case for `scan.sh` rejecting absolute and `..` report paths.

## P3 Low

- [ ] **CR-3 | GitHub actions pinned by mutable tags while the job holds `packages: write`**
    - File: `.github/workflows/ci.yml:20-21`, `.github/workflows/ci.yml:33`, `.github/workflows/ci.yml:43`
    - Category: Security
    - Problem: `actions/checkout@v5`, `actions/setup-node@v5` and `actions/upload-artifact@v5` are referenced by movable major tags. Trivy was deliberately pinned by digest because of a tag compromise (recorded assumption), but the same reasoning is not applied to the actions. In the `build` job, `actions/checkout` runs with access to a `GITHUB_TOKEN` that has `packages: write`.
    - Why it matters: A moved tag would let changed action code push to the project's GHCR packages. Risk is low for first-party `actions/*`, but the pinning policy is inconsistent within the same change.
    - Suggested fix: Pin the three actions to full commit SHAs with the version as a trailing comment (e.g. `actions/checkout@<40-char sha> # v5.x.y`), or record an assumption that first-party actions stay on major tags.

- [ ] **CR-4 | `build.sh` run outside CI can tag a dirty working tree with the HEAD sha**
    - File: `scripts/ci/build.sh:14`, `scripts/ci/build.sh:41-45`
    - Category: Correctness
    - Problem: When `COMMIT`/`GITHUB_SHA` are not set, the version comes from `git rev-parse HEAD`, and `docker build` uses the working tree (`.`), which may contain uncommitted changes. `PUSH` defaults to `1`. The script documents local use via `IMAGE_PREFIX`, so a local run pushes an image whose content does not match its version.
    - Why it matters: environments.md section 3 requires images to come from a clean checkout of the commit ("never from a dirty working tree"). In CI the checkout is always clean, so this only affects manual use.
    - Suggested fix: When `GITHUB_SHA` is not set and `PUSH=1`, refuse to run if `git status --porcelain` is non-empty (or default `PUSH` to 0 outside CI).

## Criteria check

1. Jobs `test`, `build`, `scan` exist; every step that does work is a single `sh scripts/ci/<job>.sh`; the remaining steps are checkout, setup-node (`.nvmrc`) and upload-artifact, covered by the recorded assumption. `test.sh` execs `scripts/check.sh`. Met.
2. `build.sh` builds `api` and `web` from the repo root with their Dockerfiles, tags `ghcr.io/<owner lowercased>/<repo>/{api,web}:<first 12 chars of GITHUB_SHA>`, logs in with the job token via `--password-stdin`, and pushes. Job-level `packages: write` is set; top level is `contents: read`. Met in code, subject to CR-1; not yet shown to work on GitHub.
3. `scan.sh` runs `trivy fs --scanners vuln --format json` from `aquasec/trivy:0.77.0` pinned by digest against a read-only mount, JSON on stdout redirected to `reports/trivy-deps.json` via a temp file; the workflow uploads it as artifact `trivy-deps` with `if-no-files-found: error`. `reports/` is git-ignored. Met in code; not yet shown to work on GitHub.
4. No workflow run exists yet for this task (no `origin/wip/tbb-ci`, `gh run list` empty, criterion unverified). Not met yet; must be shown with a link before `done`.
5. Node: `setup-node` reads `.nvmrc` (`24`), matching `engines` `>=24 <25` and the `node:24-alpine` Dockerfiles. Postgres: the `test` job runs the same `check.sh`, whose API tests start `postgres:17-alpine` via Docker (`api/test/setup.ts:12`), available on `ubuntu-24.04`. Met.

Shell portability: all three scripts use `#!/bin/sh` and `set -eu`, quoted expansions, POSIX parameter expansion (`${#VAR}`, `${VAR%%/*}`), POSIX bracket negation `[!0-9a-f]`, `tr '[:upper:]' '[:lower:]'`; no bashisms found by reading. Token handling: the token is passed only to the build step and piped to `docker login --password-stdin`; it is not echoed.

## Notes

- The working tree has uncommitted mode changes (`100755 -> 100644`) on the three `scripts/ci/*.sh` files. They are outside the reviewed scope. The workflow invokes the scripts with `sh`, so the mode does not affect CI, but committing them would change the task diff after this review; decide deliberately whether to keep or discard them.

## Review conclusion

Material issues found; fix before completing the task. No P0/P1 defects in the committed code, but CR-1 (version tag rebuilt and overwritten, against "build once") and CR-2 (untested version logic) should be resolved or explicitly dispositioned, and acceptance criterion 4 (a green GitHub Actions run for a commit of this task) is not yet evidenced.
