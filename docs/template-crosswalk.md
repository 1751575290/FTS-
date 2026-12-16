# 原始工作簿到固定模板的逐列映射

结构清单版本 `legacy-v1`，由六份私有原件的完整工作表/列清点形成。此文档保留表头及列位置，不保留原始数据行、财务金额、联系人或实体名称。原件及转换后的全部内容只写入 Git 目录外的本地私有目录。

## 工作簿角色和覆盖

| role | 私有来源文件名 | 工作表数 | 处理 |
| --- | --- | --- | --- |
| expense | 费用管理.xlsx | 1 | 29字段明细与总计证据 |
| revenue_cost | 收入、成本、毛利率管理.xlsx | 16 | 第6页23字段明细；其余披露、映射及透视全部保留为证据 |
| account_chart | 会计科目20261206.xls | 1 | 9字段参考集；五级编码 |
| investment_detail | 投资明细_2026-12-15.xlsx | 3 | 持仓、两期间组、月度损益、月度余额分别落候选数据集 |
| fund_overview | 基金总览_2026-12-15.xlsx | 1 | 28物理列，基金主数据/持仓锚点与子项目分离 |
| fund_external | 基金对外投资列表_全部13只_2026-12-15.xlsx | 13 | 每页固定列映射，项目/轮次/估值/小计分离 |

工作表序号按原件排列、从 1 开始。私有基金名不写入仓库；每页用不同表头签名防止静默串页。内容签名相同的基金页仍需用户为页序配置确切 `fundId`，不能按名称做模糊匹配。

## 行、重复字段和汇总的规则

1. 严格按位置核对完整表头；声明的全部 `headerRows` 必须存在且组合签名通过后才发出事实。在首个数据行和页末都完成缺行检查，只有部分表头的空页也会阻断。未知工作表或有内容的额外列保留证据并阻断。合法空表头也具有独立列键。物理宽度中仅有格式但没有值的列仍记入覆盖报告。
2. 费用 54,600 行及收入成本 17,519 行为候选明细。收入页物理 X/Y 两列无值，仍保留覆盖位置。费用最后金额总计不新增事实。缺期间但有公司/科目等身份的费用行仍保留为候选事实，并报告期间缺失，不能伪装成小计。会计科目名称可以重名，编码不能重名。
3. 投资持仓 `L:P` 与 `Q:U` 是两个不同原始期间组；相同“月份/现金/净资产/收入/利润”按 `financial1*` / `financial2*` 分开。组内年份独立配置，文件名 2026 不能覆盖表头或数据内的 2025。派生分期财务按指标分别记录币种，现金固定 CNY，净资产/收入/净利润的币种必须逐指标明确，零也需要币种。
4. 月度损益、余额的 E/K“方向”分别为 openingDirection/closingDirection。允许负数和汇总科目。编码与显示路径不一致时保留两者并阻断。
5. 基金总览按基金名称锚点发出一次主数据和持仓；父块金额不复制到项目子行。R/S 的跨列标题不合并成一个值，S 列项目名称按物理位置独立记录。X:Z 的融资组分别保留时间/阶段/投后估值。
6. 外投页第7、9、10、11页存在 Round 列。项目合并范围内，仅描述性项目身份可以关联到后续轮次，金额从本行读取。确认为小计的行留作 reconciliation；项目锚点或已关联续行若有财务值但缺投资日期和轮次名称，保留不完整轮次候选及金额，并报告阻断问题 `INCOMPLETE_ROUND_IDENTITY`。重复表头留作 HEADER。孤立续行阻断，不向前猜项目。
7. 第7/9页多轮结构的项目锚点不携带首轮金额。小计不提升为新增项目金额或估值事实。项目、轮次、估值三个数据集不得直接 union 求和。
8. 补充披露、旧透视表、排名、拆分计算、映射说明页全部原样取证。运行时不能把旧透视缓存当事实，不能执行工作簿公式、SQL 或自由表达式。
9. 数值 `2025.1` 不能猜为一月或十月，需明确期间；`YYYY-MM`、`YYYY.MM` 的两位月及 `YYYYMM` 可确定转换。表头明确的快照日期与上下文冲突时保留表头日期并阻断。
10. Excel 错误值保留证据。必填或金额字段发出 ERROR，选填映射字段发出 WARNING，规范化值为空；不能把 `#N/A` 当作第三方或有效科目。
11. 十进制值必须有限；展开前检查系数精度不超过 38 位、小数位不超过 18 位、展开整数位不超过 38 位。超限 `DECIMAL_LIMIT` 阻断，原值留证、投影为空，不舍入或截断。
12. 超过 32,767 个 UTF-16 单元的文本触发 `UNSUPPORTED_CELL_OUTPUT`。完整 JSONL 与分块证据保留，标准 XLSX 数据单元格留空并附批注；该批次不能正式使用，不能把截断内容当作原值。

## 逐列 crosswalk

目标中的 `evidence` 表示独立的原始列键；所有列首先进入证据，再按明确规则进入下列候选字段。表中“来源字段”包含原始公式/手工结果，其来源方式由证据单元格的 `formula` 与 `cachedValue` 区分。

### account_chart / 工作表 1

表头行：1。原始行类型规则：`facts`。

| 原始列 | 原表头（重复/空白均独立） | 来源字段键 | 目标数据集 / 分类 |
| --- | --- | --- | --- |
| 1 | 科目编码 | `accountCode` | account_chart / 来源字段 |
| 2 | 科目名称 | `accountName` | account_chart / 来源字段 |
| 3 | 科目显示名称 | `accountDisplayName` | account_chart / 来源字段 |
| 4 | 科目类型 | `accountType` | account_chart / 来源字段 |
| 5 | 现金分类 | `cashCategory` | account_chart / 来源字段 |
| 6 | 科目方向 | `balanceDirection` | account_chart / 来源字段 |
| 7 | 辅助核算 | `auxiliaryAccounting` | account_chart / 来源字段 |
| 8 | 末级标志 | `leafFlag` | account_chart / 来源字段 |
| 9 | 预算项目编码 | `budgetItemCode` | account_chart / 来源字段 |

### expense / 工作表 1

表头行：1。原始行类型规则：`facts`。

