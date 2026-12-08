#!/bin/sh
# CI job "scan": dependency scan of the repo (package-lock.json of both workspaces) with Trivy.
# Writes the JSON report to $SCAN_REPORT (default reports/trivy-deps.json); the workflow uploads it
# as an artifact for TFP's `scan.py import`. Trivy runs from its container image, pinned by digest.
#
# Settings (optional):
#   SCAN_REPORT      report path, relative to the repo root (default reports/trivy-deps.json)
#   SCAN_SEVERITY    severities to report (default UNKNOWN,LOW,MEDIUM,HIGH,CRITICAL)
#   SCAN_EXIT_CODE   exit code when vulnerabilities are found (default 0: report only)
#   TRIVY_IMAGE      Trivy image (default: 0.77.0, pinned by digest)
#   CONTAINER_CLI    docker (default) or podman
set -eu
cd "$(dirname "$0")/../.."

TRIVY_IMAGE="${TRIVY_IMAGE:-aquasec/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36}"
SCAN_REPORT="${SCAN_REPORT:-reports/trivy-deps.json}"
SCAN_SEVERITY="${SCAN_SEVERITY:-UNKNOWN,LOW,MEDIUM,HIGH,CRITICAL}"
SCAN_EXIT_CODE="${SCAN_EXIT_CODE:-0}"
CLI="${CONTAINER_CLI:-docker}"

case "$SCAN_REPORT" in
  /* | *..*) echo "scan: SCAN_REPORT must be a path inside the repo: '$SCAN_REPORT'" >&2; exit 2 ;;
esac
mkdir -p "$(dirname "$SCAN_REPORT")"

echo "scan: trivy fs (dependencies) -> $SCAN_REPORT"
# The repo is mounted read-only (SELinux labels left alone); the report goes to stdout, so it is
# owned by the caller, logs go to stderr. node_modules is skipped: the lockfile is the source of
# truth (and CI does not install for this job).
# With SCAN_EXIT_CODE != 0, Trivy exits non-zero on findings but still writes the report: keep it
# and propagate the status. A failure without output leaves no report.
tmp="$SCAN_REPORT.tmp"
status=0
"$CLI" run --rm --security-opt label=disable \
  -v "$PWD:/src:ro" \
  -v trivy-cache:/root/.cache/trivy \
  "$TRIVY_IMAGE" fs \
  --quiet \
  --scanners vuln \
  --skip-dirs '**/node_modules' \
  --severity "$SCAN_SEVERITY" \
  --exit-code "$SCAN_EXIT_CODE" \
  --format json \
  /src > "$tmp" || status=$?
if [ -s "$tmp" ]; then
  mv "$tmp" "$SCAN_REPORT"
else
  rm -f "$tmp"
  [ "$status" -ne 0 ] || status=1
  echo "scan: Trivy wrote no report" >&2
fi
if [ "$status" -ne 0 ]; then
  echo "scan: Trivy exited with status $status" >&2
  exit "$status"
fi

echo "scan: ok ($SCAN_REPORT)"
