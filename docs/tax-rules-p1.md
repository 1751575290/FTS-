# 税务核对与规则启用

## 规则管理

对 `POST /master/rules` 和 `PUT /master/rules/{id}`，当 `data.status` 为 `ACTIVE` 时，在写入主数据和规则版本前复用分析与月结的语义校验。适用于 `revenue-classification`、`cost-source`、`investment-pnl`。配置不合格时返回 HTTP 422 和错误码 `INVALID_RULE_CONFIGURATION`，列出冲突分类或具体原因。请求失败不会写入新版本，已有版本继续有效。待确认和停用仍按原规则版本语义处理，最新的待确认版本会使依赖它的指标待确认。

## 月结范围

税务事项及指标按已有授权、有效分区和月结必需数据集清单核对。已导入的可选分区也要校验并固化。事项使用模板必填字段，无金额、币种要求。指标核对 `value` 和 `unit`，零是有效源值。月结只固化已导入的源值，正式税务计算口径仍待确认。

导入和月结共用 `TaxMetrics` 专题与指标字典。金额须使用元、万元或百万元并注明原表币种，百分比须使用 %，事项数量须使用项。比例和事项数量无需币种。模板中可选的「人」未用于当前已确认的指标。未知或不配对的专题、指标延续原有导入阻断规则，月结也会复核。空值、未确认单位或与指标不匹配的模板允许单位仍可按原流程导入并查阅明细，暂不绘图，补齐后方可发布。

## 核对链接

税务月结链接使用 `/tax?tab=data&dataMode=actual&dataset=…&query=…`，兼容旧链接省略 `dataMode`。核对单一公司、月份和数据集时，`POST /tax/{dataset}/query` 固定传入 `releaseId` 或 `versionIds`。无记录或请求失败仍保留已导入模式，损坏的快照链接不回退到活动版本。普通页面首次切换至已导入模式默认查询全部期间，演示数据和已导入数据各自保留公司与期间。

## 分组验证记录

2026-12-21 在独立测试副本完成以下验证。仅使用合成数据，未改动预览库。

- PostgreSQL 17.12、Java 21。运行 `mvn -B -ntp -f backend/pom.xml '-Dtest=WorkflowHttpIntegrationTest#tax*+invalidRule*+activeButInvalid*+validClassification*+*Optional*+*optional*+confirmed*+*Dataset*+*releases*+*reviewer*,AnalyticsRulesTest' test`，通过 23 个用例。新增税务和规则用例先在修复前复现问题。另用临时集成测试实际上传两个合成税务工作簿，验证事项、金额与零比例生效后可以月结，发布后回放源值。
- 在 `frontend` 下执行 `node node_modules/vitest/vitest.mjs run --maxWorkers=2 TaxWorkspace.test TaxDashboard.test RuleEditor.test ReleaseWorkspace.test AppShell.test --testTimeout=20000`，5 个文件共 50 个用例通过。覆盖面包屑、模式切换、旧版链接、历史清单、损坏链接和冲突提示。TypeScript 项目检查及本组文件的 Prettier 检查通过。
- 独立评审后，补充 7 个错填单位或未知指标的月结用例和 4 个图表用例，均复现后修复。在前述后端命令中追加 `ImportHttpIntegrationTest#tax*` 和临时合成工作簿用例，共通过 34 个用例。重新执行 `TaxDashboard.test`，通过 28 个用例。临时字典比对遍历前端 11 个专题全部 43 个数值指标，后端逐一匹配金额、百分比或事项数量类型。