| 原始列 | 原表头（重复/空白均独立） | 来源字段键 | 目标数据集 / 分类 |
| --- | --- | --- | --- |
| 1 | 年月 | `period` | expense / 来源字段 |
| 2 | 财务组织编码 | `companyId` | expense / 来源字段 |
| 3 | 财务组织名称 | `companyName` | expense / 来源字段 |
| 4 | 科目编码 | `accountCode` | expense / 来源字段 |
| 5 | 科目显示名称 | `accountName` | expense / 来源字段 |
| 6 | 预算项目编码 | `budgetItemCode` | expense / 来源字段 |
| 7 | 预算项目名称 | `budgetItemName` | expense / 来源字段 |
| 8 | 部门编码 | `departmentId` | expense / 来源字段 |
| 9 | 部门名称 | `departmentName` | expense / 来源字段 |
| 10 | 预算组织编码 | `budgetOrganizationCode` | expense / 来源字段 |
| 11 | 预算组织名称 | `budgetOrganizationName` | expense / 来源字段 |
| 12 | 是否工作室 | `studioFlag` | expense / 来源字段 |
| 13 | 项目编码 | `projectId` | expense / 来源字段 |
| 14 | 项目名称 | `projectName` | expense / 来源字段 |
| 15 | 专项项目编码 | `specialProjectCode` | expense / 来源字段 |
| 16 | 专项项目名称 | `specialProjectName` | expense / 来源字段 |
| 17 | 重分类类型 | `reclassificationType` | expense / 来源字段 |
| 18 | 客商编码 | `counterpartyId` | expense / 来源字段 |
| 19 | 客商名称 | `counterpartyName` | expense / 来源字段 |
| 20 | 客商属性 | `counterpartyAttribute` | expense / 来源字段 |
| 21 | 是否合并范围内 | `consolidationScope` | expense / 来源字段 |
| 22 | 一级科目 | `accountLevel1` | expense / 来源字段 |
| 23 | 专项名称 | `specialName` | expense / 来源字段 |
| 24 | 主营成本类型 | `mainCostType` | expense / 来源字段 |
| 25 | 币种 | `currency` | expense / 来源字段 |
| 26 | 12月平均汇率 | `fxRate` | expense / 来源字段 |
| 27 | 缩小金额-原币 | `originalAmount` | expense / 来源字段 |
| 28 | 缩小金额-本位币 | `amount` | expense / 来源字段 |
| 29 | 成本性态 | `costBehavior` | expense / 来源字段 |

### fund_external / 工作表 1

表头行：1。原始行类型规则：`PROJECT_ROUND_AND_RECONCILIATION`。

| 原始列 | 原表头（重复/空白均独立） | 来源字段键 | 目标数据集 / 分类 |
| --- | --- | --- | --- |
| 1 |  | `fundNarrative` | fund_project, fund_round, fund_valuation / 来源字段 |
| 2 |  | `sourceSequence` | fund_project, fund_round, fund_valuation / 来源字段 |
| 3 | 被投企业简称 | `projectName` | fund_project, fund_round, fund_valuation / 来源字段 |
| 4 | 行业领域 | `industry` | fund_project, fund_round, fund_valuation / 来源字段 |
| 5 | Action | `action` | fund_project, fund_round, fund_valuation / 来源字段 |
| 6 | 状态 | `statusText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 7 | Inv. Date | `investmentDateText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 8 | Costing<br> （万元）  | `investmentCost` | fund_project, fund_round, fund_valuation / 来源字段 |
| 9 | 首次投资估值<br> （万元） | `initialValuation` | fund_project, fund_round, fund_valuation / 来源字段 |
| 10 | 最新估值<br> （万元） | `latestValuation` | fund_project, fund_round, fund_valuation / 来源字段 |
| 11 | 最新持股比例 | `ownershipText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 12 | 最新所持股权价值（万元） | `heldValue` | fund_project, fund_round, fund_valuation / 来源字段 |
| 13 | 增值率 | `appreciationRate` | fund_project, fund_round, fund_valuation / 来源字段 |
| 14 | 公司简介 | `companyDescription` | fund_project, fund_round, fund_valuation / 来源字段 |
| 15 | 最新情况 | `latestUpdate` | fund_project, fund_round, fund_valuation / 来源字段 |

### fund_external / 工作表 2

表头行：1。原始行类型规则：`PROJECT_ROUND_AND_RECONCILIATION`。

| 原始列 | 原表头（重复/空白均独立） | 来源字段键 | 目标数据集 / 分类 |
| --- | --- | --- | --- |
| 1 |  | `fundNarrative` | fund_project, fund_round, fund_valuation / 来源字段 |
| 2 |  | `sourceSequence` | fund_project, fund_round, fund_valuation / 来源字段 |
| 3 | 被投企业简称 | `projectName` | fund_project, fund_round, fund_valuation / 来源字段 |
| 4 | 行业领域 | `industry` | fund_project, fund_round, fund_valuation / 来源字段 |
| 5 | Action | `action` | fund_project, fund_round, fund_valuation / 来源字段 |
| 6 | 状态 | `statusText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 7 | Inv. Date | `investmentDateText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 8 | Costing<br> （万元） | `investmentCost` | fund_project, fund_round, fund_valuation / 来源字段 |
| 9 | 首次投资估值<br> （万元） | `initialValuation` | fund_project, fund_round, fund_valuation / 来源字段 |
| 10 | 最新估值<br> （万元） | `latestValuation` | fund_project, fund_round, fund_valuation / 来源字段 |
| 11 | 最新持股比例 | `ownershipText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 12 | 最新所持股权价值（万元） | `heldValue` | fund_project, fund_round, fund_valuation / 来源字段 |
| 13 | 已退出金额 | `realizedAmount` | fund_project, fund_round, fund_valuation / 来源字段 |
| 14 | 回报倍数 | `returnMultiple` | fund_project, fund_round, fund_valuation / 来源字段 |
| 15 | 公司简介 | `companyDescription` | fund_project, fund_round, fund_valuation / 来源字段 |
| 16 | 最新情况 | `latestUpdate` | fund_project, fund_round, fund_valuation / 来源字段 |

### fund_external / 工作表 3

表头行：1。原始行类型规则：`PROJECT_ROUND_AND_RECONCILIATION`。

| 原始列 | 原表头（重复/空白均独立） | 来源字段键 | 目标数据集 / 分类 |
| --- | --- | --- | --- |
| 1 |  | `fundNarrative` | fund_project, fund_round, fund_valuation / 来源字段 |
| 2 |  | `sourceSequence` | fund_project, fund_round, fund_valuation / 来源字段 |
| 3 | 被投企业简称 | `projectName` | fund_project, fund_round, fund_valuation / 来源字段 |
| 4 | 行业领域 | `industry` | fund_project, fund_round, fund_valuation / 来源字段 |
| 5 | Action | `action` | fund_project, fund_round, fund_valuation / 来源字段 |
| 6 | 状态 | `statusText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 7 | Inv. Date | `investmentDateText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 8 | Costing<br> （万元） | `investmentCost` | fund_project, fund_round, fund_valuation / 来源字段 |
| 9 | 首次投资估值<br> （万元） | `initialValuation` | fund_project, fund_round, fund_valuation / 来源字段 |
| 10 | 最新估值<br> （万元） | `latestValuation` | fund_project, fund_round, fund_valuation / 来源字段 |
| 11 | 最新持股比例 | `ownershipText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 12 | 最新所持股权价值（万元） | `heldValue` | fund_project, fund_round, fund_valuation / 来源字段 |
| 13 | 分红 | `distributionAmount` | fund_project, fund_round, fund_valuation / 来源字段 |
| 14 | 回报倍数 | `returnMultiple` | fund_project, fund_round, fund_valuation / 来源字段 |
| 15 | 公司简介 | `companyDescription` | fund_project, fund_round, fund_valuation / 来源字段 |
| 16 | 最新情况 | `latestUpdate` | fund_project, fund_round, fund_valuation / 来源字段 |
| 17 |  | `sourceC17` | fund_project, fund_round, fund_valuation / 来源字段 |
| 18 |  | `sourceC18` | fund_project, fund_round, fund_valuation / 来源字段 |

### fund_external / 工作表 4

表头行：1。原始行类型规则：`PROJECT_ROUND_AND_RECONCILIATION`。

| 原始列 | 原表头（重复/空白均独立） | 来源字段键 | 目标数据集 / 分类 |
| --- | --- | --- | --- |
| 1 |  | `fundNarrative` | fund_project, fund_round, fund_valuation / 来源字段 |
| 2 |  | `sourceSequence` | fund_project, fund_round, fund_valuation / 来源字段 |
| 3 | 被投企业简称 | `projectName` | fund_project, fund_round, fund_valuation / 来源字段 |
| 4 | 行业领域 | `industry` | fund_project, fund_round, fund_valuation / 来源字段 |
| 5 | Action | `action` | fund_project, fund_round, fund_valuation / 来源字段 |
| 6 | 状态 | `statusText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 7 | Inv. Date | `investmentDateText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 8 | Costing<br> （万元） | `investmentCost` | fund_project, fund_round, fund_valuation / 来源字段 |
| 9 | 首次投资估值<br> （万元） | `initialValuation` | fund_project, fund_round, fund_valuation / 来源字段 |
| 10 | 最新估值<br> （万元） | `latestValuation` | fund_project, fund_round, fund_valuation / 来源字段 |
| 11 | 最新持股比例 | `ownershipText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 12 | 最新所持股权价值（万元） | `heldValue` | fund_project, fund_round, fund_valuation / 来源字段 |
| 13 | 回报倍数 | `returnMultiple` | fund_project, fund_round, fund_valuation / 来源字段 |
| 14 | 公司简介 | `companyDescription` | fund_project, fund_round, fund_valuation / 来源字段 |
| 15 | 最新情况 | `latestUpdate` | fund_project, fund_round, fund_valuation / 来源字段 |

