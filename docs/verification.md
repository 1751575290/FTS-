# 验收记录

本文件只记录软件行为、合成测试与交付边界。私人工作簿的记录数量、公司或产品清单、金额、比例、期间覆盖情况及详细核对结果保留在已忽略的本地目录，不作为公开发布材料。

## 2026-12-22 工作台字号与布局

- 在本机预览中用 Playwright 检查 13 个业务、专题和设置页面，窗口尺寸覆盖 1280×800、1366×768、1440×900、1536×864 和 1664×958。未发现整页横向溢出。另检查了登录页、展开的系统设置菜单及导入导出弹窗。
- 浏览器实测一级菜单为 15px、字重 600，表格标题行和正文为 14px，辅助说明及图表刻度为 13px。较窄窗口下费用指标分两行显示，每行三张卡。
- 在费用明细纵向滚动后，固定表头上沿与顶部栏下沿均在 50px 处。长列名可换行，横向滚动前后检查表头和首行各列的起点与宽度，均一致。
- 前端分两批运行导航、图表、财务模块、税务、导入和数据管理等 13 个测试文件，合计 95 项通过。TypeScript、Prettier 和 Vite 生产构建通过。仍有图表分包大小及 Ant Design 表格展开图标接口弃用提示。

## 2026-12-21 合并回归 · 收入分析、导入与版本恢复

本轮合并 `784621c` 的三次更新与基于 `25113bb` 的九项 P1 修复。24 个文件双方都有改动，9 个文件中的 17 处文本冲突已逐项合并。使用合成数据、独立 PostgreSQL 回归库与流程库完成下列验证。

- 后端执行 `mvn.cmd -B -ntp -f backend/pom.xml verify`，252 项通过，0 失败、0 错误、0 跳过。覆盖后台自动导入的版本发布人、恢复后旧确认失效、同名异码项目的分组与下钻、缺少成本时不生成毛利。
- 导出交叉测试先复现仅沿用新版时缺少“指标分类”和“毛利贡献”两列。合并后确认首张表为“数据明细”，冻结和筛选保留，成本的负向毛利贡献、原表金额及来源 ID 分列对应。完整导出仍按筛选范围和固定数据版本执行。
- 前端执行 `node node_modules/vitest/vitest.mjs run --maxWorkers=3 --testTimeout=25000 --reporter=default`，50 个文件共 307 项通过。覆盖项目展开、亏损标记、比较开关、成本来源、导入及版本记录。TypeScript 构建检查、Prettier 检查和 Vite 生产构建通过。保留图表分包超过 500 kB 及 Ant Design 表格展开图标接口弃用提示。
- `python -m unittest discover -s scripts/tests -v` 的 27 项通过。独立本机 API 执行 `python -X utf8 scripts/smoke-workflow.py --base http://127.0.0.1:18097` 的 6 项通过，包括错误阻断、修订、筛选导出、锁月、覆盖后原版本导出和重开历史回放。

仅记录本地合并回归。未使用私人账表，未对外部环境执行部署或迁移。

## 2026-12-21 本地验收 · 九项 P1 和收入分析改版

本轮基于 `25113bb`，仅使用合成数据。在 Windows 独立副本运行构建与回归，使用独立 PostgreSQL 库执行自动化测试和流程验收。已核对工作树中变更的 77 个源文件及脚本与测试副本的哈希，32 个前端运行源文件与预览副本一致。演示登录只在本机预览配置中简化。

| 问题 | 本轮验证结果 |
| --- | --- |
| 01 收入成本来源混算 | 12 月收入来源两行共 300 元，成本一行 180 元。毛利按方向核对为 120 元，毛利率为 40%。项目甲毛利 20 元，毛利率 10%。项目乙未列成本，项目榜和项目毛利率表均无虚构结果。单测另验明确零成本。 |
| 02 费用率分母错配 | 无分摊依据时按科目不生成费用率明细，保留可计算的总计和期间。分母入口进入收入模块并保留规则和数据版本。 |
| 03 投资维度混列 | 仅返回与当前维度一致的分组，对其余指标保留总计并解释限制，快照下钻按实际时点。 |
| 04 税务导航回退 | 已导入数据模式、公司和期间与演示隔离。面包屑保留模式，已发布数据按固定快照回查。 |
| 05 月结误拦税务事项 | 事项按模板字段检查，指标按金额、比例或数量检查值和单位，金额另验币种。 |
| 06 规则冲突 | 收入与成本分类冲突时启用返回 422，原生效版本保留。 |
| 07 批次审计缺失 | 通过批次核对完整公司范围与模块授权，验证授权历史查询及越权拒绝。 |
| 08 明细导出漂移 | 已显示的查询固定数据版本。收入由 150 元覆盖为 300 元后，原查询仍导出 150 元。 |
| 09 关闭导入窗口中断 | 网页上传的合格新增批次由后台处理。重复、覆盖和同编码主数据变更需要确认，版本变更时拒绝过期操作。 |

### 可复验结果

- 后端使用 Java 21 和 PostgreSQL，执行 `mvn.cmd -B -ntp -f backend/pom.xml package`，228 项全部通过，0 跳过。含 Windows 演示初始化、导入并发校验和金额口径。
- 前端在 frontend 目录执行 `node node_modules/vitest/vitest.mjs run --maxWorkers=3 --testTimeout=25000 --reporter=default`，最终全量 43 个文件、263 项全部通过。首轮导入覆盖提示失败，在修正并同步后重跑全量。
- `tsc -b`、`vite build`、`prettier --check src vite.config.ts --end-of-line auto` 通过。构建仍提示 antd-charts 分包超过 500 kB。
- 隔离演示服务执行 `python -X utf8 scripts/smoke-workflow.py --base http://127.0.0.1:18086`，六项通过。覆盖错误批次阻断与原件核验、修订、筛选 Excel、锁月、版本固定导出和重开后的历史回放。此后补充的项目缺成本分组修复已用后端全量和浏览器复验。
- 本机浏览器复核默认窗口、1366 × 768 和 920 × 830 布局，验证四个指标来源、项目金额下钻、单月毛利率表和重置。年度演示数据仅 11、12 月完整，图表明确标明其余月份缺数据。
- 本轮不包含私人账表核对、远程 CI、Docker 构建或外部部署。具体行为见 [分析约定](analytics-p1.md)、[税务与规则](tax-rules-p1.md)、[导入与审计](import-p1.md)。

## 历史发布验证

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

该历史版本的自动化以组件行为、图表适配器和真实 PostgreSQL 接口为依据。远程 CI、Docker 构建和外部部署以对应环境的实际结果为准，不由本地构建推断通过。

正式税务计算规则、外部汇率快照政策、成本分摊和异常阈值仍按业务确认情况处理；不编造缺失数据或计算规则。

## 收入成本原表导入与对比排序修复（2026-12-21）

- 原始收入成本工作簿走明确声明的主表布局，保留来源公式、缓存、金额和汇率快照；不再误用标准模板表头拦截。缺失公司编码和金额缓存仍整批阻断，允许下载失败行与原因，不自动补公司或部分生效。
- 卡片直接显示带符号的同比/月环比变动额及变动率；毛利率显示百分点，零基期不生成无定义的比例。四项指标支持本期值、同比变动、同比变动率和名称排序，按服务端完整分组计算后截取显示；缺少基期保持缺失。
- 同游戏项目跨地区聚合及分地区聚合均可比较上年同期。成本趋势默认全部成本，独立科目筛选与图表/明细切换；来源明细和导出明确标注保留原始收入成本行的范围。
- 后端 `mvn -f backend/pom.xml -Dtest=AnalyticsHttpIntegrationTest,ImportHttpIntegrationTest test`：105 项通过，0 失败/错误/跳过，使用隔离 PostgreSQL。覆盖原表大于 1,000 行、缺码与调用方默认公司、缺缓存、异常表头、原件下载权限、超过显示上限后的精确排序、成本独有分组和固定版本空范围。
- 前端全量首次 44 文件、245 项，233 项通过、12 项失败。修复卡片切换覆盖待提交聚合维度的问题，同步新增比较/排序字段、带符号文案及异步重绘后的节点断言；随后 7 个受影响文件、56 项全部通过。未跳过失败测试或删除来源范围断言。
- `pnpm build`、`pnpm run format:check` 通过；现有图表分包体积警告保留。三个方向独立复核的重要发现均已修复：原表不接受默认公司补码、排序保留仅有成本的分组、取消卡片清除隐藏比较排序，以及原始明细导出的范围标签。
- 本地后端已重新打包并恢复服务。通过前端代理完成登录和四种指标的只读排序请求，核验默认卡片月份与比较状态；未改动实际财务数据。Playwright 在桌面宽度检查卡片变动数值、完整年度组合图、成本科目筛选及趋势图/月度明细切换，截图仅留本地忽略目录。

证据日志：`.runtime/revenue-refine-backend-final.log`、`.runtime/revenue-refine-ui-final.log`、`.runtime/revenue-refine-ui-rerun.log`、`.runtime/revenue-refine-build-final.log`、`.runtime/revenue-refine-format-final.log`、`.runtime/revenue-refine-live-check.json`。测试初始失败分别保留在 `revenue-refine-*-red.log`。私人原表及派生统计不进入本文档或 Git。

## 项目编码层级、同期对比及固定滚动条（2026-12-21）

