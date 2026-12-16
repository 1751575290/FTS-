#!/usr/bin/env bash
# Source from development scripts; no global shell configuration is changed.
set -euo pipefail
FTS_REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FTS_TOOLS_DIR="${FTS_TOOLS_DIR:-${HOME}/.cache/fts-tools}"
if [[ -z "${JAVA_HOME:-}" && -x "${FTS_TOOLS_DIR}/jdk/Contents/Home/bin/java" ]]; then
  export JAVA_HOME="${FTS_TOOLS_DIR}/jdk/Contents/Home"
fi
if [[ -n "${JAVA_HOME:-}" ]]; then export PATH="${JAVA_HOME}/bin:${PATH}"; fi
if [[ -x "${FTS_TOOLS_DIR}/maven/bin/mvn" ]]; then export PATH="${FTS_TOOLS_DIR}/maven/bin:${PATH}"; fi
if [[ -x "${FTS_TOOLS_DIR}/postgres/bin/pg_ctl" ]]; then export PATH="${FTS_TOOLS_DIR}/postgres/bin:${PATH}"; fi
if [[ -x "${FTS_TOOLS_DIR}/postgres-clients/bin/pg_dump" ]]; then export PATH="${FTS_TOOLS_DIR}/postgres-clients/bin:${PATH}"; fi
export FTS_DB_URL="${FTS_DB_URL:-jdbc:postgresql://127.0.0.1:55432/fts}"
export FTS_DB_USER="${FTS_DB_USER:-fts}"
export FTS_TEST_DB_URL="${FTS_TEST_DB_URL:-jdbc:postgresql://127.0.0.1:55432/fts_test}"
export FTS_TEST_DB_USER="${FTS_TEST_DB_USER:-fts}"
export FTS_TEST_DB_PASSWORD="${FTS_TEST_DB_PASSWORD:-}"
export FTS_STORAGE_ROOT="${FTS_STORAGE_ROOT:-${FTS_REPO_ROOT}/.runtime/storage}"