### fund_external / 工作表 5

表头行：1。原始行类型规则：`PROJECT_ROUND_AND_RECONCILIATION`。

| 原始列 | 原表头（重复/空白均独立） | 来源字段键 | 目标数据集 / 分类 |
| --- | --- | --- | --- |
| 1 |  | `fundNarrative` | fund_project, fund_round, fund_valuation / 来源字段 |
| 2 |  | `sourceSequence` | fund_project, fund_round, fund_valuation / 来源字段 |
| 3 | 被投企业简称 | `projectName` | fund_project, fund_round, fund_valuation / 来源字段 |
| 4 | 行业领域 | `industry` | fund_project, fund_round, fund_valuation / 来源字段 |
| 5 | Action | `action` | fund_project, fund_round, fund_valuation / 来源字段 |
| 6 | 状态 | `statusText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 7 | Inv. Date | `investmentDateText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 8 | Costing<br> （万元） | `investmentCost` | fund_project, fund_round, fund_valuation / 来源字段 |
| 9 | 最新估值<br> （万元） | `latestValuation` | fund_project, fund_round, fund_valuation / 来源字段 |
| 10 | 最新持股比例 | `ownershipText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 11 | 最新所持股权价值（万元） | `heldValue` | fund_project, fund_round, fund_valuation / 来源字段 |
| 12 | 已退出金额 | `realizedAmount` | fund_project, fund_round, fund_valuation / 来源字段 |
| 13 | 回报倍数 | `returnMultiple` | fund_project, fund_round, fund_valuation / 来源字段 |
| 14 | 公司简介 | `companyDescription` | fund_project, fund_round, fund_valuation / 来源字段 |
| 15 | 最新情况 | `latestUpdate` | fund_project, fund_round, fund_valuation / 来源字段 |

### fund_external / 工作表 6

表头行：1。原始行类型规则：`PROJECT_ROUND_AND_RECONCILIATION`。

| 原始列 | 原表头（重复/空白均独立） | 来源字段键 | 目标数据集 / 分类 |
| --- | --- | --- | --- |
| 1 |  | `fundNarrative` | fund_project, fund_round, fund_valuation / 来源字段 |
| 2 |  | `sourceSequence` | fund_project, fund_round, fund_valuation / 来源字段 |
| 3 | 被投企业简称 | `projectName` | fund_project, fund_round, fund_valuation / 来源字段 |
| 4 | 行业领域 | `industry` | fund_project, fund_round, fund_valuation / 来源字段 |
| 5 | Action | `action` | fund_project, fund_round, fund_valuation / 来源字段 |
| 6 | 状态 | `statusText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 7 | Inv. Date（初次） | `investmentDateText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 8 | Costing<br> （万元） | `investmentCost` | fund_project, fund_round, fund_valuation / 来源字段 |
| 9 | 持股比例 | `ownershipText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 10 | 最新所持股权价值（万元） | `heldValue` | fund_project, fund_round, fund_valuation / 来源字段 |
| 11 | 已退出金额 | `realizedAmount` | fund_project, fund_round, fund_valuation / 来源字段 |
| 12 | 回报倍数 | `returnMultiple` | fund_project, fund_round, fund_valuation / 来源字段 |
| 13 | 公司简介 | `companyDescription` | fund_project, fund_round, fund_valuation / 来源字段 |
| 14 | 最新情况 | `latestUpdate` | fund_project, fund_round, fund_valuation / 来源字段 |

### fund_external / 工作表 7

表头行：1。原始行类型规则：`PROJECT_ROUND_AND_RECONCILIATION`。

| 原始列 | 原表头（重复/空白均独立） | 来源字段键 | 目标数据集 / 分类 |
| --- | --- | --- | --- |
| 1 |  | `fundNarrative` | fund_project, fund_round, fund_valuation / 来源字段 |
| 2 |  | `sourceSequence` | fund_project, fund_round, fund_valuation / 来源字段 |
| 3 | 被投企业简称 | `projectName` | fund_project, fund_round, fund_valuation / 来源字段 |
| 4 | 行业领域 | `industry` | fund_project, fund_round, fund_valuation / 来源字段 |
| 5 | Action | `action` | fund_project, fund_round, fund_valuation / 来源字段 |
| 6 | 状态 | `statusText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 7 | Inv. Date | `investmentDateText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 8 | Costing<br> （万元） | `investmentCost` | fund_project, fund_round, fund_valuation / 来源字段 |
| 9 | 首次投资估值<br> （cost/share） | `initialValuation` | fund_project, fund_round, fund_valuation / 来源字段 |
| 10 | Round | `roundName` | fund_project, fund_round, fund_valuation / 来源字段 |
| 11 | 持有股数（股） | `shares` | fund_project, fund_round, fund_valuation / 来源字段 |
| 12 | FMV/share | `fairValuePerShare` | fund_project, fund_round, fund_valuation / 来源字段 |
| 13 | 最新所持股权价值（万元） | `heldValue` | fund_project, fund_round, fund_valuation / 来源字段 |
| 14 | 已退出金额 | `realizedAmount` | fund_project, fund_round, fund_valuation / 来源字段 |
| 15 | 回报倍数 | `returnMultiple` | fund_project, fund_round, fund_valuation / 来源字段 |
| 16 | 公司简介 | `companyDescription` | fund_project, fund_round, fund_valuation / 来源字段 |
| 17 | 最新情况 | `latestUpdate` | fund_project, fund_round, fund_valuation / 来源字段 |

### fund_external / 工作表 8

表头行：1。原始行类型规则：`PROJECT_ROUND_AND_RECONCILIATION`。