- 收入工作区以项目编码前五位合并地区，完整编码与映射地区形成子项；名称仅用于展示。同名不同编码分别保留，同编码别名合并；缺码留在未归属分组。合并毛利率从合并金额计算，不平均地区毛利率。
- 四项指标提供上年同期／上月同期切换，条形图显示底部数值刻度与可关闭的条末数值；等价表格支持项目展开／收起。金额构成环图由服务端占比驱动，负数、缺失、零分母或截断不生成误导性的构成图。
- 明细表使用 Ant Design 固定表头与底部横向滚动条，移除阻挡吸附的外层滚动容器。项目来源条件显示业务名称，保留不可变来源版本。
- 独立复核发现并补回归：费用率名称及原始编码连接与收入新分组隔离；空格／空码地区的聚合和来源条件统一；环图刷新后读取最新下钻回调；待应用维度离开项目时清除展开状态。首次失败证据保留在 `.runtime/project-*-red.log`。
- 扩展后端回归曾因 Foundation 套件默认连接 5432 而报环境错误；最终验证需显式指定隔离测试库 55432。该错误不涉及实际业务库。CPU 过载导致的自动审批 503 未执行对应命令，后续改为串行验证。
- 最终后端：显式设置 `FTS_TEST_DB_URL=jdbc:postgresql://127.0.0.1:55432/fts_test`，运行 `mvn -f backend/pom.xml -Dtest=AnalyticsHttpIntegrationTest,ImportHttpIntegrationTest,FoundationHttpIntegrationTest,WorkflowHttpIntegrationTest test`，171 项通过，0 失败/错误/跳过。
- 前端分析及明细回归：16 文件、98 项全部通过；项目编码标签补充后，四个相关文件 20 项复验通过。`pnpm build` 与 `pnpm run format:check` 通过，原图表分包体积提示保留。
- 本地后端已重新打包启动，真实数据只读检查确认项目展开不改变卡片金额、地区编码过滤与固定版本来源一致。没有新增导入或变更源数据。

最终日志：`.runtime/project-hierarchy-backend-final-corrected.log`、`.runtime/project-hierarchy-ui-final.log`、`.runtime/project-hierarchy-ui-last.log`、`.runtime/project-hierarchy-build-last.log`、`.runtime/project-hierarchy-format-check.log`、`.runtime/project-hierarchy-live-check.json`。金额、项目清单、编码清单及截图均留在本地忽略目录。

- 条形图标注按每根条形自身数值的正负方向放在末端外侧，保留 8 像素间距；本期及基期分别判断。浏览器已验证正值右侧、负值左侧、上月同期双系列和底部刻度轴，独立复核无重要遗漏。
- 最新标注修改后 `pnpm build`、`pnpm run format:check` 通过；图表分包体积警告未变化。浏览器项目展开显示地区行，收起恢复项目行；验证没有写入实际业务数据。
- 明细页浏览器核验底部滚动条与视口底部对齐，拖动可同步横移数据列。首次脚本误匹配 Ant Design 隐藏的测量行及旧容器名称，修正定位后通过，无产品逻辑变更。浏览器仅有既存 favicon 404 和 Ant Design 自定义展开图标的弃用提示；不影响上述交互。

## 财务模块标题样式统一（2026-12-21）

- 移除收入页独有的标题字号及间距覆盖，与费用页共同继承 `PageHeader` 通用样式。
- 浏览器逐项比较字号、字重、行高、上下间距及标题区高度，收入与费用页面一致；`pnpm build` 通过，独立样式复核无遗漏。日志位于 `.runtime/heading-alignment-build.log` 和 `.runtime/output/playwright/heading-alignment.log`。

## 指标卡同比环比显示（2026-12-21）

- 增加使用绿色上升箭头，下降使用红色下降箭头，零变动不显示方向箭头；缺少基期、零分母提示保留。箭头有可访问的方向名称。
- 指标卡百分比按十进制字符串四舍五入保留两位，原始金额精度保持；毛利率差值按用户要求改用 `%` 标记，仍使用服务端返回的差值，不改为相对变动率。
- 先执行新预期失败的卡片测试，再实现显示。相关 4 文件、16 项回归通过；`pnpm build`、`pnpm run format:check` 通过，独立复核无重要问题。
- 浏览器用只读月份筛选验证上升、下降颜色以及两位百分比显示；未修改财务数据。证据为 `.runtime/metric-change-style-{red,green,build,format-check}.log` 及 `.runtime/output/playwright/metric-style-browser.log`，截图留在忽略目录。

## 筛选范围全量明细导出（2026-12-21）

- 原导出首页为内部“导出说明”，数据表使用字段键名。现默认打开第一张“数据明细”，采用与页面相同的中文字段名称和中文来源列；冻结首行、提供 Excel 筛选，说明页放在所有明细页之后。
- 明细页和图表继续使用已应用的公司、期间、字段筛选及固定来源版本。服务端流式导出保留排序，忽略分页；展示分组截断不缩小导出范围。导出弹窗说明全量范围并显示明细总条数。
- 新增隔离 PostgreSQL 场景：205 条合成来源按公司、期间和部门筛出 203 条，查询 page=2/pageSize=1 仍导出全部匹配行。先红复现首页错误，再修复通过；Workflow/Dataset 共 49 项通过，包含权限撤销、版本固定、重试和长清单元数据回归。
- 前端图表全量筛选导出、明细范围及导出弹窗 3 文件 14 项通过；`pnpm build`、`pnpm run format:check` 通过。独立复核无重要问题。
- 更新本地后端后，从图表与明细第二页实际各导出一份；Excel 行数与导出任务总数一致，两份数据逐行一致、均完整落在所选期间，首页、中文字段、冻结首行和筛选均验证通过。未更改财务源数据；仅产生本地验证用导出任务。私人文件和统计仅留忽略目录。

日志：`.runtime/export-details-{red,green,ui,build,package,format-check}.log`、`.runtime/export-details-file-check.json`；浏览器及文件核验脚本在 `.runtime/output/playwright`。

## 毛利率百分比刻度（2026-12-21）

- 只读复算确认极端毛利率可由负收入分母，或较小的正收入与较高成本产生；服务端公式仍为 `(收入－成本)/收入×100%`。零分母保持未定义，未改金额、聚合及业务规则。
- 百分比图表改用明确的两位百分比刻度、条末标注和提示文本，不再使用金额“万”缩写或混排 `CNY %`。保留本期及基期原始坐标，不限幅、不删项目；极端值是否分开展示待用户选择。
- 先红复现百分比轴返回金额缩写，再修正。3 个相关文件、13 项回归通过；使用独立合成极值的图表文件 7 项复验通过。`pnpm build`、`pnpm run format:check` 通过，独立复核无重要功能问题。
- 浏览器验证游戏项目聚合图底部完整百分比轴及正负标注；来源复算使用显式十进制解析。私人来源值、截图、项目编码和金额只保存在忽略目录。

日志：`.runtime/margin-axis-{red,green,synthetic-final,build,format-check}.log`；浏览器记录位于 `.runtime/output/playwright/margin-axis-browser.log`。

## 分析结果工具栏与可取消同期比较（2026-12-21）

- “显示数值”“构成占比”移到分析结果标题栏，与导出及展示形式同行；项目展开工具仍按需单独展示，其余维度不再留下空工具行。
- 使用 Ant Design 按钮组实现上年同期／上月同期再次点击取消；都不选时主图只显示本期，隐藏基期明细及毛利率比较面板。明确取消状态随切卡、应用筛选、下钻快照及刷新保留，首次选卡仍默认上年同期。新版偏好保留可见选择，旧版隐藏筛选偏好按原规则清理。
- 取消比较时，按变动额／率排序恢复为本期数值排序；未选择比较时禁用变动排序。公司、期间、来源版本与指标卡独立同比／环比口径保持。
- 新行为先红复现；四个文件 40 项回归通过，覆盖取消、缓存命中、筛选与状态恢复、主图只剩本期系列、比较面板及基期追溯隐藏。首轮发现旧偏好兼容问题并修正；测试断言改为检查实际状态，避免把缓存复用误当成未查询。
- 浏览器在 1680 宽度确认复选框与导出垂直中心同行，数值／占比开关正常，取消两种比较后切卡、应用、刷新均保留。独立复核无重要问题；未写入财务源数据。截图与浏览器脚本留在本地忽略目录。
- 修正测试定位器类型参数及格式后，两文件 7 项复验通过；`pnpm build`、`pnpm run format:check`、`git diff --check` 通过。既存图表分包体积提示保留。

日志：`.runtime/analysis-toolbar-{red,green,green-2,ui-final,build,format-check}.log`；浏览器脚本 `.runtime/output/playwright/check-analysis-toolbar.js`。

## 项目名称旁展开地区（2026-12-21）

- 移除独立“展开地区”栏，在主图每个父项目名称旁放置 Ant Design `+/-` 按钮，支持点击及键盘展开／收起。展开保留父合计并展示地区条形，使用现有项目编码、筛选、同期与来源下钻；等价表格沿用原展开功能。
- 按钮使用图表实际分类尺度及坐标定位，重绘／缩放后同步；放在类别名称左侧，与负值条形末端数字分开。构成占比继续只使用展开后的叶节点，避免父合计与地区重复出现。
- 独立复核发现并修正：负值恰好位于刻度最小端时的按钮／数值冲突；父毛利率因分母为零未定义时丢失展开入口。现在保留未定义父项目的类别与控制，仅绘制有效金额，不生成伪零值。
- 四指标的新展开测试先红复现；未定义父项目补充用例也先红后绿。最终 4 文件 21 项通过；`pnpm build`、`pnpm run format:check`、`git diff --check` 通过。首次构建的可选 state 类型收窄问题已修正，既有图表分包体积提示保留。
- 浏览器验证实际项目展开、键盘收起、同期切换、缩放；用纯合成响应验证负值轴端及未定义父项目。没有写入财务源数据，私人截图和结果保存在忽略目录。

