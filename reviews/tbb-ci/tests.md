# Test Report

Date: 2026-12-08

Task: tbb-ci - GitHub Actions workflow (thin)

Scope: final revision. Base (merge-base HEAD origin/main) 3ccbfdab22fb7a5c61bda50c1e59d4a8d3de58d0 ..
HEAD b68e8dda263a0b15ab14310bd68477a25866fa83, branch main. Task commits (`git log origin/main..HEAD`,
from the parent): 002257b (workflow and scripts/ci), 2ba3520 (tests and review reports), b68e8dd
(fixer: skip existing tags, pin actions by sha, dirty-tree guard, keep scan report on findings).
`git diff --stat 3ccbfda..HEAD` lists: `.github/workflows/ci.yml`, `.gitignore`,
`api/test/ci-scripts.test.ts`, `scripts/ci/build.sh`, `scripts/ci/scan.sh`, `scripts/ci/test.sh` and
`reviews/tbb-ci/*`. These match the task's `touches` (`.github/workflows`, `scripts/ci`) plus its test
and reports. Uncommitted input: this run's additions to `api/test/ci-scripts.test.ts` (the only
modified file, content only, no mode change). Script modes at HEAD are 100755 and were not changed.

Requirements:
- `tasks/tbb-ci.md` acceptance criteria and recorded assumptions (wip/** pushes, wiring-only steps,
  report-only Trivy pinned by digest, build needs test)
- `docs/testbed-environments.md` section 3, via the task (version = 12-character commit sha)
- `reviews/tbb-ci/fixes.md` (CR-1, CR-3, CR-4, TW-2, TW-3): the fixed behavior to cover
- `AGENTS.md` / `docs/ARCHITECTURE.md` conventions (Vitest, tests run by `scripts/check.sh`)
- parent instructions (fake `docker` on PATH, no network, no real image builds)

## Test files changed

- `api/test/ci-scripts.test.ts`

The fixer's tests for the new behavior were reviewed and kept as they are. This run added 6 cases for
fixed behavior that was not yet tested, and extended the fake `docker` so `run` can print nothing
(`FAKE_DOCKER_RUN_EMPTY=1`). No existing assertion was weakened, removed or skipped. No production code,
configuration or file mode was changed.

## Tests added or updated

Count: 6 new in this run (`it` cases). The file now has 52 cases with `it.each` expanded: 32 from the
first test-writer run, 14 from the fixer and 6 from this run.

Added in this run:
- `build.sh > PUSH=0 with the sha from git rev-parse HEAD builds a dirty working tree (nothing is published)` (CR-4: the guard only applies to PUSH=1)
- `build.sh > an empty PUSH means the default (1): it pushes` (TW-3: the empty value keeps the default)
- `build.sh > fails without COMMIT/GITHUB_SHA outside a git repository (nothing built)`
- `scan.sh > fails (status 1) when Trivy exits 0 but writes no report, and leaves no file behind` (TW-2 fix: the empty-output branch)
- `scan.sh > keeps Trivy's non-zero status when it exits without writing a report` (TW-2 fix: status propagation)
- `ci.yml > build needs test, and only the build job may write packages` (task assumption and least privilege)

## Requirement coverage

Command for every row marked Pass:
`npx --prefix api vitest run --root api test/ci-scripts.test.ts` -> 52 passed. The same tests also ran
in `npm test --workspaces`.

| Requirement | Tests | Command | Result |
|---|---|---|---|
| AC1: ci.yml has jobs test, build, scan | `has the jobs test, build and scan` | see above | Pass |
| AC1: each step calls one script in `scripts/ci/`, nothing else | `every run step calls exactly one script in scripts/ci/ and nothing else` | see above | Pass |
| AC1: `test.sh` runs `scripts/check.sh` | `test.sh runs scripts/check.sh (the same check as .taskcheck)` | see above | Pass |
| AC1: scripts are valid sh | `%s is valid sh` x3 | see above | Pass |
| AC1 / CR-3: actions pinned by full commit sha | `pins every action by full commit sha` (5 `uses:`, each `owner/repo@` plus 40 hex characters) | see above | Pass |
| Assumption: build needs test; least privilege | `build needs test, and only the build job may write packages` | see above | Pass |
| AC2: builds `api` and `web`, tag = first 12 chars of the sha | `builds api and web once, tagged with ...`, `COMMIT wins over GITHUB_SHA`, `accepts a sha of exactly 12 characters`, `falls back to git rev-parse HEAD without COMMIT/GITHUB_SHA` | see above | Pass |
| AC2: GHCR prefix from GITHUB_REPOSITORY, lower-cased | `builds api and web once ...` | see above | Pass |
| AC2: push to the registry, token only on stdin | `pushes both images by default after logging in ...`, `REGISTRY_TOKEN/REGISTRY_USER win ...`, `without a token it does not log in (but still pushes)` | see above | Pass |
| AC2 / CR-1: build once, existing tags are not rebuilt or overwritten | `build once: a version tag that already exists ...`, `build once: nothing is built or pushed when both tags exist`, `pushes both images by default ...` (call order login, manifest, build, push per image), `PUSH=0 does not query the registry: it always builds` | see above | Pass |
| CR-1: build job serialized per sha | `serialises the build job per commit sha ...` | see above | Pass |
| CR-4: dirty working tree guard | `PUSH=1 with the sha from git rev-parse HEAD refuses a dirty working tree (exit 2)`, `... builds and pushes a clean working tree`, `does not check the working tree when %s is set` x2, `PUSH=0 with the sha from git rev-parse HEAD builds a dirty working tree` | see above | Pass |
| TW-3: PUSH must be 0/1 | `refuses PUSH=%s (exit 2, nothing run)` x4 (`true`, `yes`, `2`, `01`), `an empty PUSH means the default (1): it pushes`, `PUSH=0 only builds ...` | see above | Pass |
| AC2: invalid input refused before anything runs | `refuses a COMMIT with %s` x6, `refuses to run without IMAGE_PREFIX or GITHUB_REPOSITORY`, `fails without COMMIT/GITHUB_SHA outside a git repository` | see above | Pass |
| AC2: failures stop the job | `stops at the first failed build: nothing is pushed`, `fails when the push fails`, `fails before building when the registry login fails` | see above | Pass |
| AC3: pinned Trivy, JSON report at the path the workflow uploads | `runs pinned Trivy on the read-only repo ...`, `uploads the scan report that scan.sh writes by default` | see above | Pass |
| AC3: settings | `honours SCAN_REPORT, SCAN_SEVERITY, SCAN_EXIT_CODE, TRIVY_IMAGE and CONTAINER_CLI` | see above | Pass |
| AC3: SCAN_REPORT stays inside the repo | `refuses SCAN_REPORT=%s outside the repo` x3 | see above | Pass |
| TW-2: report kept on findings with SCAN_EXIT_CODE != 0 | `SCAN_EXIT_CODE!=0 with findings: keeps the report and exits with Trivy's status` | see above | Pass |
| TW-2 fix: no output means failure, no partial file | `fails (status 1) when Trivy exits 0 but writes no report ...`, `keeps Trivy's non-zero status when it exits without writing a report`, `fails when Trivy fails and does not leave a report behind` | see above | Pass |
| AC3: report uploaded as a workflow artifact (real upload) | - | - | Not run: needs a GitHub Actions run (parent's AC4 evidence) |
| AC4: a workflow run on GitHub went green | - | - | Not testable here: needs GitHub Actions; the parent records the run link. That run also shows whether the pinned action SHAs resolve (fixes.md: not checked against GitHub) |
| AC5: Node in CI = the check's Node | `uses Node from .nvmrc, the same as the check` | see above | Pass |
| AC5: Postgres for tests in CI = the check's | - (CI runs the same `scripts/check.sh`, which starts the test Postgres itself) | - | Not testable separately: holds by construction |
| Real Trivy, real `docker build`/`manifest inspect`/`push` to GHCR | - | - | Not run: needs network and real images, which the parent's instructions exclude. The GitHub run covers them |

## Focused test execution

Command:

`npx --prefix /home/eric/work/tfp-testbed-compose-agents/agent-1/api vitest run --root /home/eric/work/tfp-testbed-compose-agents/agent-1/api test/ci-scripts.test.ts`

Result:

Pass: 1 file, 52 tests, started 09:39:48, 1.51 s. The new tests passed on the first run.

## Full test execution

Command:

Each run from the repo root (`/home/eric/work/tfp-testbed-compose-agents/agent-1`, passed via `--prefix`):
`npm test --workspaces`; `npx eslint .`; `npm run --silent typecheck --workspaces`

Result:

Pass. api: 8 files, 343 tests (started 09:39:51). web: 5 files, 80 tests (started 09:39:54). ESLint
and typecheck printed nothing (clean).

## .taskcheck

Result:

Not run: the sandbox's permission settings denied running `sh .taskcheck`. Its lint, typecheck and
test steps were run one by one above and passed. The parent must run `.taskcheck`.

## Bugs found

None. No test showed behavior that contradicts the acceptance criteria or the fixes in `fixes.md`.

## Observations (low, not defects for this task's acceptance criteria)

- `build.sh` treats any failure of `docker manifest inspect` as "tag absent", including auth or network
  errors. A transient registry error can therefore lead to a rebuild and a push that overwrites an
  existing tag. A real outage would usually make the push fail too. Not tested because no requirement
  defines the behavior. The parent can decide whether to track it.
- `scan.sh`: if Trivy writes nothing, a report left at `SCAN_REPORT` by an earlier local run stays
  where it is. The script still exits non-zero. In CI the checkout is fresh and the upload step does
  not run after a failed step, so this only matters locally.

## Coverage

Status: unavailable. The task's executable code is POSIX shell (`scripts/ci/build.sh`, `scan.sh`,
`test.sh`). The project's only coverage tooling is `@vitest/coverage-v8`, configured for
`api/src/**` and `web/src/**` TypeScript, and V8 cannot instrument `sh` scripts run as child
processes. No shell coverage tool (kcov, bashcov) is configured, and adding one is outside the
test-writer's authority. `.github/workflows/ci.yml` and `.gitignore` are configuration with no
executable lines.

Metric: whole-file coverage of task-changed production files: not measured (reason above).
Changed-line coverage: not measured (same reason).

Evidence:
- Task id, immutable base, measured HEAD, and task-owned commits/file-scope source: `tbb-ci`, base
  3ccbfdab22fb7a5c61bda50c1e59d4a8d3de58d0 (`git merge-base HEAD origin/main`), HEAD
  b68e8dda263a0b15ab14310bd68477a25866fa83, task commits 002257b, 2ba3520, b68e8dd
  (`git log origin/main..HEAD`, given by the parent).
- Source/test snapshot identifier (including uncommitted inputs): sha256 of
  `api/test/ci-scripts.test.ts` (uncommitted, with this run's additions)
  cb2d712a649c6ee1d97017856b28f8d50948a3ffe05c95ae03dc04312c7e53e3; `scripts/ci/build.sh`
  7ceb2859b019187d85ad29d58e812d8839816344b06a3b4709153aa39f779ba1; `scripts/ci/scan.sh`
  f7658d8bf1dbc8eaf04fa459496d5e8b8e180713af25a8546ac16c7f701c9f25; `scripts/ci/test.sh`
  dfdb19b298f89ab29ac8324f83d755bdfb28471752a75b1907e4a88342a4c113; `.github/workflows/ci.yml`
  01df78dc9fd1d3f2a334dff95d09c103679d48542ad5fac2633e28906977f8a7. The scripts and workflow match
  HEAD (`git status` lists only the test file).
- Exact included files; renamed/deleted/excluded files and reasons: in scope `scripts/ci/build.sh`,
  `scripts/ci/scan.sh` and `scripts/ci/test.sh`, none of which can be measured because they are
  shell. Excluded: `.github/workflows/ci.yml` and `.gitignore` (configuration, no executable lines)
  and `reviews/tbb-ci/*` (documentation). No renames or deletions.
- Provider/version, command, working directory, and test selection: no coverage run. `npm run
  coverage` reports only TypeScript under `src/**`, and the task changed none of it.
- Run start/completion time and exit status: N/A (no coverage run).
- Generated report paths and report hashes/run identifier: N/A.
- Evidence outputs are fresh and inputs stayed unchanged: N/A for coverage. The test runs above used
  the snapshot listed, and the files were not edited after the runs.
- Final run after latest test additions and production fixes: yes for tests (run on b68e8dd, after the
  fixer's changes, with this run's additions). No coverage run, because coverage is unavailable.

| Changed file | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| `scripts/ci/build.sh` | N/A | N/A | N/A | N/A |
| `scripts/ci/scan.sh` | N/A | N/A | N/A | N/A |
| `scripts/ci/test.sh` | N/A | N/A | N/A | N/A |

No aggregate, because no file in scope can be measured.

Behavioral coverage instead (checked by reading the tests against the scripts):

`build.sh`: every branch is exercised by at least one test:
- PUSH valid, invalid and empty
- COMMIT taken from COMMIT, from GITHUB_SHA or from git, including git failing outside a repo
- hex check and length check
- IMAGE_PREFIX given, derived or missing
- dirty-tree guard: PUSH=1 with a dirty or clean tree, PUSH=0 with a dirty tree, sha set explicitly
- login with and without a token
- `manifest inspect` finding a tag or not, and not being called with PUSH=0
- build, push, and failures of login, build and push

`scan.sh`: every branch is exercised:
- default and overridden settings
- both SCAN_REPORT rejection patterns
- report written with status 0
- report written with a non-zero status (kept, status propagated)
- no output with status 0 (fails with 1)
- no output with a non-zero status (status propagated)
- Trivy failure

`test.sh`: one line, exercised.

| File and uncovered lines/branch locations | Required behavior or risk | Action/test added or reason left uncovered |
|---|---|---|
| `scripts/ci/scan.sh` (real Trivy invocation and report content) | AC3 real scan | Not run locally (network, real image). The GitHub Actions run the parent records for AC4 covers it |
| `scripts/ci/build.sh` (real `docker build` / `manifest inspect` / `push` to GHCR) | AC2 real images in GHCR, CR-1 against a real registry | Not run locally (no real builds or pushes allowed). The GitHub Actions run covers it |

## Unable to test

- AC4 (green GitHub Actions run), the real artifact upload, the GHCR push and whether the pinned
  action SHAs resolve: these need GitHub. The parent handles and records them.
- Real Trivy and real image builds: excluded by instruction (network, image builds). The GitHub run
  exercises them.
- `.taskcheck` end to end: the sandbox denied running it. Its components passed when run one by one.
  The parent must run it.

## Summary

Tests added and all validation passed: 6 new tests for the fixed behavior, 52 in the file; `npm test`
(api 343, web 80), ESLint and typecheck all pass. The parent must still run `.taskcheck` itself. No
production defects were found. Task-scoped coverage is unavailable for shell scripts (reason above).