| 原始列 | 原表头（重复/空白均独立） | 来源字段键 | 目标数据集 / 分类 |
| --- | --- | --- | --- |
| 1 |  | `fundNarrative` | fund_project, fund_round, fund_valuation / 来源字段 |
| 2 |  | `sourceSequence` | fund_project, fund_round, fund_valuation / 来源字段 |
| 3 | 被投企业简称 | `projectName` | fund_project, fund_round, fund_valuation / 来源字段 |
| 4 | 官网链接 | `website` | fund_project, fund_round, fund_valuation / 来源字段 |
| 5 | 行业领域 | `industry` | fund_project, fund_round, fund_valuation / 来源字段 |
| 6 | Action | `action` | fund_project, fund_round, fund_valuation / 来源字段 |
| 7 | 状态 | `statusText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 8 | Inv. Date | `investmentDateText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 9 | Costing<br> （万元） | `investmentCost` | fund_project, fund_round, fund_valuation / 来源字段 |
| 10 | 持有比例 | `ownershipText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 11 | 最新所持股权价值（万元） | `heldValue` | fund_project, fund_round, fund_valuation / 来源字段 |
| 12 | 已退出金额 | `realizedAmount` | fund_project, fund_round, fund_valuation / 来源字段 |
| 13 | 回报倍数 | `returnMultiple` | fund_project, fund_round, fund_valuation / 来源字段 |
| 14 | 公司简介 | `companyDescription` | fund_project, fund_round, fund_valuation / 来源字段 |
| 15 | 最新情况 | `latestUpdate` | fund_project, fund_round, fund_valuation / 来源字段 |

### fund_external / 工作表 9

表头行：1。原始行类型规则：`PROJECT_ROUND_AND_RECONCILIATION`。

| 原始列 | 原表头（重复/空白均独立） | 来源字段键 | 目标数据集 / 分类 |
| --- | --- | --- | --- |
| 1 |  | `fundNarrative` | fund_project, fund_round, fund_valuation / 来源字段 |
| 2 |  | `sourceSequence` | fund_project, fund_round, fund_valuation / 来源字段 |
| 3 | 被投企业简称 | `projectName` | fund_project, fund_round, fund_valuation / 来源字段 |
| 4 | 行业领域 | `industry` | fund_project, fund_round, fund_valuation / 来源字段 |
| 5 | Action | `action` | fund_project, fund_round, fund_valuation / 来源字段 |
| 6 | 状态 | `statusText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 7 | Inv. Date | `investmentDateText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 8 | Costing（万） | `investmentCost` | fund_project, fund_round, fund_valuation / 来源字段 |
| 9 | Round | `roundName` | fund_project, fund_round, fund_valuation / 来源字段 |
| 10 | 持有股数（股） | `shares` | fund_project, fund_round, fund_valuation / 来源字段 |
| 11 | 最新所持股权价值（万） | `heldValue` | fund_project, fund_round, fund_valuation / 来源字段 |
| 12 | 已退出金额 | `realizedAmount` | fund_project, fund_round, fund_valuation / 来源字段 |
| 13 | 回报倍数 | `returnMultiple` | fund_project, fund_round, fund_valuation / 来源字段 |
| 14 | 公司简介 | `companyDescription` | fund_project, fund_round, fund_valuation / 来源字段 |
| 15 | 最新情况 | `latestUpdate` | fund_project, fund_round, fund_valuation / 来源字段 |

### fund_external / 工作表 10

表头行：1。原始行类型规则：`PROJECT_ROUND_AND_RECONCILIATION`。

| 原始列 | 原表头（重复/空白均独立） | 来源字段键 | 目标数据集 / 分类 |
| --- | --- | --- | --- |
| 1 |  | `fundNarrative` | fund_project, fund_round, fund_valuation / 来源字段 |
| 2 |  | `sourceSequence` | fund_project, fund_round, fund_valuation / 来源字段 |
| 3 | 被投企业简称 | `projectName` | fund_project, fund_round, fund_valuation / 来源字段 |
| 4 | 行业领域 | `industry` | fund_project, fund_round, fund_valuation / 来源字段 |
| 5 | Action | `action` | fund_project, fund_round, fund_valuation / 来源字段 |
| 6 | 状态 | `statusText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 7 | Inv. Date | `investmentDateText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 8 | Costing（万） | `investmentCost` | fund_project, fund_round, fund_valuation / 来源字段 |
| 9 | Round | `roundName` | fund_project, fund_round, fund_valuation / 来源字段 |
| 10 | 持股比例 | `ownershipText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 11 | 最新所持股权价值（万） | `heldValue` | fund_project, fund_round, fund_valuation / 来源字段 |
| 12 | 已退出金额 | `realizedAmount` | fund_project, fund_round, fund_valuation / 来源字段 |
| 13 | 回报倍数 | `returnMultiple` | fund_project, fund_round, fund_valuation / 来源字段 |
| 14 | 公司简介 | `companyDescription` | fund_project, fund_round, fund_valuation / 来源字段 |
| 15 | 最新情况 | `latestUpdate` | fund_project, fund_round, fund_valuation / 来源字段 |

### fund_external / 工作表 11

表头行：1。原始行类型规则：`PROJECT_ROUND_AND_RECONCILIATION`。

| 原始列 | 原表头（重复/空白均独立） | 来源字段键 | 目标数据集 / 分类 |
| --- | --- | --- | --- |
| 1 |  | `fundNarrative` | fund_project, fund_round, fund_valuation / 来源字段 |
| 2 |  | `sourceSequence` | fund_project, fund_round, fund_valuation / 来源字段 |
| 3 | 被投企业简称 | `projectName` | fund_project, fund_round, fund_valuation / 来源字段 |
| 4 | 行业领域 | `industry` | fund_project, fund_round, fund_valuation / 来源字段 |
| 5 | Action | `action` | fund_project, fund_round, fund_valuation / 来源字段 |
| 6 | 状态 | `statusText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 7 | Inv. Date | `investmentDateText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 8 | Costing（万） | `investmentCost` | fund_project, fund_round, fund_valuation / 来源字段 |
| 9 | Round | `roundName` | fund_project, fund_round, fund_valuation / 来源字段 |
| 10 | 持股比例 | `ownershipText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 11 | 最新所持股权价值（万） | `heldValue` | fund_project, fund_round, fund_valuation / 来源字段 |
| 12 | 已退出金额 | `realizedAmount` | fund_project, fund_round, fund_valuation / 来源字段 |
| 13 | 回报倍数 | `returnMultiple` | fund_project, fund_round, fund_valuation / 来源字段 |
| 14 | 公司简介 | `companyDescription` | fund_project, fund_round, fund_valuation / 来源字段 |
| 15 | 最新情况 | `latestUpdate` | fund_project, fund_round, fund_valuation / 来源字段 |

### fund_external / 工作表 12

表头行：1。原始行类型规则：`PROJECT_ROUND_AND_RECONCILIATION`。

| 原始列 | 原表头（重复/空白均独立） | 来源字段键 | 目标数据集 / 分类 |
| --- | --- | --- | --- |
| 1 |  | `fundNarrative` | fund_project, fund_round, fund_valuation / 来源字段 |
| 2 |  | `sourceSequence` | fund_project, fund_round, fund_valuation / 来源字段 |
| 3 | 被投企业简称 | `projectName` | fund_project, fund_round, fund_valuation / 来源字段 |
| 4 | 行业领域 | `industry` | fund_project, fund_round, fund_valuation / 来源字段 |
| 5 | Action | `action` | fund_project, fund_round, fund_valuation / 来源字段 |
| 6 | 状态 | `statusText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 7 | Costing（万） | `investmentCost` | fund_project, fund_round, fund_valuation / 来源字段 |
| 8 | 持股比例 | `ownershipText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 9 | 已实现 | `realizedAmount` | fund_project, fund_round, fund_valuation / 来源字段 |
| 10 | 持有价值 | `heldValue` | fund_project, fund_round, fund_valuation / 来源字段 |
| 11 | 总股权价值（万） | `totalEquityValue` | fund_project, fund_round, fund_valuation / 来源字段 |
| 12 | 回报倍数 | `returnMultiple` | fund_project, fund_round, fund_valuation / 来源字段 |
| 13 | 公司简介 | `companyDescription` | fund_project, fund_round, fund_valuation / 来源字段 |
| 14 | 最新情况 | `latestUpdate` | fund_project, fund_round, fund_valuation / 来源字段 |

### fund_external / 工作表 13

表头行：1。原始行类型规则：`PROJECT_ROUND_AND_RECONCILIATION`。

| 原始列 | 原表头（重复/空白均独立） | 来源字段键 | 目标数据集 / 分类 |
| --- | --- | --- | --- |
| 1 |  | `fundNarrative` | fund_project, fund_round, fund_valuation / 来源字段 |
| 2 |  | `sourceSequence` | fund_project, fund_round, fund_valuation / 来源字段 |
| 3 | 被投企业简称 | `projectName` | fund_project, fund_round, fund_valuation / 来源字段 |
| 4 | 行业领域 | `industry` | fund_project, fund_round, fund_valuation / 来源字段 |
| 5 | Action | `action` | fund_project, fund_round, fund_valuation / 来源字段 |
| 6 | 状态 | `statusText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 7 | Inv. Date | `investmentDateText` | fund_project, fund_round, fund_valuation / 来源字段 |
| 8 | Costing（万） | `investmentCost` | fund_project, fund_round, fund_valuation / 来源字段 |
| 9 | 最新所持股权价值（万） | `heldValue` | fund_project, fund_round, fund_valuation / 来源字段 |
| 10 | 已退出金额 | `realizedAmount` | fund_project, fund_round, fund_valuation / 来源字段 |
| 11 | 回报倍数 | `returnMultiple` | fund_project, fund_round, fund_valuation / 来源字段 |
| 12 | 公司简介 | `companyDescription` | fund_project, fund_round, fund_valuation / 来源字段 |
| 13 | 最新情况 | `latestUpdate` | fund_project, fund_round, fund_valuation / 来源字段 |