日志：`.runtime/project-inline-{red,edge-red,green,final-tests,build,format}.log`；浏览器脚本及截图 `.runtime/output/playwright/check-project-inline*.js`、`check-project-comparison.js`。

## 成本结构年度对比与联动（2026-12-21）

- 营业成本按“成本结构（会计科目）”聚合时，新增默认年度对比区：自然年度范围、所选年度构成图、各科目年度金额趋势、本年／上年金额、构成占比、变动额与变动比例。悬停或点击年度数据点联动构成年度，提供键盘可用的年度选择。原月度趋势保留在同一分析区。
- 复用服务端成本查询及上年同期比较；金额、占比、变动比例保持服务端十进制字符串，只把数值转换用于绘图坐标。公司及业务筛选继承主分析，自然年度区明确展示独立期间。不同币种／来源单位分图，不在浏览器合计。
- 每个年度下钻／导出绑定该查询的不可变来源版本；跨年导出只合并所显示年度的来源版本，保留发布标识与原筛选。额外读取前一年用于完整配对科目，不进入年度趋势或合并导出范围。源版本或规则版本冲突时阻断拼接展示并要求刷新。
- 独立审查补齐上年独有科目：本年缺失不补零，保留上年金额及真实来源。分组截断或本年数据待确认时，不把未返回科目说成无记录，允许按本年固定来源核对；额外基期截断也提示对比不完整。固定快照未指定可比年度及零基数保留明确状态。
- 四项初始行为测试先红；审查发现的三项来源／科目问题、两项截断边界，以及 G2 实际 tooltip 年度事件均先红复现后修复。最终三个文件 27 项通过；`pnpm build`、`pnpm run format:check` 通过，既有图表分包体积提示保留。JSDOM 无绘图画布的回归套件仅替换第三方渲染器，业务组件／查询均真实运行；首轮类型收窄错误已修正。
- 浏览器真实数据验证年度构成、缺上年状态、年度选择和原月度入口；纯合成双年度响应验证正负变动比例及实际鼠标悬停联动。校验期间未导入或修改财务数据；真实金额和截图仅保存在忽略目录。

日志：`.runtime/cost-annual-{red,green,review-red,reviewed-green,truncated-red,hover-red,final-tests,build,format}.log`；浏览器脚本 `.runtime/output/playwright/check-cost-annual*.js`。

## 项目亏损阈值与原图标识（2026-12-21）

- 移除独立亏损项目表、筛选和归因图，保留既有项目毛利率同期变动分析。按游戏项目合并地区／分地区聚合且选择单指标时，在分析结果栏提供 Ant Design 金额输入，默认 1000 元；本期毛利为负且亏损金额达到阈值的项目在主条形图标红，原等价表格显示浅红底及文字标签。
- 毛利率、收入、成本均通过项目标识、地区、币种和来源单位匹配同一查询中的服务端毛利聚合，不以毛利率百分数判断金额阈值。元／万元／亿元用十进制字符串及 BigInt 精确比较，基期保持灰色，缺失、非 READY 或未知单位不标记。阈值仅影响显示，不改变筛选、金额、排序、来源快照和全量明细导出。
- 阈值即时生效并按用户保存在当前 session；清空输入失焦恢复最近有效值。工具栏窄屏自动换行，避免复选框文字被挤成竖排；删除旧的“异常阈值待配置”文案。
- 初始行为用例先红复现缺少阈值及行标识，然后实现。6 文件 42 项回归通过，覆盖包含等号的边界、大数精度、单位换算、父项目与地区匹配、币种隔离、四指标依据、本期／基期颜色、状态保留和精确来源下钻。首轮两位小数的输入显示断言已按组件实际格式修正。
- 独立只读复核未发现重要问题。生产构建、全量格式检查及 `git diff --check` 通过；既有图表分包体积提示保留。浏览器验证默认阈值的实际红色条形、调高阈值恢复橙色、表格标签移除／恢复、刷新保留以及 1280 宽度工具栏。未修改财务源数据，真实截图仅保存在忽略目录。

日志：`.runtime/loss-threshold-{red,green,tests,build,format-final}.log`；浏览器截图 `.runtime/output/playwright/loss-threshold-*.png`。

## 可取消的分析排序（2026-12-21）

- 排序依据和排序方向支持清除图标，也支持再次选择当前选项取消；另提供明确的“不排序”选项。取消后方向置空并禁用，重新选择排序依据会恢复可选方向。默认排序行为保留。
- 显式 `dimensionSort: none` 在四指标切换、返回总览、应用筛选、取消同期、会话刷新和下钻快照中保留，避免 normalize/selectMetric 自动补回金额降序。后端接纳该状态，沿用完整聚合及分组并集，按维度标识（项目编码）、币种和单位稳定排序，再执行展示上限；无浏览器金额排序。权限、快照、金额、来源查询和完整明细导出范围不变。
- 先红复现四种前端取消入口缺失及两项后端 400 拒绝；实现后前端 4 文件 41 项通过，隔离 PostgreSQL 55432 的全部分析接口 55 项通过。覆盖四指标相同顺序、无权限公司排除、固定版本、200 组截断与完整合计。独立只读复核无重要问题。
- 前端构建、格式检查、`git diff --check` 通过。后端首次打包因运行中的 jar 锁定而无法重命名；核实并停止当前仓库的 8081 服务后重新打包成功，已后台重启并验证代理登录／查询。真实财务库 55433 未执行测试或写入。
- 浏览器验证清除、重复选择取消、重新启用排序、切卡及刷新保留；真实响应按项目编码排列且未保留排序方向。浏览器脚本仅检查形状及交互，不写入财务数据，截图保存在忽略目录。

日志：`.runtime/sort-cancel-{ui-red,api-red,ui-tests,api-tests,ui-build,api-package-final,format-check}.log`；浏览器脚本 `.runtime/output/playwright/check-sort-cancel.js`。

## 紧凑公司范围及筛选自动换行（2026-12-21）

- 共享筛选条中的公司范围选择框由 260px 缩为 180px，420px 公司下拉和多选标签折叠保持不变。筛选字段以完整控件为单位自动换行，取消筛选条横向滚动及操作按钮的粘连覆盖样式；操作按钮随所在行靠右排列。明细表的水平滚动不受影响。
- 只改布局 CSS，筛选字段、查询提交和重置逻辑不变。浏览器验证数据明细与仪表盘在 1670、1440、1280px 视口下均无筛选条水平溢出；数据明细分别为一行、两行、两行，查询／重置完整可见，公司框均为 180px，实际公司下拉仍为 420px。
- 独立只读检查无重要问题；前端生产构建和样式格式检查通过，既有图表分包体积提示保留。按纯样式变更使用浏览器及构建验证，未增加重复实现的测试。未修改财务数据；私有页面截图只保存在忽略目录。

日志：`.runtime/filter-layout-{format,build}.log`；浏览器脚本 `.runtime/output/playwright/check-filter-layout.js`，截图 `.runtime/output/playwright/filter-layout-data-*.png`。

## 系统设置父菜单选中可读性（2026-12-21）

- 浏览器复现进入设置子页面后父菜单文字、图标和箭头近乎不可见：前景 `rgb(20,20,20)`、背景 `rgb(23,23,23)`，对比度约 1.03。核对 Ant Design 6 源码确认 darkItemSelectedColor 同时用于 submenu 标题，而父菜单没有叶节点的橙色选中背景。
- 仅在主导航的深色、已选中、未禁用父菜单标题上设置品牌橙色；叶节点、禁用权限样式、焦点边框及原生 Menu 展开／路由逻辑保持。选中和悬停时实测文字对比度约 6.61。
- 实际页面验证点击收起不跳转、Enter 展开、公共字段与规则／审计子页跳转、浏览器后退及唯一选中状态。3 个现有导航与权限测试文件共 16 项通过；前端构建、格式化和独立只读复核通过，无重要问题。未修改财务或设置数据。

日志：`.runtime/settings-menu-{tests,format,build}.log`；浏览器复现与验证 `.runtime/output/playwright/settings-menu-{red,green}.log`，脚本 `.runtime/output/playwright/check-settings-interaction.js`。

## 系统设置数据版本管理（2026-12-21）

