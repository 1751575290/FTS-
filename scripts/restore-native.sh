#!/usr/bin/env bash
# Restore only into a brand-new isolated database and storage directory.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
backup_dir="${1:?Usage: scripts/restore-native.sh BACKUP_DIR NEW_DATABASE NEW_STORAGE_DIR}"
restore_database="${2:?A new isolated database name is required}"
restore_storage="${3:?A new absolute storage directory is required}"
[[ "${restore_database}" =~ ^fts_restore_[a-z0-9_]+$ ]] || { echo 'Database name must start with fts_restore_ and use lowercase letters, numbers or underscores.' >&2; exit 2; }
[[ "${restore_storage}" = /* && ! -e "${restore_storage}" ]] || { echo 'Storage must be a new absolute directory.' >&2; exit 2; }
(cd "${backup_dir}" && shasum -a 256 -c SHA256SUMS)
connection=(-h "${FTS_PG_HOST:-127.0.0.1}" -p "${FTS_PG_PORT:-55432}" -U "${FTS_DB_USER}")
# CREATE DATABASE fails when a target already exists; never drop or clean it.
psql "${connection[@]}" -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"${restore_database}\""
mkdir -m 700 "${restore_storage}"
pg_restore "${connection[@]}" -d "${restore_database}" --exit-on-error --no-owner "${backup_dir}/database.dump"
tar -xzf "${backup_dir}/storage.tar.gz" -C "${restore_storage}"
echo "Restored isolated database: ${restore_database}"
echo "Restored storage: ${restore_storage}"
echo 'Start a separate loopback API with this database and storage to run the authenticated recovery checks.'