### fund_overview / 工作表 1

表头行：1,2。原始行类型规则：`FUND_BLOCK_AND_PROJECT`。

| 原始列 | 原表头（重复/空白均独立） | 来源字段键 | 目标数据集 / 分类 |
| --- | --- | --- | --- |
| 1 | 分类 | `fundCategory` | fund_master, fund_position / 来源字段 |
| 2 | 基金名称 | `fundName` | fund_master, fund_position / 来源字段 |
| 3 | GP | `generalPartner` | fund_master / 来源字段 |
| 4 | 联系人 | `contact` | fund_master / 来源字段 |
| 5 | 投资时间 | `investmentDateText` | fund_master, fund_project / 来源字段 |
| 6 | 基金募集结束期 | `fundraisingEndText` | fund_master / 来源字段 |
| 7 | 投资年限 | `investmentTermText` | fund_master / 来源字段 |
| 8 | 基金剩余存续期 | `remainingTermText` | fund_master / 来源字段 |
| 9 | 投资成本 | `investmentCostText` | fund_position / 来源字段 |
| 10 | DPI | `dpiText` | fund_position / 来源字段 |
| 11 | 账面价值 | `carryingValueText` | fund_position / 来源字段 |
| 12 | 持股比例 | `ownershipRatioText` | fund_position / 来源字段 |
| 13 | 2025年<br>利润影响 | `annualProfitImpactText` | fund_position / 来源字段 |
| 14 | Fund Size | `fundSizeText` | fund_master / 来源字段 |
| 15 | 实缴情况 | `paidInStatus` | fund_master / 来源字段 |
| 16 | 基金存续期 | `fundTermText` | fund_master / 来源字段 |
| 17 | 存续项目 | `activeProjectsText` | fund_master / 来源字段 |
| 18 | 重点投资项目 | `priorityProjectMarker` | fund_project / 来源字段 |
| 19 | 空表头 | `projectName` | fund_project / 来源字段 |
| 20 | Inv. Date | `investmentDateTextProject` | fund_project / 来源字段 |
| 21 | Costing | `projectCostText` | fund_project / 来源字段 |
| 22 | Latest FV | `latestFairValueText` | fund_project / 来源字段 |
| 23 | Multiple | `multipleText` | fund_project / 来源字段 |
| 24 | 最近一轮融资 / 时间 | `latestRoundDateText` | fund_project / 来源字段 |
| 25 | 最近一轮融资 / Stage | `latestRoundStage` | fund_project / 来源字段 |
| 26 | 最近一轮融资 / 投后估值 | `latestPostMoneyValuationText` | fund_project / 来源字段 |
| 27 | Memo | `memo` | fund_project / 来源字段 |
| 28 | 空表头 | `sourceC28` | fund_project / 来源字段 |

### investment_detail / 工作表 1

表头行：1。原始行类型规则：`facts`。

| 原始列 | 原表头（重复/空白均独立） | 来源字段键 | 目标数据集 / 分类 |
| --- | --- | --- | --- |
| 1 | 类别 | `category` | investment_position / 来源字段 |
| 2 | 报表核算科目 | `accountName` | investment_position / 来源字段 |
| 3 | 核算账簿名称 | `ledgerName` | investment_position / 来源字段 |
| 4 | 被投资企业 | `investeeName` | investee_financial, investment_position / 来源字段 |
| 5 | 持股比例 | `ownershipRatio` | investment_position / 来源字段 |
| 6 | 账面价值(2025.12.31) | `carryingValue` | investment_position / 来源字段 |
| 7 | 累计减值金额 | `accumulatedImpairment` | investment_position / 来源字段 |
| 8 | 2025年利润影响 | `annualProfitImpact` | investment_position / 来源字段 |
| 9 | 其中：投资收益 | `investmentIncome` | investment_position / 来源字段 |
| 10 | 其中：公允价值变动 | `fairValueChange` | investment_position / 来源字段 |
| 11 | 其中：资产减值损失 | `impairmentLoss` | investment_position / 来源字段 |
| 12 | 月份 | `financial1Month` | investment_position, investee_financial（按期间组） / 来源字段 |
| 13 | 现金(RMB) | `financial1Cash` | investment_position, investee_financial（按期间组） / 来源字段 |
| 14 | 净资产 | `financial1NetAssets` | investment_position, investee_financial（按期间组） / 来源字段 |
| 15 | 营业收入 | `financial1Revenue` | investment_position, investee_financial（按期间组） / 来源字段 |
| 16 | 净利润 | `financial1NetProfit` | investment_position, investee_financial（按期间组） / 来源字段 |
| 17 | 月份 | `financial2Month` | investment_position, investee_financial（按期间组） / 来源字段 |
| 18 | 现金(RMB) | `financial2Cash` | investment_position, investee_financial（按期间组） / 来源字段 |
| 19 | 净资产 | `financial2NetAssets` | investment_position, investee_financial（按期间组） / 来源字段 |
| 20 | 营业收入 | `financial2Revenue` | investment_position, investee_financial（按期间组） / 来源字段 |
| 21 | 净利润 | `financial2NetProfit` | investment_position, investee_financial（按期间组） / 来源字段 |
| 22 | 现金流不足 | `insufficientCashFlag` | investment_position / 来源字段 |
| 23 | 收入大幅下滑 | `revenueDeclineFlag` | investment_position / 来源字段 |
| 24 | 净资产为负 | `negativeNetAssetsFlag` | investment_position / 来源字段 |