- 新增系统设置二级入口“数据管理”，沿用 Ant Design Tabs、Table、Drawer、Modal 和现有配色。按收入成本、费用、投资、税务及参考数据分组，支持数据表／公司筛选、查看已删除版本、分页、历史明细、单删及批删。列表包含版本号、发布人、发布日期、数据量、公司／期间、变更方式与状态；导入成功同步失效版本列表和详情缓存。
- V006 将已有 APPLIED 导入及其不可变分区成员回填为管理版本，按数据表递增编号，发布者优先取应用审计 actor、缺失时取上传人。新导入和恢复事务内追加记录；恢复沿用原始分区版本与来源，不复制或改写财务事实，仅替换版本包含的分区，其他公司和期间保留。恢复生成新版本，使用修订令牌、公司／月份锁及服务端模块／公司／角色复验。ACTIVE、PARTIAL、HISTORICAL、DELETED 明确区分。
- 删除要求理由并追加不可变删除记录及公司范围审计；单删／批删采用相同原子路径，任何生效版本均不能删除。已删除版本保留证据及历史查询，不能恢复；既有发布／导出快照仍引用原始源版本。历史明细固定版本查询，可继续查看行来源；恢复前重新加载版本状态，再确认理由及范围。
- 新增 API 四项测试先以 404 失败后实现。独立审查发现参考集恢复的两个边界，分别以共享编码在两套参考集同时移除、先移除一套再恢复最后一套的真实集成用例复现 active=true 错误；修正为根据替换后的所有来源判定，并在主数据锁内重读最新版本。最终独立审查无新增重要问题。
- PostgreSQL 55432 最终全量后端检查：215 项中 213 项通过，0 个断言失败，2 项既有 Windows 环境错误。`BootstrapIntegrationTest.demoCreatesProtectedRandomSecretAndRetainsExistingAccountOnRestart` 使用 NTFS 不支持的 POSIX 初始权限；`WorkbookBoundsTest.generatedStorageKeysAndSymlinksCannotEscapeRoot` 缺少 Windows 创建符号链接权限。这些文件及其生产实现未被本轮修改，未删除／跳过用例以掩盖结果。本轮导入与版本 64 项、V005→V006 迁移 1 项，以及分析、数据查询、权限、工作流回归均通过。
- 前端相关验证累计 80 项通过：新页面与导航 15 项、既有模块／税务／工作台交互 47 项、导入详情 18 项。第一次前端测试命令多传 `--` 意外展开全套并行运行，资源竞争产生超时并已中止；改用明确文件及单 worker，上述相关用例通过。新页面弹窗测试最初误用 Ant Design 在 test 模式复用的 title id 作为名称定位，改为从实际标题定位对话框；未弱化理由、版本令牌、失败保留选择及只读断言。TypeScript 和生产构建通过，保留既有图表包体积提示。
- 本地 8081 服务已确认进程归属后打包并后台重启，真实库 55433 的 V006 迁移成功。只读核对既有收入版本的发布元数据和固定历史明细总数一致；未在真实库执行恢复／删除。Playwright 验证系统设置导航选中、历史抽屉、当前版本禁止恢复、模块切换、显示已删除与重置、1280px 筛选条无水平溢出。初次浏览器脚本使用英文 Close 定位失败，按真实中文关闭按钮修正后通过。稳定状态表格前景 rgb(38,38,38)、透明度 1；私有页面截图均在忽略目录。

日志：`.runtime/data-version-{api-red,api-green,edge-red,last-reference-red,import-regression,backend-final,ui-regression,ui-final,import-ui,types-final,build,package}.log`；迁移／接口及浏览器只读证据 `.runtime/data-version-live-check.json`、`.runtime/output/playwright/data-versions-browser.log`。

## 费用专项与真实数据接入（2026-12-21）

- 新增费用总览、四类费用构成、专项分析、固定与变动四个页面，复用 Ant Design 筛选、表格、月份范围、统一导入导出窗口及 Ant Design Charts。总览为四类费用月度堆积柱和费用率折线；专项支持科目、部门、客商、项目等维度及可清除金额排序。原表负值、混合性态与未分类保留；含负值或零合计不伪装为 100% 正向构成。展示金额按十进制字符串保留两位小数，原值和导出不变。
- 服务端以 BigDecimal 计算金额、月度占比、同比与截止月环比。费用率严格使用同公司、同实际账簿、同月份、同币种单位的营业收入；部门、客商、科目等专属筛选只改变分子。固定费用历史版本缺少可比收入版本时不猜测分母。不完整基期保留已记录金额、基期独有组及来源下钻，但不计算不可靠变动。
- 原表适配保留全部 29 列及公式缓存，仅明确的末尾完整 SUM 合计作为证据而非事实。按用户授权拆为 54,575 行生效批与 25 行 INVALID 待处理批，N 编码保持原值；修订批均指向原始整份文件。生效明细含 42,519 行四类期间费用，生成费用管理版本。独立 Decimal 对账四类费用及逐月金额一致，既有收入版本未改变。原文件、真实金额、凭据和截图仅存忽略目录。
- 新 API、原格式导入、账簿隔离、缺月收入、内部空格客商编码、基期独有组、部门筛选隐藏缺收入月份等行为先红后绿。最终 `mvn -q '-Dtest=AnalyticsHttpIntegrationTest,ImportHttpIntegrationTest' test` 在隔离 PostgreSQL 55432 上 61 + 67 = 128 项通过，0 失败；真实库 55433 未执行集成测试。独立只读审查的所有重要发现已闭合。
- `node node_modules/vitest/vitest.mjs run src/features/expense src/features/analytics/FinancialModule.test.tsx src/features/analytics/RevenueWorkspace.test.tsx --maxWorkers=1` 最终 23 项通过。首轮既有费用入口测试仍等待旧“分析结果”区域且缺新 API 夹具，按实际费用页面更新响应与就绪定位后通过，保留导入回跳清除旧范围断言。TypeScript、Vite 生产构建通过，保留既有图表分包体积提示。
- 已将最新服务打包并后台启动于 8081。真实费用查询对账通过；实际筛选后导出 941 行，下载 Excel 行数与筛选明细完全一致，超过页面分页而未截断。25 行待处理批的失败 Excel 含全部 25 行及失败原因。默认全部公司费用率 PENDING，因部分费用公司缺匹配收入；人数、人均费用、可控成本及异常／跨期规则仍待补充，未用演示金额替代。

- Playwright 真实页面验证总览、四类构成图、专项按部门聚合、排序及取消、单月查询、固定来源版本下钻、返回保留范围、重置、性态分析，1280px 页面无水平溢出。合成响应只用于独立检查完整费用率折线和堆积柱分色，结束后已移除，最终停留真实费用总览。首次脚本对缓存命中误等网络请求、排序清除定位及路由渲染时机的等待已修正；最终所有交互断言通过。

日志：`.runtime/expense-{filter-coverage-red,backend-final,ui-final,build-final,package-final}.log`；对账 `.runtime/expense-verification.json`、`.runtime/expense-transfer-verification.json`；浏览器脚本 `.runtime/output/playwright/expense-{chart-check,real-check}.js`。本轮未上传 GitHub。

## 2026-12-21 主干同步与费用接入后的收入分析回归

- 远端默认 fetch 只跟踪开发分支，显式抓取 codex/fts-platform 后确认落后 2，使用 git merge --ff-only --autostash 快进到 0f997ec。接口文档合并时保留主干补充约定和费用接口，未合并路径为零。保留自动暂存备份。
- 在 55432/fts_test 合成数据复现仅有费用的授权公司导致收入指标无值。分类与明细对账改用授权收入分区包含的公司，必需月份检查仍覆盖选定公司。有收入分区但缺规则仍待确认。首轮测试将单月四指标误计为 12 条，修正为核对四项指标名。独立复核发现旧费用率接口分母覆盖风险，未配置及已配置分类但缺收入分区两种场景均先红后绿。新费用率下钻固定对应账簿的分区与规则，排除其他账簿。
- mvn -q -Dtest=AnalyticsHttpIntegrationTest test 最终 69 项通过，ImportHttpIntegrationTest 合并后 77 项通过。隔离打包 mvn -o -q -DskipTests package 成功。没有在实际库执行测试套件。
- 费用图表下钻返回状态先红后绿。主干分母下钻旧接口夹具在新页失败，改用新接口固定查询并验证返回原分析。前端 vitest run src/features/expense src/features/analytics/FinancialModule.test.tsx src/features/analytics/RevenueWorkspace.test.tsx --maxWorkers=1 通过 25 项，npm run build 通过，保留既有分包大小警告。
- 重启本地后端后 .runtime/check-revenue-scope.ps1 验证全部公司与仅收入分区公司四项卡片值一致，待确认原因清零，四项明细查询成功，三项金额核对一致。原浏览器会话重启后回到登录页，改用独立登录会话执行 node .runtime/verify-revenue-scope.cjs，四张卡片有值、图表可见、原分类提示消失。git diff --check HEAD 通过。未推送。

## 2026-12-21 游戏项目展开与收起保留滚动位置

- 查询展开地区时原图表被卸载。修复前 Chrome 实测页面和图表滚动位置从 200、1385 同时归零，RevenueHierarchy 四项指标的容器连续性测试均失败。仅同一收入项目查询切换展开项时保留原结果，其他筛选与版本切换不沿用。独立审查无阻断发现。
- frontend 下 node node_modules/vitest/vitest.mjs run src/features/analytics/RevenueHierarchy.test.tsx src/features/analytics/AnalyticsWorkspace.test.tsx src/features/analytics/AnalysisChart.test.tsx --maxWorkers=1 通过 39 项。首次构建因占位数据类型推断失败，明确 AnalyticsResult 后 npm run build 通过，保留既有分包体积提示。
- 本地 Chrome 运行 node .runtime/project-scroll.cjs 和 node .runtime/project-scroll-month.cjs，毛利图展开与收起前后页面均为 200，图表分别保持 1385 和 2671，上月同期模式按钮纵坐标不变。浏览器验证仅记录位置和状态。

## 2026-12-21 分地区项目数量及费用总览悬浮框

