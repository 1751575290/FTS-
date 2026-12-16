#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
FTS_PG_DATA="${FTS_PG_DATA:-${FTS_REPO_ROOT}/.runtime/postgres}"
FTS_PG_PORT="${FTS_PG_PORT:-55432}"
case "${1:-start}" in
  start)
    command -v pg_ctl >/dev/null || { echo 'PostgreSQL binaries missing. See docs/operations.md.' >&2; exit 1; }
    mkdir -p "${FTS_REPO_ROOT}/.runtime"
    if [[ ! -f "${FTS_PG_DATA}/PG_VERSION" ]]; then
      initdb -D "${FTS_PG_DATA}" -U fts --encoding=UTF8 --locale=C --auth-local=trust --auth-host=trust >/dev/null
      cat >> "${FTS_PG_DATA}/postgresql.conf" <<EOF
listen_addresses = '127.0.0.1'
port = ${FTS_PG_PORT}
unix_socket_directories = '${FTS_REPO_ROOT}/.runtime'
max_connections = 100
shared_buffers = '128MB'
EOF
    fi
    if ! pg_ctl -D "${FTS_PG_DATA}" status >/dev/null 2>&1; then
      pg_ctl -D "${FTS_PG_DATA}" -l "${FTS_REPO_ROOT}/.runtime/postgres.log" -w start
    fi
    echo "Local PostgreSQL ready on 127.0.0.1:${FTS_PG_PORT}. Development trust authentication is loopback-only."
    ;;
  stop) pg_ctl -D "${FTS_PG_DATA}" -w -m fast stop ;;
  status) pg_ctl -D "${FTS_PG_DATA}" status ;;
  *) echo 'Usage: scripts/dev-db.sh start|stop|status' >&2; exit 2 ;;
esac
