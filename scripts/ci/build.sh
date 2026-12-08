#!/bin/sh
# CI job "build": build the api and web images once and push them, tagged with the version
# (docs/testbed-environments.md section 3: the first 12 hex characters of the commit sha).
#
# Settings (all optional; the GitHub Actions defaults are used when set):
#   COMMIT          full commit sha to tag (default: $GITHUB_SHA, else git rev-parse HEAD)
#   IMAGE_PREFIX    image name prefix (default: ghcr.io/<owner>/<repo> from $GITHUB_REPOSITORY)
#   REGISTRY_USER   registry login user (default: $GITHUB_ACTOR)
#   REGISTRY_TOKEN  registry login token (default: $GITHUB_TOKEN); no token = no login
#   PUSH            1 (default) pushes the images, 0 only builds them. With 1, a tag that already
#                   exists in the registry is not rebuilt (build once), and a sha taken from
#                   git rev-parse HEAD is refused when the working tree is dirty
set -eu
cd "$(dirname "$0")/../.."

PUSH="${PUSH:-1}"
case "$PUSH" in
  0 | 1) ;;
  *) echo "build: PUSH must be 0 or 1: '$PUSH'" >&2; exit 2 ;;
esac

COMMIT_FROM_HEAD=0
if [ -z "${COMMIT:-}" ] && [ -z "${GITHUB_SHA:-}" ]; then
  COMMIT_FROM_HEAD=1
fi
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
TOKEN="${REGISTRY_TOKEN:-${GITHUB_TOKEN:-}}"
USER_NAME="${REGISTRY_USER:-${GITHUB_ACTOR:-}}"

# Images must come from a clean checkout of the commit they are tagged with.
if [ "$PUSH" = 1 ] && [ "$COMMIT_FROM_HEAD" = 1 ] && [ -n "$(git status --porcelain)" ]; then
  echo "build: working tree is dirty; commit first, or set COMMIT explicitly, or use PUSH=0" >&2; exit 2
fi

if [ "$PUSH" = 1 ] && [ -n "$TOKEN" ]; then
  printf '%s' "$TOKEN" | docker login "$REGISTRY" -u "$USER_NAME" --password-stdin
fi

for image in api web; do
  ref="$IMAGE_PREFIX/$image:$VERSION"
  # Build once: a version tag that is already in the registry is never rebuilt or overwritten.
  if [ "$PUSH" = 1 ] && docker manifest inspect "$ref" >/dev/null 2>&1; then
    echo "build: $ref exists, skipped"
    continue
  fi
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