- 合并项目按本期授权、筛选、版本、指标、币种及单位统计实际下钻键（项目编码、映射地区），同一地区的不同项目编码可各自下钻，因此分别计数。同键多笔只计一次，毛利及毛利率用收入与成本的并集。图表与表格仅在多条时提供带数量的展开和收起按钮。独立复核后补测并修复历史单条和不可见项目占用展开限额的问题。
- 隔离 PostgreSQL 55432/fts_test 的项目计数断言先红后绿。mvn -q -Dtest=AnalyticsHttpIntegrationTest test 70 项通过。前端 RevenueHierarchy、AnalyticsWorkspace、AnalysisChart 三个测试文件通过 40 项。npm run build 通过。node .runtime/cc-check.cjs 实测单条隐藏、多条计数、展开行数、表格一致性及滚动保持。后端已离线打包并重启，未修改实际财务数据。
- 费用总览原悬浮框使用 stackY 变换后的 y 值，导致累计数与重复名称。改用原始分段金额、类别和共用配色，费用率用原始十进制值格式化。测试及 Chrome 单月对账先红后绿。node node_modules/vitest/vitest.mjs run src/features/expense --maxWorkers=1 通过 5 项。npm run build 通过，保留已有分包体积提示。node .runtime/expense-hover.cjs 实测四项与指标卡一致，四种颜色正确。node .runtime/expense-hover-rate.cjs 在隔离浏览器中以合成多月响应验证带折线、显示数字时四项和费用率同时出现。独立复核无阻断项。未推送。

## 2026-12-21 收入指标卡期间

- 期间使用卡片 metricScope，缺少时回退到 scope。按最新反馈将指标名与统计期间分开，指标名靠左，期间以小号灰字靠右。保留原按钮操作及读屏期间说明。
- frontend 下 node node_modules/vitest/vitest.mjs run src/features/analytics/RevenueDefaultPeriod.test.tsx --maxWorkers=1 初始日期不可见的用例先红后绿。调整布局后 3 项通过，覆盖最新月份、全年和重置。npm run build 通过，保留既有分包提示。node .runtime/metric-layout.cjs 在 1667px 与 1280px 核对四个标题及日期同一行分列、日期右对齐。未推送。

## 2026-12-21 收入分析同期比较与费用率核对

- 收入、成本、毛利、毛利率单月可比较上月和上年，多月仅保留同比，可主动取消比较。恢复旧的多月环比状态时使用上年同期。默认最新月卡片和年度图表按各自期间处理。按授权筛选后的公司、账簿、币种和单位核对基期月份，缺失时展示提示并阻止基期金额、变动及基期下钻，保留本期及版本追溯。未修改费用率规则。
- 多月、基期缺月、账簿及独立审查发现的筛选币种覆盖用例先红后绿。修复无起止期间的固定版本应保留待确认状态及恢复已保存同比两处回归。隔离 55432/fts_test 执行 mvn -q -Dtest=AnalyticsHttpIntegrationTest test 72 项通过。前端 vitest run RevenueDefaultPeriod、RevenueCardAnalysis、RevenueHierarchy、RevenueMetricCards、AnalyticsWorkspace --maxWorkers=2 共 52 项通过。npm run build 通过，既有分包提示保留。
- 本地后端打包重启后 node .runtime/compare-real.cjs 验证单月切换、全年隐藏环比、基期缺失提示、刷新恢复和等价表格无基期下钻。首次自动化仅用 Tab 未提交完整月份，改用起止月份分别回车后通过。实际可比性依赖现有记录，无法从缺行推断零业务。
- .runtime/check-expense-ratio.ps1 只读核对年度费用和收入公司范围、逐公司费用率状态，再对满足条件的公司统一查询，使用十进制独立复算与服务端一致。全部公司数据不足，未用子集替代。未推送。

### 费用总览和单月基期覆盖
- 隔离 PostgreSQL 55432/fts_test 运行 mvn -q -Dtest=AnalyticsHttpIntegrationTest test，75 项通过。先复现总览取错期间、跨缺月费用率消失、占比排序缺失和基期部分覆盖提示不准确。断言改用 BigDecimal 比较等值小数。独立审查后补齐默认和手选期间断点测试。
- frontend 运行 node node_modules/vitest/vitest.mjs run src/features/expense src/features/analytics/FinancialModule.test.tsx src/features/analytics/RevenueMetricCards.test.tsx --maxWorkers=2，22 项通过。保留费用率收入来源可访问名称，修正可空币种类型。npm run build 通过，仍有大分块提示。
- 本机服务空闲后备份重启。node .runtime/expense-default.cjs 以 Chrome 检查默认月与年度、单公司显式全年与单月。修正图表标记点导致的空白，三个场景画布均有内容，四格热力底色、卡高 132px、金额对齐且无溢出。收入四卡显示基期覆盖和缺失范围。只读核对负净额，导入数据无凭证摘要。
- 可比性按公司、账簿、币种和单位的收入成本表记录判断，不确认单个科目没有记录时是否确属零发生。无逐科目完整性证明。未推送。

### 部门路径汇总与收入单月环比
- 隔离 PostgreSQL 55432/fts_test 先复现层级维度 400 和跨公司环比 PENDING。独立审查发现展开项目子查询提示未传递，补充失败用例后修复。mvn -q -Dtest=AnalyticsHttpIntegrationTest test 共 77 项通过。
- node node_modules/vitest/vitest.mjs run src/features/expense src/features/analytics/FinancialModule.test.tsx src/features/analytics/RevenueMetricCards.test.tsx --maxWorkers=2 先复现层级选择与公司差异提示缺失，修复后 23 项通过。npm run build 通过，有大分块提示。
- 本机空闲时备份并重启后端。node .runtime/levels.cjs 验证四卡恢复环比并显示差异提示，职工薪酬完整路径、一级至五级汇总的总额一致。层级依赖源名称短横线，内部连字符可能造成额外分层。未推送。

### 费用分析入口合并及单项占比
- 先验证旧页四入口、单项趋势与月度行下钻缺失。独立审查后补月度表和专项主题恢复，修正测试中同名选项的定位。frontend 下 node node_modules/vitest/vitest.mjs run src/features/expense src/features/analytics/FinancialModule.test.tsx src/features/analytics/RevenueMetricCards.test.tsx --maxWorkers=2 共 24 项通过。npm run build 成功，保留大分块提示。
- node .runtime/merged-exp.cjs 实测两个分析入口、四项单独月度图、占比、期间汇总、二级科目构成、返回总览、专项月度构成及成本性态单面板。视觉检查修正重复右轴，折线和标记共用百分比刻度。未改后端或新增财务数据。人数、可控成本及异常规则仍依赖补充。未推送。

### 费用图例与卡片取消选中
- Chrome 本地检查 node .runtime/legend-exp.cjs 复现底部文字触及画布边界。调整绘图区底部留白后，宽屏、1200 像素窗口的总览、单项、二级科目换行图例及专项横向图例完整显示。
- node node_modules/vitest/vitest.mjs run src/features/expense/ExpenseWorkspace.test.tsx --maxWorkers=1 先复现二次点击仍选中，修正后 7 项通过。node .runtime/toggle-exp.cjs 验证四类卡片重复点击、跨卡选择、二级构成取消返回。npm run build 通过，保留大分块提示。
- 复核服务端费用率为四项期间费用合计除以同期营业收入，单项占比折线仍为费用构成。未改计算逻辑，未推送。

### 统一费用筛选、月度构成与比较口径
- 在隔离 PostgreSQL 测试库先复现覆盖差异阻止费用率、月环比以及部门过滤后覆盖提示缺失。mvn -q -Dtest=AnalyticsHttpIntegrationTest test 最终 81 项通过。mvn -o -q -DskipTests package 离线打包成功。
- 构成入口、筛选后保留构成及矩阵交互先失败后修复。node node_modules/vitest/vitest.mjs run src/features/expense src/features/analytics/FinancialModule.test.tsx src/features/analytics/RevenueMetricCards.test.tsx --maxWorkers=2 共 27 项通过。npm run build 通过，仍有大分块警告。
- Chrome 本地验证统一筛选栏、四类构成、占比切换、专项及固定与变动。只读复核最新月与全年费用率、收入来源及五项月环比差额。独立复核发现的筛选后公司覆盖差异和未应用条件提示已补齐。未执行全仓测试，未推送。

### 费用主题级联菜单
- 单测先复现缺少级联菜单和切换专项后沿用旧局部期间。修复后 node node_modules/vitest/vitest.mjs run src/features/expense src/features/analytics/FinancialModule.test.tsx src/features/analytics/RevenueMetricCards.test.tsx --maxWorkers=2 共 29 项通过。npm run build 成功，保留大分块警告。
- node .runtime/cascade-ui.cjs 在 1660 × 940 验证管理费用构成、薪酬部门、游戏项目摊销、外包供应商、固定费用及返回总览，菜单未越界，未发现页面运行错误。独立评审提出的局部月份问题已修复。仅修改前端与说明，未重跑后端或全仓测试。

### 投资、费用构成、税务与专题简版

- 隔离 PostgreSQL 55432/fts_test 执行 mvn -q -Dtest=AnalyticsHttpIntegrationTest test，通过 84 项。投资接口先复现缺少工作台与分组问题，独立复核后按公司和项目编码隔离同码项目，限定明细公司，并标出成本缺失。投资持仓金额按已确认的人民币元口径准备，未核准的账簿、项目编码、基金主体、截止日与单位未自动映射或导入。
- mvn -q "-Dtest=ImportHttpIntegrationTest#tax*" test 通过 4 项。新增测试先复现授权范围内汇总缺失，再验证跨页精确求和、月份和口径隔离及权限收窄。税务仍使用固定模板，横表须先人工转置。上游接口、正式税额、优惠和跨期风险统计规则待确认。
- 前端 Vitest 投资、费用及相关回归 6 文件 40 项通过。新增专题与税务用例先复现缺少入口及汇总，随后修正重复表头与分段按钮的测试定位。vitest run src/features/prototypes src/features/master --maxWorkers=2 通过 6 文件 49 项。npm run build 成功，有产物体积提示。未运行全仓测试。
- node .runtime/expense-summary-ui.cjs 验证费用构成二级汇总、三级科目与柱图切换。node .runtime/subject-check.cjs 验证合并瀑布、主体排名、商誉、研发双轴图、税务汇总响应和投资四图。首次选择到零高度网格线，改为检查有填充的图形后通过。投资查询返回 200，图形切换用合成响应。已备份并重启本地 8081 服务。独立复核后核对减值明细与总览同期计提，七个科目均为 3+i 加 1 等于 4+i。
- 合并、单体和减值仅为可交互的独立样例。规则清单不生成分录，未自动归并原表客商或财务组织。未发布到远程环境。

