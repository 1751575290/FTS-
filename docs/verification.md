# 验收记录

本文件只记录软件行为、合成测试与交付边界。私人工作簿的记录数量、公司或产品清单、金额、比例、期间覆盖情况及详细核对结果保留在已忽略的本地目录，不作为公开发布材料。

## 本轮发布验证

以下检查在本地完成，测试使用隔离数据库和合成数据；不代表私人账表对账或外部部署验收。

| 检查 | 命令与结果 |
| --- | --- |
| 后端业务回归 | `mvn -f backend/pom.xml -Dtest=AnalyticsHttpIntegrationTest,ImportHttpIntegrationTest,FoundationHttpIntegrationTest,WorkflowHttpIntegrationTest test`：160 项通过，0 失败、0 错误、0 跳过。使用独立 PostgreSQL 测试库，未在实际业务库运行测试清理。 |
| 前端行为回归 | `pnpm exec vitest run --maxWorkers=2`：43 文件共 240 项。首次 237 项通过、3 项旧界面预期失败；更新 AppShell/TaxDashboard 的上传按钮及同弹窗结果响应后，两文件 29 项复验通过，其余 211 项在全量执行通过。 |
| 前端构建 | `pnpm build`：通过；图表分包体积警告保留。 |
| TypeScript | `pnpm typecheck`：通过。 |
| 前端格式 | `pnpm run format:check`：通过。 |
| 迁移回归 | Python unittest discovery `scripts/tests`：27 项通过，使用 UTF-8 与 `scripts/requirements.txt` 依赖。 |
| 独立复核 | 分析计算、导入导出、导航及 Ant Design 交互分别复核；重要发现修复后复验。 |

本地日志：`.runtime/release-backend-tests.log`、`.runtime/release-all-frontend-tests.log`、`.runtime/release-ui-final.log`、`.runtime/release-build.log`、`.runtime/release-typecheck-final.log`、`.runtime/release-format-final.log`、`.runtime/release-python-tests-final.log`。日志不上传 Git。

首次前端失败源于测试仍匹配旧“上传并校验”按钮，并期待旧上传结果；修正为“上传并导入”与原弹窗批次详情响应，没有修改产品逻辑或弱化模板断言。迁移验证使用显式 UTF-8，避免 Windows 默认编码影响模板读取。代码格式整理未改变功能。

## 已覆盖的行为

- 收入卡片默认使用授权范围内最新数据月，主图展示对应年度；应用筛选后使用同一期间范围。同比对应上年同期，月环比对应截止月的上月；缺失基期、零基期与真实零值分别处理。
- 四项指标的精确金额、毛利率与占比由服务端计算；业务维度聚合、取消聚合、排序、同产品跨地区汇总及分地区查询保留授权和来源版本。
- 综合指标使用双轴组合图，营业收入、营业成本、毛利单选默认条形图；图表、等价表、来源下钻及导出使用一致范围。
- 导入校验、重复检测、覆盖确认、返回修订、成功/失败明细与失败 Excel；整批原子生效、并发版本检查、历史保留及下载授权继续执行。
- 财务工作区四项业务入口、专题工作区、系统设置下拉子菜单、统一导入导出弹窗和页面状态恢复。业务模块已删除月度核对与发布入口，旧 `/releases` 仍兼容。
- 税务明确标注的合成演示与授权源值查询分开；两类固定模板、图表过滤、版本固定、事项及时间线均有回归覆盖。

## 历史合成验收与部署边界

早期完整流程以脚本创建的合成公司验证错误批次阻断、原文件哈希、修订生效、精确汇总、筛选导出、锁月与重开后的历史回放。脚本为 `scripts/smoke-workflow.py`，仅用于隔离 loopback 环境。

历史规模测试使用合成数据完成十次十万行导入与百万行导出。常用单月查询达成本机目标，宽范围看板仍需在目标部署环境复测；不把本机性能作为目标 Linux 环境的认证。详细性能证据保留本地。

本轮自动化以组件行为、图表适配器和真实 PostgreSQL 接口为依据，没有新增浏览器视觉验收。早期浏览器合成场景验收不能替代本轮完整视觉验收。远程 CI、Docker 构建和外部部署以对应环境的实际结果为准，不由本地构建推断通过。

正式税务计算规则、外部汇率快照政策、成本分摊和异常阈值仍按业务确认情况处理；不编造缺失数据或计算规则。
