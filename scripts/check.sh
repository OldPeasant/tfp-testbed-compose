#!/bin/sh
# Project check, run by .taskcheck (tasks.py done) and by CI: board, lint, typecheck and tests of
# both workspaces. The API tests start a disposable Postgres container (needs Docker). Keep < 2 min.
set -eu
cd "$(dirname "$0")/.."

python3 tasks.py check

# Clean clone (or a changed lockfile): install exactly what package-lock.json says.
if [ ! -f node_modules/.package-lock.json ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  echo "check: npm ci"
  npm ci --no-audit --no-fund
fi

echo "check: lint"
npx eslint .
echo "check: typecheck"
npm run --silent typecheck --workspaces
echo "check: tests"
npm run --silent test --workspaces
echo "check: ok"
