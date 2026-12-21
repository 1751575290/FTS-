# FTS · 财税数据工作台

面向财务核算和税务分析的数据平台。固定模板导入，规则校验，版本化保存，明细查询、看板与月度发布。

## 开发状态

已实现批准范围内的导入、明细、看板和月度发布闭环，并完成本地业务验收。真实资料仍有待确认口径，外部测试环境部署等待参数。详细结果和边界见验收记录。

## 文档

- [业务与验收规格](docs/specification.md)
- [接口与数据约定](docs/api-contract.md)
- [实施计划](docs/superpowers/plans/2026-12-15-fts-platform.md)
- [实施记录](docs/implementation-status.md)
- [验收结果与性能测量](docs/verification.md)
- [开发规则](AGENTS.md)
- [启动、部署与备份恢复](docs/operations.md)

## 本地启动

需要 Java 21、Maven 3.9、PostgreSQL 17、Node 24、pnpm 11.25 和 Python 3.12。开发脚本也能识别 `~/.cache/fts-tools` 内的隔离工具链。

```bash
./scripts/dev-start.sh
python3 -m pip install -r scripts/requirements.txt
python3 scripts/seed-demo.py
```

打开 `http://127.0.0.1:5186`，初次生成的开发账号见本机 `.runtime/demo-admin-secret.txt`。合成演示公司明确标为“非真实财务”。停止应用用 `./scripts/dev-stop.sh`；停止开发数据库用 `./scripts/dev-db.sh stop`。

当前可运行固定模板导入、逐行反馈、分区版本生效、明细查询、收入成本/费用/投资分析、个人视图、月度发布重开及异步导出。合并经营、主体经营、减值和税务模块按批准范围提供交互原型，待真实模板与口径确认后接入；AI 风险仅保留说明入口。

后端规则与权限测试使用真实 PostgreSQL，各测试类隔离 schema。运行 `./scripts/check.sh` 执行后端、模板迁移、前端行为、类型、格式和构建检查。

运行 `python3 scripts/smoke-workflow.py` 可通过真实本地 API 重复验收错误反馈、修正生效、筛选导出、月结锁定、重开及旧快照回放。每次使用新的合成公司。Python 单独安装时可用 `FTS_PYTHON=/path/to/venv/bin/python ./scripts/check.sh` 指定环境。

## 数据边界

仓库仅存代码、模板定义及合成测试样例。原始财务工作簿、运行数据、密码和部署凭据留在仓库之外。