### 专题图表、投资与税务本地验证

- 专题默认图表变更前新增用例出现四处失败。实现后补齐导航测试的税务查询与 CSRF 模拟。前端 vitest run src/features/prototypes src/app/WorkspaceNavigation.test.tsx src/app/BusinessNavigation.test.tsx --maxWorkers=2 通过 48 项。调整长图滚动与提示后复跑专题和业务导航通过 46 项。npm run build 成功，保留大分包警告。
- 本机通过标准模板与导入接口加载持仓、余额、损益、基金快照、对外项目与轮次。单位“万”首次校验被拒，按允许值“万元”重新提交后生效。轮次使用明细查询，快照接口对轮次返回 400，符合数据集限制。对外项目按提取日列示，未确认币种或单位的金额保留文本。未将私人转换脚本、映射或源文件纳入版本管理。
- 本机税务统计、月报和所得税监测转为观察值与事项。境内实缴、返还及境外实缴与月报汇总核对一致。通过 node .runtime/live-subject.cjs 检查三个专题、税务实数和投资四张图。独立复核未发现阻断问题，旧带参数链接未指定模式时仍可能进入演示。代码发布不迁移私人数据库。

### 费用总览图例与月度占比

- 先运行 ExpenseCharts.test.tsx，新增图例位置与切换断言失败。图例调整后通过，再加入悬浮金额与占比断言，复现缺少占比。使用每月原始明细行 share 保留负值和缺失状态。
- 前端 vitest run src/features/expense --maxWorkers=2 全部 13 项通过。npm run build 成功，仍有分包体积提醒。
- 本机 node .runtime/check-legend.mjs 使用合成单月数据。首次脚本导入 React 模块有误，修正后在 Chrome 验证五项图例位于绘图区上方、点击可隐藏系列、四类费用均显示金额与占比，费用率单列。未连接私人数据服务。

### 费用构成与占比

- 新增用例分别复现单月缺少类别列、图例不能单选、等占比不同底色、默认打开热力表和未勾选占比。修正测试中的受控组件切换和级联菜单重开操作，并将查询操作符收窄到接口类型。
- 复核后让总览与构成查询使用同一批次，折线点击使用月度类别来源。前端 vitest run src/features/expense --maxWorkers=2 通过 15 项，npm run build 通过，有分包大小提示。
- node .runtime/check-legend.mjs 用合成数据验证单月四类、热力表列头、图例单选和还原、双百分比轴及折线点击。测得 SVG 高度 395 像素。未对私有账套重新跑导入。

### 四项期间费用构成的费用率

- 新增工作区测试先因缺少右轴图例失败。接入已有费用率序列后验证热力表和金额、占比切换。复核后修正清除局部日期时的序列选择，并在百分比视图保留币种与单位。
- 前端 vitest run src/features/expense --maxWorkers=2 通过 15 项，npm run build 通过，保留分包体积提示。本机 node .runtime/check-legend.mjs 以合成数据验证单月展示、多月零值保留、空值断点及两种模式悬浮费用率一致。

### 单月费用构成图

- 新断言复现单月仍展示柱状图。独立复核发现单类图下表格与二级科目不一致，改用明细单元格断言复现后修复。前端 vitest run src/features/expense --maxWorkers=2 通过 15 项。npm run build 成功，保留分包大小提示。
- 本机 node .runtime/check-legend.mjs 使用合成数据检查矩形树图、科目清单、负值和零值，确认点击小方块能返回对应科目。未在真实账套上验证本轮展示变更。

### 单月构成图配色

- 复用总览橙灰色，按正值图块大小分配不同底色，负数保留红色。前端 vitest run src/features/expense --maxWorkers=2 通过 15 项，npm run build 成功并提示分包体积较大。调整清单表头盒模型后再运行 node .runtime/check-legend.mjs，合成数据验证同金额相邻块、文字对比、清单及色条对应和点击下钻。独立复核未发现口径变化。

### 2026-12-22 费用专项月度构成与人效

- 先复现单月堆叠、全年只显示一个月、项目未拆分、月度金额排序无效、重置残留专项及人员表缺失。独立评审发现仅有人数时行缺失和人数来源版本未返回，补测试并修复。
- frontend 下运行 node node_modules/vitest/vitest.mjs run src/features/expense/ --maxWorkers=2，3 文件 20 项通过。npm run build 成功，保留大包提示。无头 Chrome 使用合成数据验证单月负值点击、滚动至第 67 项、12 月堆积及 45 个长图例限制两行。
- mvn -o -f backend/pom.xml -Dtest=AnalyticsHttpIntegrationTest test 在 PostgreSQL 测试库通过 86 项。ImportHttpIntegrationTest 和 WorkflowHttpIntegrationTest 分别通过 78 和 56 项。FoundationHttpIntegrationTest 默认连接 5432 失败，显式指定 FTS_TEST_DB_URL 指向 55432 的 fts_test 后重跑 26 项通过。补充人数来源和缺薪酬行后重跑人效、排序两项通过。
- 本地独立打包并重启 API，通过固定模板导入 2025-12 四家公司汇总人数，均匹配薪酬。实测 27 组供应商金额双向排序及 17 组游戏项目当月金额与父科目一致。其他月份及部门级人数未提供。源表、导入附件和截图均未入库到 Git。

### 2026-12-22 成本性态双柱
先验证默认分组图缺失及下方组内占比缺失，独立评审后统一表格、明细和导出范围。原测试只检查最后一个请求，新增两次按性态查询后改为校验主请求和两个子查询的筛选及版本。frontend 执行 node node_modules/vitest/vitest.mjs run src/features/expense/ --maxWorkers=2，21 项通过。npm run build 成功，有大包提示。无头 Chrome 合成数据检查双柱、图例筛选和点击定位。本地接口逐月核对 2025 年两组各 12 个月金额及占比。导出使用既有导出组件，未实际下载文件。

### 2026-12-22 常用科目对照与投资利润分项
在 frontend 执行 node node_modules/vitest/vitest.mjs run InvestmentChart.test RevenueMetricCards.test ExpenseWorkspace.test MasterPage.test PrototypePage.test --maxWorkers=2，5 个文件 24 项通过。初测缺少对照组件，后修正同名标签的断言。独立评审发现合计缺失会遮蔽已披露分项，新增测试确认失败并修复，单跑 InvestmentChart.test 三项通过。npm run build 成功，有大包提示。无头 Chrome 合成数据验证四个资产标签、损益图例、对照抽屉。原表仅做本地只读核对，存在未匹配和多科目记录。常用编码仅作展示参考，未按公司发布主数据，未改动原分组和财务计算。
合入主干 0bc125c 后保留顶部图例与统一字体。frontend 执行 node node_modules/vitest/vitest.mjs run InvestmentChart.test RevenueMetricCards.test src/features/expense/ MasterPage.test PrototypePage.test --maxWorkers=2，8 文件 34 项通过。npm run build 通过，仍有大包提示。Chrome 再次验证投资图轴标签与科目对照抽屉。

### 2026-12-22 成本性态合计占比与图表工具栏
先复现接口缺少 pairedMonthly，补齐合成样例科目编码后用 PostgreSQL fts_test 执行 mvn -o -f backend/pom.xml -Dtest=AnalyticsHttpIntegrationTest test，87 项通过。独立复核发现双柱共用系列顺序，已先复现再按每柱顺序取行。前端初测发现切换待应用维度后不能选排序，已改为跟随草稿维度，并修正用例类型。frontend 下 node node_modules/vitest/vitest.mjs run src/features/expense/ PrototypePage.test RevenueHierarchy.test RevenueCardAnalysis.test --maxWorkers=2 通过 56 项，npm run build 成功，仍提示大包。无头 Chrome 合成图检查百分比标签和工具栏布局，限定指标按钮后核验排序位于其左侧并对齐。重启本机开发接口，用 12 个月本地数据按币种单位逐月复核两类金额、分项占比、合计和升降序。仅本地验证，固定业务排名未改，未发布测试服。

### 2026-12-22 专项指标、收入排序与费用率
专项合计先复现包含其他科目，费用率差值原为空。明细改核对 total，差值改按 BigDecimal 比较以兼容末尾零。隔离 PostgreSQL fts_test 执行 mvn -o -f backend/pom.xml -Dtest=AnalyticsHttpIntegrationTest test 通过 88 项。前端先复现性态过滤、排序选项和百分点缺失，修正旧单指标恢复及缓存命中断言。frontend 下 node node_modules/vitest/vitest.mjs run src/features/expense/ AnalyticsWorkspace.test RevenueHierarchy.test RevenueCardAnalysis.test --maxWorkers=2 通过 71 项，npm run build 成功，有大包提示。独立复核后补充维度待确认排序提示。两期各自完整但账簿改变时尚无专门提示。本地只读核对专项卡片、性态、费用率差值和项目同码行数。补充资料未写入系统，未部署到测试服。