### investment_detail / 工作表 2

表头行：1。原始行类型规则：`facts`。

| 原始列 | 原表头（重复/空白均独立） | 来源字段键 | 目标数据集 / 分类 |
| --- | --- | --- | --- |
| 1 | 月份 | `period` | investment_pnl / 来源字段 |
| 2 | 核算账簿名称 | `ledgerName` | investment_pnl / 来源字段 |
| 3 | 科目名称 | `accountName` | investment_pnl / 来源字段 |
| 4 | 客商名称 | `counterpartyName` | investment_pnl / 来源字段 |
| 5 | 方向 | `openingDirection` | investment_pnl / 来源字段 |
| 6 | 期初余额 | `openingBalance` | investment_pnl / 来源字段 |
| 7 | 本期借方 | `periodDebit` | investment_pnl / 来源字段 |
| 8 | 本期贷方 | `periodCredit` | investment_pnl / 来源字段 |
| 9 | 借方累计 | `cumulativeDebit` | investment_pnl / 来源字段 |
| 10 | 贷方累计 | `cumulativeCredit` | investment_pnl / 来源字段 |
| 11 | 方向 | `closingDirection` | investment_pnl / 来源字段 |
| 12 | 期末余额 | `closingBalance` | investment_pnl / 来源字段 |
| 13 | 本期发生（本位币） | `originalAmount` | investment_pnl / 来源字段 |
| 14 | 币种 | `currency` | investment_pnl / 来源字段 |
| 15 | 汇率 | `fxRate` | investment_pnl / 来源字段 |
| 16 | 本期发生（人民币） | `amount` | investment_pnl / 来源字段 |

### investment_detail / 工作表 3

表头行：1。原始行类型规则：`facts`。

| 原始列 | 原表头（重复/空白均独立） | 来源字段键 | 目标数据集 / 分类 |
| --- | --- | --- | --- |
| 1 | 月份 | `period` | investment_balance / 来源字段 |
| 2 | 核算账簿名称 | `ledgerName` | investment_balance / 来源字段 |
| 3 | 科目名称 | `accountName` | investment_balance / 来源字段 |
| 4 | 客商名称 | `counterpartyName` | investment_balance / 来源字段 |
| 5 | 方向 | `openingDirection` | investment_balance / 来源字段 |
| 6 | 期初余额 | `openingBalance` | investment_balance / 来源字段 |
| 7 | 本期借方 | `periodDebit` | investment_balance / 来源字段 |
| 8 | 本期贷方 | `periodCredit` | investment_balance / 来源字段 |
| 9 | 借方累计 | `cumulativeDebit` | investment_balance / 来源字段 |
| 10 | 贷方累计 | `cumulativeCredit` | investment_balance / 来源字段 |
| 11 | 方向 | `closingDirection` | investment_balance / 来源字段 |
| 12 | 期末余额 | `closingBalance` | investment_balance / 来源字段 |
| 13 | 币种 | `currency` | investment_balance / 来源字段 |
| 14 | 汇率 | `fxRate` | investment_balance / 来源字段 |
| 15 | 期末余额（人民币） | `amount` | investment_balance / 来源字段 |

### revenue_cost / 工作表 6

表头行：1。原始行类型规则：`facts`。

| 原始列 | 原表头（重复/空白均独立） | 来源字段键 | 目标数据集 / 分类 |
| --- | --- | --- | --- |
| 1 | 会计期 | `period` | revenue_cost / 来源字段 |
| 2 | 会计科目 | `accountName` | revenue_cost / 来源字段 |
| 3 | 公司编码 | `companyId` | revenue_cost / 来源字段 |
| 4 | 公司名称 | `companyName` | revenue_cost / 来源字段 |
| 5 | 科目编码 | `accountCode` | revenue_cost / 来源字段 |
| 6 | 类型 | `category` | revenue_cost / 来源字段 |
| 7 | 客商编码 | `counterpartyId` | revenue_cost / 来源字段 |
| 8 | 客户名称 | `counterpartyName` | revenue_cost / 来源字段 |
| 9 | 客户区域 | `customerRegion` | revenue_cost / 来源字段 |
| 10 | 关联方 | `originalRelationship` | revenue_cost / 来源字段 |
| 11 | 游戏项目编码 | `projectId` | revenue_cost / 来源字段 |
| 12 | 游戏名称 | `projectName` | revenue_cost / 来源字段 |
| 13 | 游戏分类 | `originalGameClassification` | revenue_cost / 来源字段 |
| 14 | 运营方式 | `operationMode` | revenue_cost / 来源字段 |
| 15 | 渠道方式 | `channelMode` | revenue_cost / 来源字段 |
| 16 | 币种 | `currency` | revenue_cost / 来源字段 |
| 17 | 币种名称 | `currencyName` | revenue_cost / 来源字段 |
| 18 | 本位币金额 | `originalAmount` | revenue_cost / 来源字段 |
| 19 | 人民币金额 | `amount` | revenue_cost / 来源字段 |
| 20 | 汇率 | `fxRate` | revenue_cost / 来源字段 |
| 21 | 关联关系 | `mappedRelationship` | revenue_cost / 来源字段 |
| 22 | 游戏类型 | `mappedGameType` | revenue_cost / 来源字段 |
| 23 | 区域 | `mappedRegion` | revenue_cost / 来源字段 |

X/Y（第24/25列）为现有物理空列，分别保留为 `sourceC24` / `sourceC25`。如出现提供值则报 `UNMAPPED_COLUMN`，不得截断。

#### 补充工作表 1

已清点表头行 `[3, 4]`；角色 `DISCLOSURE_OR_PIVOT_EVIDENCE`。多表区/并排计算标题按原坐标保留，不将数据行伪装成单一表头。

| 物理列 | 目标键 | 分类 |
| --- | --- | --- |
| 1 | `evidence.sourceC01` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 2 | `evidence.sourceC02` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 3 | `evidence.sourceC03` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 4 | `evidence.sourceC04` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 5 | `evidence.sourceC05` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 6 | `evidence.sourceC06` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 7 | `evidence.sourceC07` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 8 | `evidence.sourceC08` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 9 | `evidence.sourceC09` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 10 | `evidence.sourceC10` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 11 | `evidence.sourceC11` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 12 | `evidence.sourceC12` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 13 | `evidence.sourceC13` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 14 | `evidence.sourceC14` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 15 | `evidence.sourceC15` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 16 | `evidence.sourceC16` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |

#### 补充工作表 2

已清点表头行 `[4, 5]`；角色 `DISCLOSURE_OR_PIVOT_EVIDENCE`。多表区/并排计算标题按原坐标保留，不将数据行伪装成单一表头。

| 物理列 | 目标键 | 分类 |
| --- | --- | --- |
| 1 | `evidence.sourceC01` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 2 | `evidence.sourceC02` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 3 | `evidence.sourceC03` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 4 | `evidence.sourceC04` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 5 | `evidence.sourceC05` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 6 | `evidence.sourceC06` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 7 | `evidence.sourceC07` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 8 | `evidence.sourceC08` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 9 | `evidence.sourceC09` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 10 | `evidence.sourceC10` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 11 | `evidence.sourceC11` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 12 | `evidence.sourceC12` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 13 | `evidence.sourceC13` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 14 | `evidence.sourceC14` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |

