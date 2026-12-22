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

## 测试服站内信与飞书

GitHub 主干通过 Actions 独立发送。GitLab master 和测试服当前采用 Windows 登录用户计划任务 FTS-ReleaseWatch，每两分钟执行一次。只发对内群。任务运行目录在当前用户的 LocalAppData 下的 FTS-ReleaseWatch，包含独立复制的 watch_updates.py、feishu.py、启动脚本和 watch-state.json。密钥用当前用户的 Windows DPAPI 加密，禁止提交运行目录。升级脚本时同步更新运行副本。移动 Python 或 PowerShell 后需更新任务路径。

用 Get-ScheduledTaskInfo -TaskName FTS-ReleaseWatch 查看结果。返回 2 表示尚未完成本机密钥配置。用 watch-state.json 核对每个来源的 status 和 checked 时间。首次仅记录基线，GitLab 比较 master 提交号，测试服要求健康检查通过且连续两次观察到相同的新工作台 HTML。页面修改时间变化不会触发通知。外部发布工具如仅替换后端且未更新页面，轮询无法感知。使用仓库 Compose 构建时请为每次发布指定唯一 FTS_IMAGE_TAG，前端镜像将其写入页面注释。

电脑离线、退出登录或断开内网时暂停，恢复后仅比较最新状态。两次检查之间的中间版本可能跳过。发送失败会重试，网络超时或状态写入失败可能重复。不要同时启用同一来源的直发和轮询。

如后续改用直发，先停用对应轮询。GitLab 需有可用执行器和主干任务，测试服需使用包含站内信迁移的版本。在对应环境配置 FTS_NOTIFY_MODE=direct 和 FTS_FEISHU_APP_ID、FTS_FEISHU_APP_SECRET、FTS_FEISHU_INTERNAL_CHAT_NAME、FTS_FEISHU_INTERNAL_CHAT_ID。使用受保护变量，勿写入源码。应用需要查询群信息和发消息权限，群名不符时停止。

在已配置 81 端口的测试环境运行 python3 scripts/deploy_test.py --version 版本号 --notes 更新说明文件。脚本需要 Python 3.10+ 和支持 --wait 的 Docker Compose v2。串行发布，检查健康状态及镜像标签后发布全站站内信。直发模式只对内群发送，并记录成功时间，同版本再次执行只重试未确认的内部通知。
