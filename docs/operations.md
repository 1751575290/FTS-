# FTS operations

## Runtime

Java 21, PostgreSQL 17, Node 24 and pnpm 11.25.0. Development uses a real native PostgreSQL instance bound to 127.0.0.1:55432. The coordinator's isolated tools are under `~/.cache/fts-tools`; `scripts/env.sh` detects them without changing global settings. System-installed Java/Maven/PostgreSQL can also be used. Use distinct databases `fts` and `fts_test`; integration suites use separate schemas. Never point tests at production.

Local development (use a Python virtual environment for workbook dependencies):

```bash
./scripts/dev-db.sh start
./scripts/dev-start.sh
python3 -m venv .runtime/python
.runtime/python/bin/python -m pip install -r scripts/requirements.txt
FTS_PYTHON=.runtime/python/bin/python ./scripts/check.sh
./scripts/dev-stop.sh
./scripts/dev-db.sh stop
```

For supervised tool sessions that terminate detached child processes, use `./scripts/dev-start.sh --foreground`. `--skip-build` reuses already-built artifacts for a restart. Initial startup creates both dedicated databases through JDBC.

The workspace is served at http://127.0.0.1:5186 with same-origin API proxying. The API listens on port 8080. The `demo` profile generates a random local admin password in `.runtime/demo-admin-secret.txt` on the first empty-database startup. This file, database, source files and logs are Git-ignored. The native database uses trust authentication only on the local loopback interface; it is a development runtime. Application accounts and company/module permissions remain enforced.

For a clearly labeled synthetic demonstration, run `python3 scripts/seed-demo.py` after startup. It uses normal template, upload, worker and apply APIs to create company `FTS_DEMO`; it does not load any private source workbook. Do not point this development seeder at a shared or production service.

## Compose deployment

Copy `.env.example` to `.env`, set separate long random database/bootstrap passwords, then build and start:

```bash
docker compose build
docker compose up -d
curl --fail http://127.0.0.1:8086/health
docker compose logs --tail=100 api worker
```

The database and file volumes persist across container recreation. The API and worker use the same application artifact and storage. The worker is a separate non-web process; API processes do not run jobs in this configuration. Keep the database unexposed. Configure an HTTPS reverse proxy for shared access and set `FTS_COOKIE_SECURE=true`; the example's false value is for local HTTP only. `FTS_BIND_HOST` defaults to loopback. Recreate the API/worker after changing configuration.

Stop with `docker compose stop`; resume with `docker compose up -d`. Do not use `down -v` on a live environment. Readiness `/health` includes database connectivity. A successful health response alone does not verify permissions, imports or financial calculations; use the authenticated smoke workflow in `docs/verification.md`.

## First use and financial configuration

Sign in with the locally generated or privately configured bootstrap account. Create companies, role grants and required master records. Configure ledger base currencies, units, metric classification and publication requirements with a change reason. Download each fixed template from the import center. Uploading validates/stages data; apply only after checking the partition preview. A blocking error prevents the entire batch from becoming active. Source data is changed through revised imports rather than inline edits. Publish only after the checklist is complete; reopening a month needs a reason.

## Backups and recovery

Run `scripts/backup.sh /absolute/private/new-backup-directory` from the repository. It writes a consistent database dump followed by immutable source/report files, the Git commit and SHA-256 checksums. Keep encrypted copies off the application host and limit access to financial administrators. The target directory must not already exist and must be outside Git.

Restore into a fresh, isolated Compose project, verify checksums, load the database dump with `pg_restore`, and restore the file archive into the matching source volume before starting the API or worker. Use the recorded commit/image version first; run an authenticated import/query/history check before changing traffic. Never restore over a live populated database. The native recovery commands below have been exercised; container recovery still requires verification on a Docker-capable target.

Native development backup and isolated recovery are also supported:

```bash
mkdir -p ~/.cache/fts-backups
./scripts/backup.sh --native ~/.cache/fts-backups/fts-YYYYMMDD
./scripts/restore-native.sh ~/.cache/fts-backups/fts-YYYYMMDD fts_restore_YYYYMMDD ~/.cache/fts-backups/restored-storage-YYYYMMDD
```

These commands require matching PostgreSQL `pg_dump`, `pg_restore` and `psql` clients. `scripts/env.sh` detects an isolated client installation at `~/.cache/fts-tools/postgres-clients/bin`. The restore script only creates a new `fts_restore_*` database and a new storage directory; it never drops a database. Native backups include the running application jar when available, Git revision, dirty-tree status and checksums. Start a separate API with `--spring.datasource.url=jdbc:postgresql://127.0.0.1:55432/fts_restore_YYYYMMDD`, the restored `--fts.storage-root`, `--server.port=8082`, `--server.address=127.0.0.1`, `--fts.worker.enabled=false` and `--fts.bootstrap.enabled=false`. Verify login, exact draft totals and historical release queries before considering recovery usable.

On 2026-12-16 the native recovery rehearsal verified database/release/version counts, all 26 stored file hashes, authenticated draft queries and replay of an earlier release. This verifies native recovery; it does not claim Docker execution.

## Release and rollback

Record the deployed Git SHA and immutable image tags/digests. Take a backup before migrations. Deploy the same tested commit to GitHub, GitLab and the test server when target details are supplied. Roll back application images only when the schema remains compatible; otherwise restore the verified snapshot into a separate project and switch traffic after smoke checks. Old financial releases are immutable database manifests and remain queryable after reopening a month.

## Verification status

Infrastructure files passed independent review, including startup failure probes and Nginx header inheritance checks. Docker is absent from the current development machine, so container build/start claims require later execution on a Docker-capable target. Native Java/PostgreSQL tests provide application evidence separately in `docs/verification.md`. GitLab and SSH destination details have not yet been supplied.
