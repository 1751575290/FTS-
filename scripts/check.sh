#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
"${FTS_REPO_ROOT}/scripts/mvn.sh" -B verify
"${FTS_PYTHON:-python3}" -m unittest discover -s "${FTS_REPO_ROOT}/scripts/tests" -v
cd "${FTS_REPO_ROOT}/frontend"
pnpm install --frozen-lockfile
pnpm test --run
pnpm typecheck
pnpm format:check
pnpm build
