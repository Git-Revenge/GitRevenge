#!/bin/sh
# Starts the development build: installs the frontend's packages when they're missing or older
# than the lock file, then runs scripts/dev.mjs (bindings, build, Vite, the app). Closing the
# window or Ctrl+C stops it all. Arguments and the environment pass through, for example
# GITREVENGE_DEV_PORT=5180 ./run-dev.sh
set -eu
cd "$(dirname "$0")"

if ! command -v wails3 >/dev/null 2>&1; then
  echo "wails3 isn't on the PATH. Install it with:" >&2
  echo "  go install github.com/wailsapp/wails/v3/cmd/wails3@$(go list -m -f '{{.Version}}' github.com/wailsapp/wails/v3)" >&2
  exit 1
fi

# npm writes node_modules/.package-lock.json on every install; a newer lock file means a pull
# changed the packages since.
installed=frontend/node_modules/.package-lock.json
if [ ! -f "$installed" ] || [ frontend/package-lock.json -nt "$installed" ]; then
  echo "[run-dev] installing the frontend's packages"
  (cd frontend && npm ci)
fi

exec node scripts/dev.mjs "$@"
