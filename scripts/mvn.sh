#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
cd "${FTS_REPO_ROOT}/backend"
exec mvn "$@"
