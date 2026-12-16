#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
cd "${FTS_REPO_ROOT}"
foreground=false
skip_build=false
for argument in "$@"; do
  case "${argument}" in
    --foreground) foreground=true ;;
    --skip-build) skip_build=true ;;
    *) echo 'Usage: scripts/dev-start.sh [--foreground] [--skip-build]' >&2; exit 2 ;;
  esac
done
mkdir -p .runtime
for service in api web; do
  if [[ -f ".runtime/${service}.pid" ]] && kill -0 "$(cat ".runtime/${service}.pid")" 2>/dev/null; then
    echo "${service} is already running; use scripts/dev-stop.sh before restarting." >&2
    exit 1
  fi
done
for port in 8080 5186; do
  if (echo > "/dev/tcp/127.0.0.1/${port}") >/dev/null 2>&1; then
    echo "Port ${port} is occupied; stop its owner before starting FTS." >&2
    exit 1
  fi
done
./scripts/dev-db.sh start
if [[ "${skip_build}" == false ]]; then
  ./scripts/mvn.sh -B -ntp -DskipTests package dependency:build-classpath -Dmdep.outputFile="${FTS_REPO_ROOT}/.runtime/backend-classpath.txt"
fi
[[ -f backend/target/fts-0.1.0-SNAPSHOT.jar && -f .runtime/backend-classpath.txt ]] || { echo 'Build artifacts are missing; omit --skip-build.' >&2; exit 1; }
java --class-path "$(cat .runtime/backend-classpath.txt)" scripts/DevDatabase.java
export FTS_COOKIE_SECURE=false
export FTS_BOOTSTRAP_SECRET_FILE="${FTS_REPO_ROOT}/.runtime/demo-admin-secret.txt"
export FTS_WORKER_ENABLED=true
started_api_pid=''
started_web_pid=''
cleanup_startup() {
  if [[ -n "${started_web_pid}" ]]; then kill "${started_web_pid}" 2>/dev/null || true; rm -f .runtime/web.pid; fi
  if [[ -n "${started_api_pid}" ]]; then kill "${started_api_pid}" 2>/dev/null || true; rm -f .runtime/api.pid; fi
}
trap cleanup_startup EXIT
mkdir -p .runtime/app
cp backend/target/fts-0.1.0-SNAPSHOT.jar .runtime/app/fts-0.1.0-SNAPSHOT.jar
nohup java -jar .runtime/app/fts-0.1.0-SNAPSHOT.jar --spring.profiles.active=demo --server.address=127.0.0.1 > .runtime/api.log 2>&1 &
echo "$!" > .runtime/api.pid
started_api_pid="$!"
for attempt in $(seq 1 60); do
  if ! kill -0 "${started_api_pid}" 2>/dev/null; then
    echo 'API exited; inspect .runtime/api.log.' >&2; exit 1
  fi
  if curl --max-time 2 -fsS http://127.0.0.1:8080/actuator/health/readiness >/dev/null 2>&1 && kill -0 "${started_api_pid}" 2>/dev/null; then break; fi
  if [[ "${attempt}" == 60 ]]; then echo 'API readiness timed out; inspect .runtime/api.log.' >&2; exit 1; fi
  sleep 1
done
pnpm --dir frontend install --frozen-lockfile
nohup pnpm --dir frontend dev --host 127.0.0.1 --port 5186 --strictPort > .runtime/web.log 2>&1 &
echo "$!" > .runtime/web.pid
started_web_pid="$!"
for attempt in $(seq 1 30); do
  if ! kill -0 "${started_web_pid}" 2>/dev/null; then
    echo 'Web process exited; inspect .runtime/web.log.' >&2; exit 1
  fi
  if curl --max-time 2 -fsS http://127.0.0.1:5186/ >/dev/null 2>&1 && kill -0 "${started_web_pid}" 2>/dev/null; then break; fi
  if [[ "${attempt}" == 30 ]]; then echo 'Web readiness timed out; inspect .runtime/web.log.' >&2; exit 1; fi
  sleep 1
done
trap - EXIT
echo 'FTS local workspace: http://127.0.0.1:5186'
echo 'Generated demo account credentials: .runtime/demo-admin-secret.txt (local private file)'
if [[ "${foreground}" == true ]]; then
  trap './scripts/dev-stop.sh' EXIT
  trap 'exit 0' INT TERM
  while kill -0 "$(cat .runtime/api.pid)" 2>/dev/null && kill -0 "$(cat .runtime/web.pid)" 2>/dev/null; do sleep 2; done
fi
