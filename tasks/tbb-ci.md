---
title: GitHub Actions workflow (thin)
status: done
owner: dell26/agent-1
deps: [tbb-scaffold]
touches: [.github/workflows,scripts/ci]
prio: 2
lease_until: 
---
## Goal

Every push to main is tested, built once into images and scanned, with no logic in the workflow
(TFP 07: thin wrappers).

## Acceptance criteria
- [x] `.github/workflows/ci.yml` with jobs test, build, scan; each step calls one script in
      `scripts/ci/` (`test.sh` runs `scripts/check.sh`, `build.sh`, `scan.sh`), nothing else.
  - verified (2026-12-08 09:43+0100 by dell26/agent-1): .github/workflows/ci.yml jobs test/build/scan; only run steps are sh scripts/ci/{test,build,scan}.sh (test.sh execs scripts/check.sh), other steps are checkout/setup-node/upload-artifact wiring pinned by sha; enforced by api/test/ci-scripts.test.ts (52 passed); Actions run https://github.com/OldPeasant/tfp-testbed-compose/actions/runs/48021878996 shows exactly these steps -> success
- [x] `build.sh` builds the `api` and `web` images once and pushes them to GHCR, tagged with the
      version of environments.md section 3 (12-character commit sha).
  - verified (2026-12-08 09:43+0100 by dell26/agent-1): Actions run 48021878996 (commit b68e8dda263a) build job: sh scripts/ci/build.sh -> success; docker manifest inspect ghcr.io/oldpeasant/tfp-testbed-compose/api:b68e8dda263a and .../web:b68e8dda263a -> both exist (also :ac83781e2d3f from run 48021085196); tag = first 12 chars of sha, unit-tested in ci-scripts.test.ts
- [x] `scan.sh` runs a dependency scan with Trivy (TFP D26, D29) and uploads its JSON report as a
      workflow artifact (for TFP's `scan.py import` once `p1-dep-scan` lands).
  - verified (2026-12-08 09:44+0100 by dell26/agent-1): Actions run 48021878996 scan job: sh scripts/ci/scan.sh (Trivy 0.77.0 pinned by digest, fs --scanners vuln) -> success, artifact trivy-deps (4332 bytes) uploaded; locally the same trivy fs command on the repo -> JSON report, Target package-lock.json, 0 vulnerabilities
- [x] A workflow run on GitHub went green for a commit of this task (link in the evidence). If
      Actions or GHCR isn't available to the project, hold with that note.
  - verified (2026-12-08 09:44+0100 by dell26/agent-1): Green runs on wip/tbb-ci: https://github.com/OldPeasant/tfp-testbed-compose/actions/runs/48021878996 (b68e8dda263a, final scripts/workflow; test, build, scan all success) and https://github.com/OldPeasant/tfp-testbed-compose/actions/runs/48021085196 (ac83781e2d3f) -> success
- [x] Runtime versions in CI (Node, Postgres for tests) are the ones the check uses.
  - verified (2026-12-08 09:44+0100 by dell26/agent-1): CI test job: actions/setup-node node-version-file .nvmrc (24, same as .nvmrc/engines used locally) and runs scripts/check.sh unchanged, whose API tests start postgres:17-alpine (api/test/setup.ts) exactly as .taskcheck does; asserted in ci-scripts.test.ts; run 48021878996 test job -> success
- ASSUMPTION (2026-12-08 09:32+0100 by dell26/agent-1): CI also runs on push to wip/** (not only main), so a task's work is tested/built/scanned before done pushes it to main; build pushes ghcr.io/<owner>/<repo>/{api,web}:<12-char sha> for those commits too (immutable sha tags, harmless)
- ASSUMPTION (2026-12-08 09:32+0100 by dell26/agent-1): Workflow steps besides the scripts are only the unavoidable actions wiring (checkout, setup-node with .nvmrc, upload-artifact for the Trivy report); no inline logic
- ASSUMPTION (2026-12-08 09:33+0100 by dell26/agent-1): Trivy dependency scan is report-only (SCAN_EXIT_CODE=0 default): it never fails CI; gating on findings is left to TFP scan.py import / p1-dep-scan. Trivy runs as container aquasec/trivy:0.77.0 pinned by digest (no trivy-action, given the 2026 trivy-action tag compromise)
- ASSUMPTION (2026-12-08 09:33+0100 by dell26/agent-1): build job needs test (no images from a failing commit); scan runs in parallel on the lockfile, independent of the images
- done by dell26/agent-1: `sh scripts/check.sh` passed in 10s on a311f490e; criteria verified 5/5
