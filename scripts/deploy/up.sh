#!/bin/sh
# Deploys one environment with the documented compose command (docs/testbed-environments.md
# section 5), for machines without TFP's harness. The harness (`testbed/deploy b <env> <version>`)
# runs the same command and also makes sure the images exist in the registry; this script expects
# localhost:5001/tfp-testbed-b/{api,web}:<version> to exist locally or in the registry.
#
# Usage: scripts/deploy/up.sh [-p <compose project>] <dev|qa|prod> <version> [FAULT_*=<value> ...]
#   -p         compose project (default tfp-testbed-b-<env>)
#   <version>  12 hex characters (the image tag and APP_VERSION)
#   FAULT_*    fault settings for this deploy only; they override deploy/<env>.env (section 6).
#              FAULT_* variables already in this script's environment are passed through as well.
# APP_COMMIT is taken from the environment, else from `git rev-parse <version>`, else "unknown".
# COMPOSE overrides the compose command (default "docker compose", e.g. "podman-compose").
set -eu
cd "$(dirname "$0")/../.."

usage() {
  echo "usage: scripts/deploy/up.sh [-p <compose project>] <dev|qa|prod> <version> [FAULT_*=<value> ...]" >&2
  exit 2
}

project=""
if [ "${1:-}" = "-p" ]; then
  [ $# -ge 2 ] || usage
  project="$2"
  shift 2
fi
[ $# -ge 2 ] || usage
env="$1"
version="$2"
shift 2

case "$env" in
  dev | qa | prod) ;;
  *) echo "up: unknown environment '$env' (dev, qa, prod)" >&2; usage ;;
esac
if ! printf '%s' "$version" | grep -Eq '^[0-9a-f]{12}$'; then
  echo "up: version must be 12 lowercase hex characters: '$version'" >&2
  exit 2
fi
for assignment in "$@"; do
  case "$assignment" in
    FAULT_[A-Z_]*=*) export "$assignment" ;;
    *) echo "up: only FAULT_*=<value> may follow the version: '$assignment'" >&2; usage ;;
  esac
done
project="${project:-tfp-testbed-b-$env}"

if [ -z "${APP_COMMIT:-}" ]; then
  APP_COMMIT=$(git rev-parse --verify --quiet "$version^{commit}" 2>/dev/null || echo unknown)
fi
APP_VERSION="$version"
export APP_VERSION APP_COMMIT

if ! docker network inspect tfp-testbed-obs >/dev/null 2>&1; then
  echo "up: the external network tfp-testbed-obs is missing; start the shared stack (tb-harness)" >&2
  echo "    or, without it: docker network create tfp-testbed-obs" >&2
  exit 1
fi

echo "up: $project <- $version ($env)"
# shellcheck disable=SC2086 # COMPOSE may be two words
${COMPOSE:-docker compose} -p "$project" -f deploy/compose.yaml --env-file "deploy/$env.env" \
  up -d --wait --wait-timeout 120
