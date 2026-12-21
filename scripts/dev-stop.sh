#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
cd "${FTS_REPO_ROOT}"
for service in web api; do
  pidfile=".runtime/${service}.pid"
  if [[ -f "${pidfile}" ]]; then
    service_pid="$(cat "${pidfile}")"
    if [[ "${service_pid}" =~ ^[0-9]+$ ]] && kill -0 "${service_pid}" 2>/dev/null; then
      command_line="$(ps -p "${service_pid}" -o command=)"
      if [[ "${service}" == api && "${command_line}" == *fts-0.1.0-SNAPSHOT.jar* ]] || [[ "${service}" == web && "${command_line}" == *pnpm*frontend*dev* ]]; then
        kill "${service_pid}"
      else
        echo "Refused to stop reused or unrelated PID ${service_pid}." >&2; exit 1
      fi
    fi
    rm "${pidfile}"
  fi
done
echo 'FTS application processes stopped. Database remains available; use scripts/dev-db.sh stop to stop it.'
