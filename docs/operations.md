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

三个来源只通知内群。GitHub 默认分支的 push 由 Actions 处理。GitLab 受保护默认分支的 push 由 notify_internal 处理，分支流水线和标签不发送。任务使用 hk-docker 执行器和 fts-notifications-main 环境，action 为 access，不会部署业务。请查看该作业本身的结果，其他测试作业可能仍在排队。不要同时运行旧版 watch_updates.py 或 Windows 计划任务 FTS-ReleaseWatch。

GitLab 在通知环境设置两个受保护变量。FTS_FEISHU_TARGET 是包含 app_id、chat_id、name 的 JSON 对象，FTS_FEISHU_APP_SECRET 采用掩码和隐藏，关闭变量展开。不要将密钥写入仓库、构建参数或镜像。发信前机器人会核验群名。

### 飞书更新摘要

主干通知在标题和提交链接之间最多展示三条更新点，每条最多 80 字。合并时优先在提交消息中用单独一行写「更新说明：」加简短的中文说明，可写多行。例如「更新说明：费用率卡片增加了同比和环比，可直接查看百分点变化。」不要写凭据、财务数据或个人信息。GitHub 按推送的提交从新到旧取说明或标题。GitLab 优先取主干合并提交中标明的说明，缺少时读取推送范围内最近 20 个非合并提交，历史不可用时回退到当前提交。普通合并正文不会直接转发。

测试服更新点随实际构建包发布。每次发布前将面向用户的简短说明放在 frontend/public/fts-updates.json 数组开头，最新内容在前。该文件随网站公开提供，只能写可以公开的功能介绍，禁止包含内部运维信息和实际业务数据。通知服务读取运行中的 web 容器内文件并复核版本，跳过已记录的条目，切回已知版本时明确提示。没有新条目时保留版本号和入口并提示没有新的功能说明。应用不需要访问 Git 仓库。历史摘要保存在服务状态目录中的 highlights.json。

### 仅接收更新的附加内群

GitHub 使用仓库 Actions Secret，GitLab 使用受保护、仅通知环境可见的 CI 变量，测试机使用通知服务的 site 文件。三处可分别设置 FTS_FEISHU_UPDATES_TARGET，值为包含 chat_id 和 name 的 JSON 对象，沿用应用机器人。发送前会核对群名、内部属性和正常状态。移除此项即可停用附加群。

附加群只接收默认分支向前推送的应用变更。范围包括前端源码、入口、公开资源、后端 Java 代码和数据库迁移，排除测试文件。文档、配置、通知脚本、手动运行、空提交和无法核对的变更不会触发附加群。GitHub 只认首次运行。GitLab 限受保护主干推送，按提交缓存成功回执，作业启动距流水线创建满 45 分钟即跳过附加群，短时重试沿用同一消息 UUID。主干提交标题带 [skip notice] 时两个群都静默，正常验证任务仍会运行。

测试服独立服务按群记录回执。附加群只接收通过健康检查且未在本机版本历史中出现过的新版本，首次基线、同版本重启和切回历史版本均不发。原群仍接收回滚提醒。启用前先确认健康版本、last 和 highlights.json 一致，禁止用真实群调试。

### 现用测试服

现网测试项目 fts-test 使用独立的 fts-test-notice.service。它只订阅 Docker 中该项目的容器启动事件。web、api、worker 启动后，核对 fts-test-web 和 fts-test-backend 的三个运行标签一致、web 绑定指定 IP 的 81 端口且 /health 返回 UP。新版本才发内群。启动服务时补查一次，平时阻塞等待 Docker 事件。不要修改版本内容后复用旧标签。同版本重启不会提醒，切回上一个版本会提醒。分批更换时必须让三个服务使用相同的新标签。只替换静态文件不会触发通知。

管理员维护 /opt/fts-test-notice 中的 release_events.py 和 feishu.py，使用 deploy/fts-test-notice.service。/etc/fts-test-notice/site 定义 FTS_TEST_ADDRESS，LoadCredential 从同目录的 agent 读取仅管理员可读的 JSON，其中 target 是内群目标对象，secret 是应用密钥。不要上传该文件。初次安装前先带地址变量执行 python3 -I release_events.py --baseline，仅初始化 /var/lib/fts-test-notice/last。更新通知代码时只重启通知服务，勿重新初始化基线。

用 systemctl status fts-test-notice 和 journalctl -u fts-test-notice 排查。事件到达后有界重试，耗尽后检查服务和凭据再重启通知服务补发。飞书已接收但回执或状态写入失败可能重复。该监听器仅发送飞书消息，不负责数据库迁移或写入站内信。

### 仓库默认 Compose 发布脚本

另一种部署布局使用 fts-web 和 fts-backend 镜像，不能与上述独立栈混用。该布局可在已配置 81 端口的项目目录中执行 python3 scripts/deploy_test.py --version 唯一版本号 --notes 更新说明文件。需要 Python 3.10+、支持 --wait 的 Docker Compose v2、包含 V007 和 V008 的应用，以及在发布进程单独注入的飞书配置。健康检查和运行镜像标签校验通过后写入全站站内信，随后通知内群。无需 FTS_NOTIFY_MODE。不要在同一套环境同时启用两条发送路径。
