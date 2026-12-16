#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
cd "${FTS_REPO_ROOT}"
native=false
if [[ "${1:-}" == --native ]]; then native=true; shift; fi
backup_dir="${1:?Usage: scripts/backup.sh [--native] /absolute/private/new-backup-directory}"
[[ "${backup_dir}" = /* ]] || { echo 'Use an absolute directory outside the repository.' >&2; exit 2; }
backup_dir="$(cd "$(dirname "${backup_dir}")" && pwd -P)/$(basename "${backup_dir}")"
case "${backup_dir}/" in "$(pwd -P)/"*) echo 'Backups must remain outside the repository.' >&2; exit 2;; esac
mkdir -m 700 "${backup_dir}"
umask 077
# The database snapshot precedes the immutable-file copy so every referenced file is included.
if [[ "${native}" == true ]]; then
  pg_dump -h "${FTS_PG_HOST:-127.0.0.1}" -p "${FTS_PG_PORT:-55432}" -U "${FTS_DB_USER}" -d "${FTS_DB_NAME:-fts}" -Fc > "${backup_dir}/database.dump"
  tar -C "${FTS_STORAGE_ROOT}" -czf "${backup_dir}/storage.tar.gz" .
else
  docker compose exec -T db pg_dump -U fts -d fts -Fc > "${backup_dir}/database.dump"
  docker compose exec -T api tar -C /app/storage -czf - . > "${backup_dir}/storage.tar.gz"
fi
git rev-parse HEAD > "${backup_dir}/commit.txt"
git status --porcelain --untracked-files=no > "${backup_dir}/working-tree-status.txt"
if [[ "${native}" == true && -f .runtime/app/fts-0.1.0-SNAPSHOT.jar ]]; then
  cp .runtime/app/fts-0.1.0-SNAPSHOT.jar "${backup_dir}/application.jar"
fi
(cd "${backup_dir}" && shasum -a 256 database.dump storage.tar.gz commit.txt working-tree-status.txt > SHA256SUMS
 if [[ -f application.jar ]]; then shasum -a 256 application.jar >> SHA256SUMS; fi)
echo "Backup written: ${backup_dir}"