### 2026-12-22 版本站内信与飞书
先复现表、入口与通知脚本缺失。隔离 PostgreSQL 上 mvn -o -f backend/pom.xml -Dtest=FoundationHttpIntegrationTest test 通过 27 项。前端 Vitest 的 AppShell、BusinessNavigation、SettingsNavigation、ModuleMonthlyNavigation、TaxWorkspace、FinancialModule、WorkspaceNavigation 通过 55 项，修改空闲刷新行为后 AppShell 9 项再次通过，npm run build 通过并有大包提示。本机 API 迁移后登录只读检查公告列表通过。独立评审后增加端口和镜像核对。Python unittest discover 分别运行 test_deploy_test.py 和 test_feishu.py，6 + 4 项通过，模拟发布、去重、失败处理和内外群隔离。本机无 Docker，未执行真实发布，无群机器人地址，未实发。

补充复核发现单群失败后重试会漏发。V008 保存两组确认时间及首次对外文案。先复现缺少分群状态函数，FoundationHttpIntegrationTest 复跑 28 项通过。补充自建应用群名核对后，test_feishu.py 5 项、test_deploy_test.py 6 项通过。未借用其他应用凭据。实际群发送与 Docker 编排尚未验证。

### 内群更新监测
Python unittest discover 分别执行 test_deploy_test.py、test_watch_updates.py、test_feishu.py，先复现外群历史待发记录误发、监测模块缺失和时间戳误报，修复后 6 + 3 + 5 项通过。实际内网首次读取 GitLab master、测试服健康及页面成功。Docker 构建未验证，登录用户轮询可能错过离线期间的中间版本，尚未观察实际换版。
手动启动 FTS-ReleaseWatch 返回 0，两个来源状态均为 ok。核验安装的两个 Python 文件与工作区一致。使用当前用户加密配置验证群名后发送一条内群联调消息，飞书接口返回成功。未触发外群或真实发布。

### 双仓合并前回归
GitHub 开发分支与主干同点，GitLab 开发分支落后 master 一个合并提交。git fetch 后核对 GitLab 主干与共同基点文件树一致。Maven 首次受沙箱网络限制无法连接 PostgreSQL，在本机隔离 fts_test 重跑 mvn -o -f backend/pom.xml -Dtest=FoundationHttpIntegrationTest,AnalyticsHttpIntegrationTest test 全部 116 项通过。frontend 下 Vitest 覆盖应用导航、费用、收入、税务和月度发布等 15 个文件，114 项通过。npm run format:check 初次提示 analyticsTypes.ts 换行格式，Prettier 统一后 Git 文件哈希不变，复测通过。npm run build 成功，仍有大包提示。通知相关 Python 测试 14 项通过。未部署测试服。

### 事件触发的内群通知
先复现受限环境目标配置未识别和未设模式时测试服成功后漏发。Python unittest discover 分别运行 test_feishu.py、test_deploy_test.py，各 6 项通过。GitLab 首次通知作业因执行器拉取镜像超时失败，改用 hk-docker 后受保护主干 push 对应作业 543270 成功。独立静态复核未发现阻断问题。已核实本机 FTS-ReleaseWatch 计划任务移除。测试服仅验证脚本模拟流程，未在实际服务器执行部署。
后续通过历史对话恢复已核实的测试机指纹，校验主机后确认实际部署为独立 fts-test 项目。先复现事件监听模块缺失，test_release_events.py 3 项通过，覆盖版本一致、重试、去重和未就绪。独立复核后在真实测试服初始化现有版本基线，验证 systemd 服务 enabled、running、无重启，健康检查 UP。同版本跳过，服务凭据联调消息获飞书成功回执。未替换业务镜像，真实换版事件待下次发布验证。

### 版本通知摘要和群切换
新增用例先复现缺少摘要、合并正文过滤、推送范围提取、版本基线与失败重试。独立复核后收紧标题和显式说明的选取范围，补上多提交读取及历史版本去重。Python unittest discover 分别运行 test_feishu.py、test_release_events.py、test_deploy_test.py，10、7、6 项通过。frontend 下 npm run build 成功，校验公开更新文件与构建产物哈希一致，仍有大包提示。三个来源已改用用户指定的新内部测试群。独立服务已记录现有版本基线，核验群名和群号后联调成功，未更换业务容器。

### 附加内群仅接收实际更新
使用临时 Git 仓库和模拟飞书接口复现缺少附加群、空提交误发和回滚漏报。独立复核后补测配置混合提交、Git 历史不可用和 GitLab 过期重试。python -m unittest discover -s scripts/tests -p 分别指定 test_feishu.py、test_release_events.py、test_deploy_test.py、test_watch_updates.py，18、9、6、3 项通过。已只读核对机器人在群、内部群状态和测试服版本基线。未发送真实联调消息。实际送达留待下一次符合条件的更新确认。

### PMO产品组仅接收测试服更新
将主干通知改为统一使用「游族财税FTS」名称，仓库通知保留主群单一路由，测试服新版本才调用 PMO产品组。补测仓库推送、GitLab 重试、配置变更和测试服消息的收件人及品牌文案，test_feishu.py 18 项、test_release_events.py 9 项通过。未向 PMO产品组发送本次配置消息。

### 2026-12-22 Ant Design 组件统一
将版本站内信列表改用 Ant Design List、Space、Flex 和 Typography，保留完整更新正文，补充未读态、悬停态和可访问的未读标识。扩展工作区 ConfigProvider 主题令牌，统一按钮、卡片、抽屉、输入框、下拉框、分页和标签的圆角、间距、焦点态与选中态。`pnpm typecheck`、`pnpm exec vitest run src/app/AppShell.test.tsx --maxWorkers=1`（9 项）、`pnpm build` 和 `pnpm format:check` 通过。全仓测试另有既有 `DatasetModule.test.tsx` 关键词搜索用例失败，未归因于本次 UI 改动。

指标卡操作和费用图例统一使用 Ant Design Button，保留指标来源、构成筛选、Ctrl／⌘ 多选和键盘状态。`pnpm exec vitest run src/features/expense/ExpenseCharts.test.tsx src/features/expense/ExpenseWorkspace.test.tsx --maxWorkers=1` 通过 2 文件 19 项，类型检查、格式检查和构建继续通过。

工作区账号菜单改用 `DownOutlined`，退出登录处理中禁用菜单项。顶部栏高度、站内信图标和分页间距改用工作区 CSS 令牌和类名。AppShell 测试 9 项通过。

登录错误提示、会话加载／错误状态和数据集切换提示移除内联布局样式，改用工作区类名。`pnpm exec vitest run src/features/auth/Auth.test.tsx src/features/datasets/DatasetModule.test.tsx --maxWorkers=1` 通过 2 文件 9 项。

启动 Vite 本地预览后在浏览器中检查登录页布局、橙色主按钮、输入框图标和错误控制台，页面无控制台错误。工作区业务页需要认证会话，本轮未在浏览器中登录验证。

分析页排序工具栏改用 Ant Design Flex，排序依据与方向控件统一使用类名和主题宽度。发布快照、数据未就绪和收入覆盖提示移除内联间距。`pnpm exec vitest run src/features/analytics/AnalyticsWorkspace.test.tsx src/features/analytics/RevenueMetricCards.test.tsx --maxWorkers=1` 通过 2 文件 22 项。

导入向导的返回链接、告警、模板摘要、上传提示和模板说明改用 Ant Design Flex 与工作区类名，保留原有上传校验、模板下载和说明内容。`pnpm exec vitest run src/features/imports/ImportWizard.test.tsx src/features/imports/ImportList.test.tsx src/features/imports/ImportDetail.test.tsx --maxWorkers=1` 通过 3 文件 31 项。`pnpm format:check`、`pnpm typecheck` 和 `pnpm build` 通过，构建仍提示 antd-charts 分包较大。导入向导业务页本轮未在浏览器中登录操作，仅完成组件测试和生产构建验证。

数据明细页统一复用 `PageHeader`，让收入页与其他数据集保持相同的标题、版本说明和刷新操作布局，并删除重复的专用标题样式。`pnpm exec vitest run src/features/datasets/DataBrowser.test.tsx src/features/datasets/DatasetModule.test.tsx --maxWorkers=1` 通过 2 文件 17 项。`pnpm format:check`、`pnpm typecheck` 和 `git diff --check` 通过。

会计科目对照搜索改用 Ant Design `Flex` 工具行，补充当前筛选结果数量并移除输入框内联布局样式。`pnpm exec vitest run src/features/investment/InvestmentChart.test.tsx --maxWorkers=1` 通过 3 项，`pnpm format:check` 和 `pnpm typecheck` 通过。

`PMO产品组` 仅用于测试服更新通知。GitHub Actions 工作流不读取附加群密钥，GitLab 通知任务会清除附加群变量后再发送代码仓库更新。测试服通知服务保留附加群配置，未发送联调消息。

主数据管理流继续按 Ant Design 统一交互。筛选增加一键重置，列表分页显示总量，科目层级树改用 `Pagination`，编辑弹窗和规则弹窗移除内联布局样式并补充窄屏规则。`pnpm exec vitest run src/features/master/MasterPage.test.tsx src/features/master/MasterEditor.test.tsx src/features/master/RuleEditor.test.tsx --maxWorkers=1` 通过 3 个文件 11 项。`pnpm format:check`、`pnpm typecheck`、`pnpm build` 通过，构建仍提示 antd-charts 分包较大。