#### 补充工作表 3

已清点表头行 `[7]`；角色 `DISCLOSURE_OR_PIVOT_EVIDENCE`。多表区/并排计算标题按原坐标保留，不将数据行伪装成单一表头。

| 物理列 | 目标键 | 分类 |
| --- | --- | --- |
| 1 | `evidence.sourceC01` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 2 | `evidence.sourceC02` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 3 | `evidence.sourceC03` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 4 | `evidence.sourceC04` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 5 | `evidence.sourceC05` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 6 | `evidence.sourceC06` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 7 | `evidence.sourceC07` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 8 | `evidence.sourceC08` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 9 | `evidence.sourceC09` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 10 | `evidence.sourceC10` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 11 | `evidence.sourceC11` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 12 | `evidence.sourceC12` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |

#### 补充工作表 4

已清点表头行 `[4, 5]`；角色 `DISCLOSURE_OR_PIVOT_EVIDENCE`。多表区/并排计算标题按原坐标保留，不将数据行伪装成单一表头。

| 物理列 | 目标键 | 分类 |
| --- | --- | --- |
| 1 | `evidence.sourceC01` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 2 | `evidence.sourceC02` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 3 | `evidence.sourceC03` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 4 | `evidence.sourceC04` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 5 | `evidence.sourceC05` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 6 | `evidence.sourceC06` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 7 | `evidence.sourceC07` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 8 | `evidence.sourceC08` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 9 | `evidence.sourceC09` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 10 | `evidence.sourceC10` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 11 | `evidence.sourceC11` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 12 | `evidence.sourceC12` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |

#### 补充工作表 5

已清点表头行 `[2, 3]`；角色 `DISCLOSURE_OR_PIVOT_EVIDENCE`。多表区/并排计算标题按原坐标保留，不将数据行伪装成单一表头。

| 物理列 | 目标键 | 分类 |
| --- | --- | --- |
| 1 | `evidence.sourceC01` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 2 | `evidence.sourceC02` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 3 | `evidence.sourceC03` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 4 | `evidence.sourceC04` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 5 | `evidence.sourceC05` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 6 | `evidence.sourceC06` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 7 | `evidence.sourceC07` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 8 | `evidence.sourceC08` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 9 | `evidence.sourceC09` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 10 | `evidence.sourceC10` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 11 | `evidence.sourceC11` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |

#### 补充工作表 7

已清点表头行 `[1, 2]`；角色 `DISCLOSURE_OR_PIVOT_EVIDENCE`。多表区/并排计算标题按原坐标保留，不将数据行伪装成单一表头。

| 物理列 | 目标键 | 分类 |
| --- | --- | --- |
| 1 | `evidence.sourceC01` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 2 | `evidence.sourceC02` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 3 | `evidence.sourceC03` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 4 | `evidence.sourceC04` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 5 | `evidence.sourceC05` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 6 | `evidence.sourceC06` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 7 | `evidence.sourceC07` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 8 | `evidence.sourceC08` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 9 | `evidence.sourceC09` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 10 | `evidence.sourceC10` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 11 | `evidence.sourceC11` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |

#### 补充工作表 8

已清点表头行 `[1, 2]`；角色 `DISCLOSURE_OR_PIVOT_EVIDENCE`。多表区/并排计算标题按原坐标保留，不将数据行伪装成单一表头。

| 物理列 | 目标键 | 分类 |
| --- | --- | --- |
| 1 | `evidence.sourceC01` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 2 | `evidence.sourceC02` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 3 | `evidence.sourceC03` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 4 | `evidence.sourceC04` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 5 | `evidence.sourceC05` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 6 | `evidence.sourceC06` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 7 | `evidence.sourceC07` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 8 | `evidence.sourceC08` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 9 | `evidence.sourceC09` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 10 | `evidence.sourceC10` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 11 | `evidence.sourceC11` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |

#### 补充工作表 9

已清点表头行 `[]`；角色 `DISCLOSURE_OR_PIVOT_EVIDENCE`。多表区/并排计算标题按原坐标保留，不将数据行伪装成单一表头。

| 物理列 | 目标键 | 分类 |
| --- | --- | --- |
| 1 | `evidence.sourceC01` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 2 | `evidence.sourceC02` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |

#### 补充工作表 10

已清点表头行 `[]`；角色 `DISCLOSURE_OR_PIVOT_EVIDENCE`。多表区/并排计算标题按原坐标保留，不将数据行伪装成单一表头。

| 物理列 | 目标键 | 分类 |
| --- | --- | --- |
| 1 | `evidence.sourceC01` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |

#### 补充工作表 11

已清点表头行 `[3, 4]`；角色 `DISCLOSURE_OR_PIVOT_EVIDENCE`。多表区/并排计算标题按原坐标保留，不将数据行伪装成单一表头。

| 物理列 | 目标键 | 分类 |
| --- | --- | --- |
| 1 | `evidence.sourceC01` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 2 | `evidence.sourceC02` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 3 | `evidence.sourceC03` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 4 | `evidence.sourceC04` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 5 | `evidence.sourceC05` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 6 | `evidence.sourceC06` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 7 | `evidence.sourceC07` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 8 | `evidence.sourceC08` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 9 | `evidence.sourceC09` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 10 | `evidence.sourceC10` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 11 | `evidence.sourceC11` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 12 | `evidence.sourceC12` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |

#### 补充工作表 12

已清点表头行 `[3, 4]`；角色 `DISCLOSURE_OR_PIVOT_EVIDENCE`。多表区/并排计算标题按原坐标保留，不将数据行伪装成单一表头。

| 物理列 | 目标键 | 分类 |
| --- | --- | --- |
| 1 | `evidence.sourceC01` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 2 | `evidence.sourceC02` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 3 | `evidence.sourceC03` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 4 | `evidence.sourceC04` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 5 | `evidence.sourceC05` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 6 | `evidence.sourceC06` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 7 | `evidence.sourceC07` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 8 | `evidence.sourceC08` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 9 | `evidence.sourceC09` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 10 | `evidence.sourceC10` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 11 | `evidence.sourceC11` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |

#### 补充工作表 13

已清点表头行 `[4, 5]`；角色 `DISCLOSURE_OR_PIVOT_EVIDENCE`。多表区/并排计算标题按原坐标保留，不将数据行伪装成单一表头。

| 物理列 | 目标键 | 分类 |
| --- | --- | --- |
| 1 | `evidence.sourceC01` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 2 | `evidence.sourceC02` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 3 | `evidence.sourceC03` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 4 | `evidence.sourceC04` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 5 | `evidence.sourceC05` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 6 | `evidence.sourceC06` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 7 | `evidence.sourceC07` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 8 | `evidence.sourceC08` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 9 | `evidence.sourceC09` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 10 | `evidence.sourceC10` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |

#### 补充工作表 14

已清点表头行 `[5]`；角色 `DISCLOSURE_OR_PIVOT_EVIDENCE`。多表区/并排计算标题按原坐标保留，不将数据行伪装成单一表头。

| 物理列 | 目标键 | 分类 |
| --- | --- | --- |
| 1 | `evidence.sourceC01` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 2 | `evidence.sourceC02` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 3 | `evidence.sourceC03` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 4 | `evidence.sourceC04` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 5 | `evidence.sourceC05` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 6 | `evidence.sourceC06` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |

#### 补充工作表 15

已清点表头行 `[3, 4]`；角色 `DISCLOSURE_OR_PIVOT_EVIDENCE`。多表区/并排计算标题按原坐标保留，不将数据行伪装成单一表头。

| 物理列 | 目标键 | 分类 |
| --- | --- | --- |
| 1 | `evidence.sourceC01` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 2 | `evidence.sourceC02` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 3 | `evidence.sourceC03` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 4 | `evidence.sourceC04` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 5 | `evidence.sourceC05` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 6 | `evidence.sourceC06` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 7 | `evidence.sourceC07` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 8 | `evidence.sourceC08` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 9 | `evidence.sourceC09` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |

#### 补充工作表 16

已清点表头行 `[1]`；角色 `MAPPING_EVIDENCE`。多表区/并排计算标题按原坐标保留，不将数据行伪装成单一表头。

| 物理列 | 目标键 | 分类 |
| --- | --- | --- |
| 1 | `evidence.sourceC01` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 2 | `evidence.sourceC02` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 3 | `evidence.sourceC03` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 4 | `evidence.sourceC04` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 5 | `evidence.sourceC05` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 6 | `evidence.sourceC06` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 7 | `evidence.sourceC07` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 8 | `evidence.sourceC08` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 9 | `evidence.sourceC09` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 10 | `evidence.sourceC10` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 11 | `evidence.sourceC11` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 12 | `evidence.sourceC12` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 13 | `evidence.sourceC13` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 14 | `evidence.sourceC14` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 15 | `evidence.sourceC15` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 16 | `evidence.sourceC16` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 17 | `evidence.sourceC17` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 18 | `evidence.sourceC18` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 19 | `evidence.sourceC19` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 20 | `evidence.sourceC20` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 21 | `evidence.sourceC21` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 22 | `evidence.sourceC22` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |
| 23 | `evidence.sourceC23` | 全列原始值、标题、公式、缓存、备注保留；非可加事实 |

## 本地迁移工具

```bash
python3 scripts/migrate-legacy-workbooks.py \
  --source-kind investment_detail \
  --input /private/source.xlsx \
  --output-dir /private/new-migration-output \
  --context /private/confirmed-context.json
```

工具需要 Python 3.10+ 与 openpyxl。`.xls` 另外需要 `xlrd==2.0.2`，请放在独立环境。命令不连接数据库、不激活数据，不修改源文件；输出目录必须新建或为空且不能处于任何 Git 仓库中。权限为目录 0700、数据文件 0600、原件副本 0400。

输出：字节一致的 `source-original.xlsx/.xls`；每个数据集一个 `<dataset>.jsonl` 和可更正、可进入固定模板导入流程的 `<dataset>-v1.xlsx`；`evidence.jsonl`；`issues.jsonl`；`coverage.json`；`summary.json`。证据字段见数据字典。JSONL 每行携带 template/rule version、源 hash、工作表、行号及关联原始行。字段错误不删除其原始值。即使没有阻断错误也只标记 `PROVISIONAL`，后续须进入运行时固定模板验证和 apply；有错误为 `INVALID` 且 CLI 返回 2。

`coverage.json` 的 observed/captured/lostNonEmptyCells 由同一提取流程计数，只用于内部记账；`lostNonEmptyCells=0` 不能作为独立无损证明。独立保留审计需要另行读取原件与输出，核对值、公式/缓存和坐标，并比较原件与只读副本的 hash。

标准 XLSX 包含可见的 `说明`、`数据`、`示例` 页。数据页第 1 行严格匹配 manifest 键顺序，所有金额按十进制文本保存，公式样式的原始文字也强制为文本。以下隐藏页保留迁移上下文：

| 页 | 固定内容 |
| --- | --- |
| `_fts_metadata` | 两列键/值，含 templateId, templateVersion, sourceSha256, normalizationRuleVersion, lineageTrust, migrationStatus |
| `_fts_lineage` | dataRow, sourceSha256, sourceSheetOrdinal, sourceSheet, sourceRow, relatedRows, ruleVersion, evidenceId |
| `_fts_evidence` | sourceSheetOrdinal, sourceSheet, sourceRow, rowKind, chunkIndex, chunkCount, evidenceJson |

`evidenceJson` 按不超过 30,000 个 UTF-16 单元分块，按页/行和 chunkIndex 重组；包含所有原始工作表的行，不限于本数据集投影。`lineageTrust` 固定为 `UNVERIFIED_IMPORT_METADATA`。服务端需要核验原件字节/hash 才能建立已验证的老文件来源；不能把用户可修改的隐藏页作为已验证事实。原始 Excel 公式只在证据 JSON 中作为文字存在，标准工作簿不产生公式单元格。

上下文例子全部是合成值：

```json
{
  "defaults": {
    "companyId": "SYNTHETIC-COMPANY",
    "reportingCompanyId": "SYNTHETIC-COMPANY",
    "ledger": "SYNTHETIC-LEDGER",
    "asOfDate": "2025-12-31",
    "currency": "CNY",
    "amountCurrency": "CNY",
    "netAssetsCurrency": "CNY",
    "revenueCurrency": "USD",
    "netProfitCurrency": "USD",
    "unit": "元",
    "referenceSetId": "SYNTHETIC-REF"
  },
  "companyMappings": {"SOURCE-CODE": "SYNTHETIC-COMPANY"},
  "fundMappings": {"Synthetic fund": "SYNTHETIC-FUND"},
  "projectMappings": {"Synthetic project": "SYNTHETIC-PROJECT"},
  "investeeMappings": {"Synthetic investee": "SYNTHETIC-INVESTEE"},
  "periodYear": 2025,
  "periodGroupYears": {"1": 2025, "2": 2024},
  "sheets": {"7": {"fundId": "SYNTHETIC-FUND"}}
}
```

这是参数形状示例，不是业务默认值。`companyMappings` 按源编码精确匹配；已命名投资实体/基金/项目使用独立 exact mapping。工作表配置可覆盖 defaults；它不从私有源名称猜测身份。源金额、原币、派生报表币种相互独立，明确人民币表头不会执行外汇换算。通用 `currency` 不适用于 `investee_financial` 的四个指标；`cashCurrency` 来自固定源表头，另外三个必须使用各自字段。只有对应指标有值时才要求其币种，缺失指标不补造币种。

## 明确待确认 / 局限

- 费用缩小金额单位及每个账簿本位币，收入成本重叠消除/分摊规则、FX 及例外规则仍需版本化确认。
- 持仓两期间组的真实年份/期间口径、各列币种、投资快照日期、基金金额含义、不同基金页的 amount unit 及估值时间仍需明确。非现金列不能自动沿用现金(RMB)币种。
- 旧基金货币/金额混合文本和“持股比例”中的股数文本保留原文，无法成为可靠 decimal 的值返回阻断 issue；不从文本注释的金额猜出新事实。
- XLS 的原始 BIFF 公式字节保存在只读原件副本中；xlrd 不提供公式表达式索引，`BIFF_FORMULA_INDEX_UNAVAILABLE` 阻断正式使用。后续 Java/POI 运行时需复核公式和缓存，不能把 Python 提取的值宣称为完整 BIFF 公式解析。
- 迁移过程不证明当前主数据已通过服务端授权，不代替 PostgreSQL 原子替换、发布和权限验证。
