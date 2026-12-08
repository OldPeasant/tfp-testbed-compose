#!/bin/sh
# CI job "build": build the api and web images once and push them, tagged with the version
# (docs/testbed-environments.md section 3: the first 12 hex characters of the commit sha).
#
# Settings (all optional; the GitHub Actions defaults are used when set):
#   COMMIT          full commit sha to tag (default: $GITHUB_SHA, else git rev-parse HEAD)
#   IMAGE_PREFIX    image name prefix (default: ghcr.io/<owner>/<repo> from $GITHUB_REPOSITORY)
#   REGISTRY_USER   registry login user (default: $GITHUB_ACTOR)
#   REGISTRY_TOKEN  registry login token (default: $GITHUB_TOKEN); no token = no login
#   PUSH            1 (default) pushes the images, 0 only builds them
set -eu
cd "$(dirname "$0")/../.."

COMMIT="${COMMIT:-${GITHUB_SHA:-$(git rev-parse HEAD)}}"
case "$COMMIT" in
  *[!0-9a-f]* | "") echo "build: COMMIT is not a hex sha: '$COMMIT'" >&2; exit 2 ;;
esac
if [ "${#COMMIT}" -lt 12 ]; then
  echo "build: COMMIT is shorter than 12 characters: '$COMMIT'" >&2; exit 2
fi
VERSION=$(printf '%s' "$COMMIT" | cut -c1-12)

if [ -z "${IMAGE_PREFIX:-}" ]; then
  if [ -z "${GITHUB_REPOSITORY:-}" ]; then
    echo "build: set IMAGE_PREFIX (or GITHUB_REPOSITORY)" >&2; exit 2
  fi
  # Registry paths must be lower case; GitHub owners may not be.
  IMAGE_PREFIX="ghcr.io/$(printf '%s' "$GITHUB_REPOSITORY" | tr '[:upper:]' '[:lower:]')"
fi
REGISTRY="${IMAGE_PREFIX%%/*}"
PUSH="${PUSH:-1}"
TOKEN="${REGISTRY_TOKEN:-${GITHUB_TOKEN:-}}"
USER_NAME="${REGISTRY_USER:-${GITHUB_ACTOR:-}}"

if [ "$PUSH" = 1 ] && [ -n "$TOKEN" ]; then
  printf '%s' "$TOKEN" | docker login "$REGISTRY" -u "$USER_NAME" --password-stdin
fi

for image in api web; do
  ref="$IMAGE_PREFIX/$image:$VERSION"
  echo "build: $ref"
  docker build -f "$image/Dockerfile" -t "$ref" \
    --label "org.opencontainers.image.revision=$COMMIT" \
    --label "org.opencontainers.image.version=$VERSION" \
    .
  if [ "$PUSH" = 1 ]; then
    docker push "$ref"
  fi
done
echo "build: ok ($VERSION)"
