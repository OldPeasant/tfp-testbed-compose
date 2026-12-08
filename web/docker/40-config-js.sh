#!/bin/sh
# Writes /config.js from the container's environment at start (run by the nginx image's entrypoint,
# which executes /docker-entrypoint.d/*.sh), so one image serves every environment.
# Usage outside the image: CONFIG_JS=/path/config.js API_BASE_URL=... sh 40-config-js.sh
set -eu

target="${CONFIG_JS:-/usr/share/nginx/html/config.js}"
value="${API_BASE_URL:-}"

if [ -z "$value" ]; then
  echo "40-config-js.sh: API_BASE_URL is not set; the frontend will show that it is not configured" >&2
fi

case "$value" in
  *"
"*)
    echo "40-config-js.sh: API_BASE_URL must be a single line" >&2
    exit 1
    ;;
esac

# Escape for a JavaScript string literal: backslash, double quote, and "<" (so "</script>" can't appear).
escaped=$(printf '%s' "$value" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/</\\u003c/g')

printf 'window.__APP_CONFIG__ = { API_BASE_URL: "%s" };\n' "$escaped" > "$target"
echo "40-config-js.sh: wrote $target (API_BASE_URL=$value)" >&2
