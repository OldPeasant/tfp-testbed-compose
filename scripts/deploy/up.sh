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
#              Only FAULT_ERROR_RATE, FAULT_LATENCY_MS, FAULT_LATENCY_JITTER_MS,
#              FAULT_SLOW_QUERY_MS and FAULT_ROUTES are accepted.
#              FAULT_* variables already in this script's environment are passed through as well.
# APP_COMMIT is taken from the environment, else from `git rev-parse <version>`, else "unknown".
# Compose gives shell variables precedence over --env-file, so the per-environment settings
# (APP_ENV, BASE_URL, CORS_ORIGINS, LOG_LEVEL, API_PORT, WEB_PORT, DB_PORT, API_BASE_URL) are
# unset here: they always come from deploy/<env>.env. Deliberate overrides that are passed through
# from the environment: APP_VERSION/APP_COMMIT (set here), FAULT_*, IMAGE_REGISTRY (default
# localhost:5001) and OTEL_EXPORTER_OTLP_ENDPOINT (default http://otel-collector:4318).
# COMPOSE overrides the compose command (default "docker compose", e.g. "podman-compose").
# CONTAINER_CLI is the container CLI for the network check (default "docker", e.g. "podman").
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
  usage
fi
for assignment in "$@"; do
  case "$assignment" in
    FAULT_ERROR_RATE=* | FAULT_LATENCY_MS=* | FAULT_LATENCY_JITTER_MS=* | FAULT_SLOW_QUERY_MS=* | FAULT_ROUTES=*)
      export "$assignment" ;;
    *)
      echo "up: only FAULT_ERROR_RATE, FAULT_LATENCY_MS, FAULT_LATENCY_JITTER_MS, FAULT_SLOW_QUERY_MS or FAULT_ROUTES=<value> may follow the version: '$assignment'" >&2
      usage ;;
  esac
done
project="${project:-tfp-testbed-b-$env}"

if [ -z "${APP_COMMIT:-}" ]; then
  APP_COMMIT=$(git rev-parse --verify --quiet "$version^{commit}" 2>/dev/null || echo unknown)
fi
APP_VERSION="$version"
export APP_VERSION APP_COMMIT
# The environment's settings come from deploy/<env>.env only (see the header).
unset APP_ENV BASE_URL CORS_ORIGINS LOG_LEVEL API_PORT WEB_PORT DB_PORT API_BASE_URL

if ! "${CONTAINER_CLI:-docker}" network inspect tfp-testbed-obs >/dev/null 2>&1; then
  echo "up: the external network tfp-testbed-obs is missing; start the shared stack (tb-harness)" >&2
  echo "    or, without it: ${CONTAINER_CLI:-docker} network create tfp-testbed-obs" >&2
  exit 1
fi

echo "up: $project <- $version ($env)"
# shellcheck disable=SC2086 # COMPOSE may be two words
${COMPOSE:-docker compose} -p "$project" -f deploy/compose.yaml --env-file "deploy/$env.env" \
  up -d --wait --wait-timeout 120