模块页标题和筛选布局统一。收入、费用、投资的分析页与数据明细页使用同一模块级标题，费用和投资筛选改为 Ant Design 风格的面板，桌面宽度保持查询控件同一行，窄屏保留横向滚动或换行。导入记录分页补充总量显示并移除局部内联布局样式。`pnpm exec vitest run src/features/imports/ImportList.test.tsx src/features/datasets/DataBrowser.test.tsx --maxWorkers=1` 通过 2 个文件 14 项。`pnpm format:check`、`pnpm typecheck`、`pnpm build` 通过，构建仍提示 antd-charts 分包较大。未发送飞书通知。

个人视图下拉框、数据版本告警和字段检索框移除内联布局样式，统一复用工作区类名。`pnpm exec vitest run src/features/datasets/DataBrowser.test.tsx src/features/views/SavedViews.test.tsx --maxWorkers=1` 通过 2 个文件 17 项，格式、类型和差异检查通过。未发送飞书通知。

### 2026-12-24 全模块标题与后台布局统一
移除各模块页面顶部不一致的英文眉标题，统一由中文模块标题承载页面层级，覆盖导入、导出、模板、数据管理、主数据、月度发布、税务、专题工作区和权限审计等页面。用户管理成功提示、用户编辑提示和双栏表单、审计记录区改用工作区 CSS 类名，避免内联间距造成页面高度和对齐差异。`pnpm exec vitest run src/features/admin/AdminWorkspace.test.tsx --maxWorkers=1` 通过 1 个文件 4 项，`pnpm format:check`、`pnpm typecheck`、`pnpm build` 通过，构建仍提示 antd-charts 分包较大。未发送飞书通知，未推送远程分支。

数据管理、导出历史和明细筛选继续移除非数据驱动的内联布局样式，统一使用工作区类名。数据管理筛选器宽度、成功提示、导出状态下拉、字段选择弹层和待生效提示在不同页面共享同一间距规则。`pnpm exec vitest run src/features/datasets/DataBrowser.test.tsx src/features/admin/AdminWorkspace.test.tsx --maxWorkers=1 --testTimeout=5000` 通过 2 个文件 15 项，`pnpm format:check`、`pnpm typecheck`、`pnpm build` 通过，构建仍提示 antd-charts 分包较大。未发送飞书通知，未推送远程分支。

导入详情页的成功、校验、失败和下载限制提示统一使用同一间距类名，处理状态内的阻断提示、说明文字和下方标签页也移除内联布局样式。`pnpm exec vitest run src/features/imports/ImportDetail.test.tsx src/features/imports/ImportList.test.tsx --maxWorkers=1 --testTimeout=5000` 通过 2 个文件 23 项，`pnpm format:check`、`pnpm typecheck`、`pnpm build` 通过，构建仍提示 antd-charts 分包较大。未发送飞书通知，未推送远程分支。

月度发布页、发布详情抽屉和数据版本抽屉继续移除内联间距，统一清单、规则、历史明细、恢复理由和快照跳转区域的布局类名。`pnpm exec vitest run src/features/releases/ReleaseWorkspace.test.tsx src/features/versions/DataManagement.test.tsx --maxWorkers=1 --testTimeout=5000` 通过 2 个文件 9 项，`pnpm format:check`、`pnpm typecheck`、`pnpm build` 通过，构建仍提示 antd-charts 分包较大。未发送飞书通知，未推送远程分支。

来源抽屉和专题原型页继续统一中文标题、内容块间距、搜索工具行和待确认标签位置，移除不必要的英文来源眉标题和内联布局。`pnpm exec vitest run src/features/prototypes/PrototypePage.test.tsx src/features/datasets/DataBrowser.test.tsx --maxWorkers=1 --testTimeout=5000` 通过 2 个文件 18 项，`pnpm format:check`、`pnpm typecheck`、`pnpm build` 通过，构建仍提示 antd-charts 分包较大。未发送飞书通知，未推送远程分支。

统一 `PageHeader` 的共用布局，标题区域支持长标题换行、右侧操作按钮换行和窄屏堆叠，减少模块标题与查询操作的挤压错位。`pnpm format:check`、`pnpm typecheck`、`pnpm build` 通过，构建仍提示 antd-charts 分包较大。未发送飞书通知，未推送远程分支。

导入预览表的筛选下拉、覆盖标记和内容换行改用共享类名，进一步消除明细工具栏的局部内联布局差异。`pnpm exec vitest run src/features/imports/ImportDetail.test.tsx src/features/imports/ImportList.test.tsx --maxWorkers=1 --testTimeout=5000` 通过 2 个文件 23 项，`pnpm format:check`、`pnpm typecheck`、`pnpm build` 通过，构建仍提示 antd-charts 分包较大。未发送飞书通知，未推送远程分支。

费用筛选范围说明改用 Ant Design `Button` 与图标，保留原有提示内容和可访问标签，避免原生按钮在主题、焦点态和尺寸上与查询区不一致。`pnpm exec vitest run src/features/expense/ExpenseWorkspace.test.tsx --maxWorkers=1 --testTimeout=5000` 通过 1 个文件 12 项，`pnpm format:check`、`pnpm typecheck`、`pnpm build` 通过，构建仍提示 antd-charts 分包较大。未发送飞书通知，未推送远程分支。

抽出共享财务模块标题映射，收入、费用、投资在分析页、数据明细页和无效下钻错误页复用同一标题，消除错误状态显示泛化“财务分析”的不一致。`pnpm exec vitest run src/features/analytics/FinancialModule.test.tsx src/features/analytics/AnalyticsWorkspace.test.tsx src/features/datasets/DataBrowser.test.tsx --maxWorkers=1 --testTimeout=5000` 通过 3 个文件 48 项，`pnpm format:check`、`pnpm typecheck`、`pnpm build` 通过，构建仍提示 antd-charts 分包较大。未发送飞书通知，未推送远程分支。

### 2026-12-24 UI 回归拆分验证
全量 `pnpm test --run --maxWorkers=2` 在约 3 分钟内只有 Node ExperimentalWarning，没有测试汇总，已停止，未将其计为通过。改按模块拆分验证，导航、设置和基础组件 9 个文件 37 项通过；数据集与费用 8 个文件 50 项通过；导入、投资和主数据 10 个文件 55 项通过；认证、专题、发布、版本和个人视图 8 个文件 73 项通过。分析模块核心测试此前单独通过 48 项，分析全文件合并批次在 5 分钟内无汇总后停止。格式、类型和生产构建均通过，构建仍提示 antd-charts 分包较大。

图表卡片、收入构成图例和投资项目卡片中的自定义按钮补齐 `type="button"`，避免这些点击交互在表单上下文中触发意外提交。`pnpm exec vitest run src/features/expense/ExpenseCharts.test.tsx src/features/expense/ExpenseWorkspace.test.tsx src/features/analytics/RevenueComposition.test.tsx src/features/investment/InvestmentChart.test.tsx --maxWorkers=1 --testTimeout=5000` 通过 4 个文件 24 项，`pnpm format:check`、`pnpm typecheck`、`pnpm build` 通过，构建仍提示 antd-charts 分包较大。

最终标题与筛选回归：`pnpm exec vitest run src/features/analytics/FinancialModule.test.tsx src/features/datasets/DataBrowser.test.tsx --maxWorkers=2 --reporter=dot` 通过 2 个文件 27 项。`pnpm format:check`、`pnpm typecheck`、`pnpm build` 通过，测试输出仍包含 Ant Design 已弃用 API 的既有警告，构建仍提示 antd-charts 分包较大。全量分析测试批次在无汇总输出时停止，未将其计为通过。未发送飞书通知，未推送远程分支。

补齐 Ant Design 当前 API：站内信抽屉改用 `size`，分析结果表的项目展开图标迁移到 `components.ExpandIcon`，纵向 `Space` 改用 `orientation`。`pnpm exec vitest run src/features/analytics/AnalysisMetrics.test.tsx src/features/analytics/AnalyticsDrilldown.test.tsx src/app/AppShell.test.tsx --maxWorkers=2 --reporter=dot` 通过 3 个文件 19 项，格式和类型检查通过，测试仅剩 Ant Design `List` 的下一大版本弃用提示。

上述修复后的 `pnpm build` 再次通过，仍保留 antd-charts 分包大于 500 kB 的非阻断提示。

### 2026-12-24 FTS 提需飞书表格
先复现提需事件解析模块缺失，新增测试覆盖标签工单解析、默认字段、机器人和非文本事件过滤、未知消息时间保留、Bitable 字段映射、稳定 client token 去重、监听回调和会话白名单。`python -m unittest discover -s scripts/tests -p 'test_feishu_requirements.py' -v` 通过 11 项，两个新增脚本 `py_compile` 通过，`git diff --check` 通过。全套 Python 测试中与本变更无关的既有环境问题仍存在，临时 Git 仓库初始化被沙箱权限拒绝，迁移测试缺少 `openpyxl`。

新增 `scripts/feishu_requirements.py`、`scripts/feishu_requirements_listener.py` 和 `docs/feishu-requirements.md`。监听器使用 PM Agent 长连接，按工单 ID 通过稳定 client token 幂等写入多维表格，并补充提需人、处理人、状态和处理结果字段。当前 PM Agent 尚未开通创建或编辑多维表格所需权限，因此没有创建远端表格，也没有发送或写入真实工单。开通 Bitable 编辑权限和 `im.message.receive_v1` 后，运行 `--setup-only` 初始化表格，再启动监听器即可。
