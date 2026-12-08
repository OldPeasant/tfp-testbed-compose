#!/bin/sh
# CI job "test": the same project check as .taskcheck (board, lint, typecheck, tests).
set -eu
exec sh "$(dirname "$0")/../check.sh"
