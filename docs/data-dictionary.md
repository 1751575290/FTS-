# 数据字典（固定模板 v1）

此字典只记录结构、字段和规则，不含任何原始财务金额、实体明细或个人资料。字段定义以 `backend/src/main/resources/templates/*-v1.json` 为机器清单。

## 固定接口

- 模板 ID 为 `<dataset>-v1`，`version` 为整数 `1`；字段保持数组顺序。
- 标准模板的数据页为 `数据`，第 1 行严格使用 `layout.headerSignature` 的字段键；`_fts_metadata` 包含 `templateId` 与 `templateVersion`。说明和合成示例位于独立可见页。
- 字段包括 `key,label,type,required,requiredWhenPresent?,sourceColumn?,derived,description?,allowedValues?,sourceConstant?`。`sourceColumn` 为 1 起始的原始列位置。多种原布局的映射以 `sourceLayouts.columns` 为准。`requiredWhenPresent` 指向同模板指标字段：指标有值（包括零）时该字段必填，指标缺失时不额外要求。
- 数据类型：`string`、`decimal`、`integer`、`date`、`period`、`boolean`。金额及比率的 JSON 值使用十进制字符串；缺失为 `null`，不以零代替。`integer` 只用于层级、期间组等计数维度。
- `sourceConstant` 仅表示源表头已经明确给出的固定事实。例如“人民币金额”对应 `CNY`。输入冲突必须阻断，不能覆盖。
- `partitionFields` 给出完整替换分区；分区中的全部币种属于同一版本。月度常用 `companyId + ledger + period`；基金快照使用 `reportingCompanyId + fundId + asOfDate`。原件中的“公司代码/名称”仅是原始值，必须通过已确认的精确主数据对应关系。
- 标准模板保持原始字段及明确的上下文字段。`sourceLayouts` 用工作簿角色、工作表序号、表头行和列号标识老版布局，不依赖私有基金名或文件名猜测。

## 金额、币种、单位及粒度

| 数据集 | 主要金额投影 | 投影币种 | 原币字段与约束 |
| --- | --- | --- | --- |
| expense | amount（本位币缩小金额） | amountCurrency 必须明确配置 | originalAmount + currency；单位未确认不得换算 |
| revenue_cost | amount（人民币金额） | amountCurrency=CNY，由明确表头而来 | originalAmount + currency，不重新计算 FX |
| investment_pnl | amount（人民币本期发生） | amountCurrency=CNY，由明确表头而来 | originalAmount + currency，负数合法 |
| investment_balance | amount（人民币期末余额） | amountCurrency=CNY，由明确表头而来 | closingBalance + currency，不把期末余额按月份累加 |
| investment_position | carryingValue | currency 必须确认 | 持仓行粒度；年度影响及两期间组分别保留 |
| investee_financial | cash / netAssets / revenue / netProfit 分开 | cashCurrency / netAssetsCurrency / revenueCurrency / netProfitCurrency | cashCurrency=CNY；其余按指标分别确认，不继承通用 currency；期间组不能覆盖 |
| fund_position | carryingValue / investmentCost / dpi / ownershipRatio / annualProfitImpact 分开 | 单字段需确认币种；混合币种原文保留 | 文本金钱字段不从基金类别或名称推断币种 |
| fund_project | heldValue，仅明确项目层面的行 | currency 必须确认 | 轮次页项目锚点不复制首轮金额 |
| fund_round | investmentCost，单轮粒度 | currency 必须确认 | 合并的财务值不向下填；项目小计非轮次 |
| fund_valuation | heldValue，明确项目估值快照 | currency 必须确认 | 多轮小计不被提升为新增估值事实；需要确认估值口径后再补独立快照 |

`unit` 允许 `元`、`万元`、`百万元`，无自动默认值。源表头里“Costing（万）”“缩小金额”及单元格内 USD/RMB 等混合文本原样留存，不能单凭量级猜测。没有批准 FX 规则时不合并不同币种。比率、DPI、倍数和股数不能作金额加总。

十进制值必须有限；系数精度最多 38 位、小数位最多 18 位、展开后的整数位最多 38 位。在展开科学计数法前检查这些边界，超限发出阻断问题 `DECIMAL_LIMIT`，规范化值为空、原始值保留，不执行舍入或截断。这些是各自独立的输入限制，不能用数据库隐式舍入替代。

## 原始证据

每份输入保留只读、字节一致的原件副本及 SHA-256；所有工作表（包括隐藏页）、原始行、物理列、空/重复表头、文字备注、公式与缓存分别保存。行证据 `cells` 包含 `column,address,field,header,cellType,rawValue,value,formula,cachedValue,numberFormat`，以及存在时的 `formulaAttributes,mergedRange,mergeAnchor,comment,hyperlink`。原件保留样式、对象、图片等未投影部分。公式绝不执行；缺缓存不能算作零。

证据行类型为 `HEADER,FACT,SUBTOTAL,NOTE,BLANK,SUPPLEMENTAL_EVIDENCE`。`FACT` 是迁移候选，并不代表运行时已验证/激活；真实入库仍需固定模板校验、授权、分区预览及显式 apply。原始映射公式与人工填入的结果由公式证据区别，原始分类和映射分类永不互相覆盖。

标准迁移 XLSX 的 `_fts_lineage` 记录数据行和老文件坐标；`_fts_evidence` 保留全部来源页、行和公式/缓存 JSON，超过 Excel 文本长度的证据按 30,000 个 UTF-16 单元分块。`_fts_metadata.lineageTrust=UNVERIFIED_IMPORT_METADATA` 明确这些来源说明尚未被服务端核验；只有取得原件并验证 hash 后才能标为已验证的原始来源。

标准数据单元格最多容纳 32,767 个 UTF-16 单元。超长文本触发阻断问题 `UNSUPPORTED_CELL_OUTPUT`，完整值仍留在候选 JSONL 和原始证据中；XLSX 的对应数据单元格留空并附明确批注，隐藏证据按块完整保留。该空白不是源数据缺失，也不能使该批次通过正式校验；工具不生成静默截断的值。

## 字段清单

“来源”表示提供的源字段；“规范化”表示显式上下文、受控映射或分组得到的字段。源字段即使不投影为金额也存在于证据中。下列“必填”是 v1 的校验下限；后续放宽或改规则必须新版本。

### account_chart：会计科目表

分区：`reportingCompanyId + referenceSetId`。9个原始字段；编码为文本，名称不作为唯一键；父级按4/6/8/10/12位规则校验。

| key | 中文名称 | 类型 | 必填 | 来源列 / 分类 |
| --- | --- | --- | --- | --- |
| `accountCode` | 科目编码 | string | 是 | 来源 / 第1列 |
| `accountName` | 科目名称 | string | 否 | 来源 / 第2列 |
| `accountDisplayName` | 科目显示名称 | string | 否 | 来源 / 第3列 |
| `accountType` | 科目类型 | string | 否 | 来源 / 第4列 |
| `cashCategory` | 现金分类 | string | 否 | 来源 / 第5列 |
| `balanceDirection` | 科目方向 | string | 否 | 来源 / 第6列 |
| `auxiliaryAccounting` | 辅助核算 | string | 否 | 来源 / 第7列 |
| `leafFlag` | 末级标志 | string | 否 | 来源 / 第8列 |
| `budgetItemCode` | 预算项目编码 | string | 否 | 来源 / 第9列 |
| `reportingCompanyId` | 报送公司编码 | string | 是 | 规范化 / 见布局 |
| `referenceSetId` | 参考集编码 | string | 是 | 规范化 / 见布局 |
| `parentAccountCode` | 上级科目编码 | string | 否 | 规范化 / 见布局 |
| `accountLevel` | 科目层级 | integer | 否 | 规范化 / 见布局 |

### expense：费用明细

分区：`companyId + ledger + period`。29个原始字段；缩小金额的单位必须明确，成本重叠不自动合并。

| key | 中文名称 | 类型 | 必填 | 来源列 / 分类 |
| --- | --- | --- | --- | --- |
| `period` | 年月 | period | 是 | 来源 / 第1列 |
| `companyId` | 财务组织编码 | string | 是 | 来源 / 第2列 |
| `companyName` | 财务组织名称 | string | 否 | 来源 / 第3列 |
| `accountCode` | 科目编码 | string | 是 | 来源 / 第4列 |
| `accountName` | 科目显示名称 | string | 否 | 来源 / 第5列 |
| `budgetItemCode` | 预算项目编码 | string | 否 | 来源 / 第6列 |
| `budgetItemName` | 预算项目名称 | string | 否 | 来源 / 第7列 |
| `departmentId` | 部门编码 | string | 否 | 来源 / 第8列 |
| `departmentName` | 部门名称 | string | 否 | 来源 / 第9列 |
| `budgetOrganizationCode` | 预算组织编码 | string | 否 | 来源 / 第10列 |
| `budgetOrganizationName` | 预算组织名称 | string | 否 | 来源 / 第11列 |
| `studioFlag` | 是否工作室 | string | 否 | 来源 / 第12列 |
| `projectId` | 项目编码 | string | 否 | 来源 / 第13列 |
| `projectName` | 项目名称 | string | 否 | 来源 / 第14列 |
| `specialProjectCode` | 专项项目编码 | string | 否 | 来源 / 第15列 |
| `specialProjectName` | 专项项目名称 | string | 否 | 来源 / 第16列 |
| `reclassificationType` | 重分类类型 | string | 否 | 来源 / 第17列 |
| `counterpartyId` | 客商编码 | string | 否 | 来源 / 第18列 |
| `counterpartyName` | 客商名称 | string | 否 | 来源 / 第19列 |
| `counterpartyAttribute` | 客商属性 | string | 否 | 来源 / 第20列 |
| `consolidationScope` | 是否合并范围内 | string | 否 | 来源 / 第21列 |
| `accountLevel1` | 一级科目 | string | 否 | 来源 / 第22列 |
| `specialName` | 专项名称 | string | 否 | 来源 / 第23列 |
| `mainCostType` | 主营成本类型 | string | 否 | 来源 / 第24列 |
| `currency` | 币种 | string | 是 | 来源 / 第25列 |
| `fxRate` | 12月平均汇率 | decimal | 否 | 来源 / 第26列 |
| `originalAmount` | 缩小金额-原币 | decimal | 否 | 来源 / 第27列 |
| `amount` | 缩小金额-本位币 | decimal | 否 | 来源 / 第28列 |
| `costBehavior` | 成本性态 | string | 否 | 来源 / 第29列 |
| `ledger` | 核算账簿编码 | string | 是 | 规范化 / 见布局 |
| `unit` | 金额单位 | string | 是 | 规范化 / 见布局 |
| `amountCurrency` | 本位币或报表金额币种 | string | 是 | 规范化 / 见布局 |

### fund_master：基金主数据

分区：`reportingCompanyId + referenceSetId`。基金主数据与公司持仓、项目快照分离；联系人是受保护原始字段。

| key | 中文名称 | 类型 | 必填 | 来源列 / 分类 |
| --- | --- | --- | --- | --- |
| `fundCategory` | 分类 | string | 否 | 来源 / 第1列 |
| `fundName` | 基金名称 | string | 否 | 来源 / 第2列 |
| `generalPartner` | GP | string | 否 | 来源 / 第3列 |
| `contact` | 联系人 | string | 否 | 来源 / 第4列 |
| `investmentDateText` | 投资时间 | string | 否 | 来源 / 第5列 |
| `fundraisingEndText` | 基金募集结束期 | string | 否 | 来源 / 第6列 |
| `investmentTermText` | 投资年限 | string | 否 | 来源 / 第7列 |
| `remainingTermText` | 基金剩余存续期 | string | 否 | 来源 / 第8列 |
| `fundSizeText` | Fund Size | string | 否 | 来源 / 第14列 |
| `paidInStatus` | 实缴情况 | string | 否 | 来源 / 第15列 |
| `fundTermText` | 基金存续期 | string | 否 | 来源 / 第16列 |
| `activeProjectsText` | 存续项目 | string | 否 | 来源 / 第17列 |
| `reportingCompanyId` | 报送公司编码 | string | 是 | 规范化 / 见布局 |
| `fundId` | 基金编码 | string | 是 | 规范化 / 见布局 |
| `referenceSetId` | 参考集编码 | string | 是 | 规范化 / 见布局 |

### fund_position：公司基金持仓快照

分区：`reportingCompanyId + fundId + asOfDate`。只在基金块锚点输出一次持仓；DPI空白为未知，文本金额不猜单位。

| key | 中文名称 | 类型 | 必填 | 来源列 / 分类 |
| --- | --- | --- | --- | --- |
| `fundCategory` | 分类 | string | 否 | 来源 / 第1列 |
| `fundName` | 基金名称 | string | 否 | 来源 / 第2列 |
| `investmentCostText` | 投资成本 | string | 否 | 来源 / 第9列 |
| `dpiText` | DPI | string | 否 | 来源 / 第10列 |
| `carryingValueText` | 账面价值 | string | 否 | 来源 / 第11列 |
| `ownershipRatioText` | 持股比例 | string | 否 | 来源 / 第12列 |
| `annualProfitImpactText` | 2025年<br>利润影响 | string | 否 | 来源 / 第13列 |
| `investmentCost` | 投资成本（确认口径） | decimal | 否 | 规范化 / 见布局 |
| `carryingValue` | 账面价值（确认口径） | decimal | 否 | 规范化 / 见布局 |
| `dpi` | DPI（确认口径） | decimal | 否 | 规范化 / 见布局 |
| `ownershipRatio` | 持股比例（确认口径） | decimal | 否 | 规范化 / 见布局 |
| `annualProfitImpact` | 年度利润影响（确认口径） | decimal | 否 | 规范化 / 见布局 |
| `reportingCompanyId` | 报送公司编码 | string | 是 | 规范化 / 见布局 |
| `fundId` | 基金编码 | string | 是 | 规范化 / 见布局 |
| `asOfDate` | 快照日期 | date | 是 | 规范化 / 见布局 |
| `currency` | 币种 | string | 是 | 规范化 / 见布局 |
| `unit` | 金额单位 | string | 是 | 规范化 / 见布局 |

### fund_project：基金项目快照

分区：`reportingCompanyId + fundId + asOfDate`。分开项目、轮次和估值粒度；小计/合计只作对账证据，禁止跨粒度直接相加。

| key | 中文名称 | 类型 | 必填 | 来源列 / 分类 |
| --- | --- | --- | --- | --- |
| `fundNarrative` | 基金原始说明 | string | 否 | 来源 / 见布局 |
| `sourceSequence` | 原始序号 | string | 否 | 来源 / 见布局 |
| `projectName` | 被投企业简称 | string | 否 | 来源 / 见布局 |
| `industry` | 行业领域 | string | 否 | 来源 / 见布局 |
| `action` | Action | string | 否 | 来源 / 见布局 |
| `statusText` | 状态 | string | 否 | 来源 / 见布局 |
| `investmentDateText` | Inv. Date | string | 否 | 来源 / 见布局 |
| `investmentCost` | Costing<br> （万元）  | decimal | 否 | 来源 / 见布局 |
| `initialValuation` | 首次投资估值<br> （万元） | decimal | 否 | 来源 / 见布局 |
| `latestValuation` | 最新估值<br> （万元） | decimal | 否 | 来源 / 见布局 |
| `ownershipText` | 最新持股比例 | string | 否 | 来源 / 见布局 |
| `heldValue` | 最新所持股权价值（万元） | decimal | 否 | 来源 / 见布局 |
| `appreciationRate` | 增值率 | decimal | 否 | 来源 / 见布局 |
| `companyDescription` | 公司简介 | string | 否 | 来源 / 见布局 |
| `latestUpdate` | 最新情况 | string | 否 | 来源 / 见布局 |
| `realizedAmount` | 已退出金额 | decimal | 否 | 来源 / 见布局 |
| `returnMultiple` | 回报倍数 | decimal | 否 | 来源 / 见布局 |
| `distributionAmount` | 分红 | decimal | 否 | 来源 / 见布局 |
| `sourceC17` | 未命名原始列17 | string | 否 | 来源 / 见布局 |
| `sourceC18` | 未命名原始列18 | string | 否 | 来源 / 见布局 |
| `roundName` | Round | string | 否 | 来源 / 见布局 |
| `shares` | 持有股数（股） | decimal | 否 | 来源 / 见布局 |
| `fairValuePerShare` | FMV/share | decimal | 否 | 来源 / 见布局 |
| `website` | 官网链接 | string | 否 | 来源 / 见布局 |
| `totalEquityValue` | 总股权价值（万） | decimal | 否 | 来源 / 见布局 |
| `priorityProjectMarker` | 重点投资项目 | string | 否 | 来源 / 第18列 |
| `investmentDateTextProject` | Inv. Date | string | 否 | 来源 / 第20列 |
| `projectCostText` | Costing | string | 否 | 来源 / 第21列 |
| `latestFairValueText` | Latest FV | string | 否 | 来源 / 第22列 |
| `multipleText` | Multiple | string | 否 | 来源 / 第23列 |
| `latestRoundDateText` | 最近一轮融资 / 时间 | string | 否 | 来源 / 第24列 |
| `latestRoundStage` | 最近一轮融资 / Stage | string | 否 | 来源 / 第25列 |
| `latestPostMoneyValuationText` | 最近一轮融资 / 投后估值 | string | 否 | 来源 / 第26列 |
| `memo` | Memo | string | 否 | 来源 / 第27列 |
| `sourceC28` | 原始未命名列28 | string | 否 | 来源 / 第28列 |
| `reportingCompanyId` | 报送公司编码 | string | 是 | 规范化 / 见布局 |
| `fundId` | 基金编码 | string | 是 | 规范化 / 见布局 |
| `projectId` | 项目编码 | string | 是 | 规范化 / 见布局 |
| `asOfDate` | 快照日期 | date | 是 | 规范化 / 见布局 |
| `currency` | 币种 | string | 是 | 规范化 / 见布局 |
| `unit` | 金额单位 | string | 是 | 规范化 / 见布局 |

### fund_round：基金投资轮次

分区：`reportingCompanyId + fundId + asOfDate`。分开项目、轮次和估值粒度；小计/合计只作对账证据，禁止跨粒度直接相加。

| key | 中文名称 | 类型 | 必填 | 来源列 / 分类 |
| --- | --- | --- | --- | --- |
| `fundNarrative` | 基金原始说明 | string | 否 | 来源 / 见布局 |
| `sourceSequence` | 原始序号 | string | 否 | 来源 / 见布局 |
| `projectName` | 被投企业简称 | string | 否 | 来源 / 见布局 |
| `industry` | 行业领域 | string | 否 | 来源 / 见布局 |
| `action` | Action | string | 否 | 来源 / 见布局 |
| `statusText` | 状态 | string | 否 | 来源 / 见布局 |
| `investmentDateText` | Inv. Date | string | 否 | 来源 / 见布局 |
| `investmentCost` | Costing<br> （万元）  | decimal | 否 | 来源 / 见布局 |
| `initialValuation` | 首次投资估值<br> （万元） | decimal | 否 | 来源 / 见布局 |
| `latestValuation` | 最新估值<br> （万元） | decimal | 否 | 来源 / 见布局 |
| `ownershipText` | 最新持股比例 | string | 否 | 来源 / 见布局 |
| `heldValue` | 最新所持股权价值（万元） | decimal | 否 | 来源 / 见布局 |
| `appreciationRate` | 增值率 | decimal | 否 | 来源 / 见布局 |
| `companyDescription` | 公司简介 | string | 否 | 来源 / 见布局 |
| `latestUpdate` | 最新情况 | string | 否 | 来源 / 见布局 |
| `realizedAmount` | 已退出金额 | decimal | 否 | 来源 / 见布局 |
| `returnMultiple` | 回报倍数 | decimal | 否 | 来源 / 见布局 |
| `distributionAmount` | 分红 | decimal | 否 | 来源 / 见布局 |
| `sourceC17` | 未命名原始列17 | string | 否 | 来源 / 见布局 |
| `sourceC18` | 未命名原始列18 | string | 否 | 来源 / 见布局 |
| `roundName` | Round | string | 否 | 来源 / 见布局 |
| `shares` | 持有股数（股） | decimal | 否 | 来源 / 见布局 |
| `fairValuePerShare` | FMV/share | decimal | 否 | 来源 / 见布局 |
| `website` | 官网链接 | string | 否 | 来源 / 见布局 |
| `totalEquityValue` | 总股权价值（万） | decimal | 否 | 来源 / 见布局 |
| `priorityProjectMarker` | 重点投资项目 | string | 否 | 来源 / 第18列 |
| `investmentDateTextProject` | Inv. Date | string | 否 | 来源 / 第20列 |
| `projectCostText` | Costing | string | 否 | 来源 / 第21列 |
| `latestFairValueText` | Latest FV | string | 否 | 来源 / 第22列 |
| `multipleText` | Multiple | string | 否 | 来源 / 第23列 |
| `latestRoundDateText` | 最近一轮融资 / 时间 | string | 否 | 来源 / 第24列 |
| `latestRoundStage` | 最近一轮融资 / Stage | string | 否 | 来源 / 第25列 |
| `latestPostMoneyValuationText` | 最近一轮融资 / 投后估值 | string | 否 | 来源 / 第26列 |
| `memo` | Memo | string | 否 | 来源 / 第27列 |
| `sourceC28` | 原始未命名列28 | string | 否 | 来源 / 第28列 |
| `reportingCompanyId` | 报送公司编码 | string | 是 | 规范化 / 见布局 |
| `fundId` | 基金编码 | string | 是 | 规范化 / 见布局 |
| `projectId` | 项目编码 | string | 是 | 规范化 / 见布局 |
| `asOfDate` | 快照日期 | date | 是 | 规范化 / 见布局 |
| `currency` | 币种 | string | 是 | 规范化 / 见布局 |
| `unit` | 金额单位 | string | 是 | 规范化 / 见布局 |

### fund_valuation：基金项目估值快照

分区：`reportingCompanyId + fundId + asOfDate`。分开项目、轮次和估值粒度；小计/合计只作对账证据，禁止跨粒度直接相加。

| key | 中文名称 | 类型 | 必填 | 来源列 / 分类 |
| --- | --- | --- | --- | --- |
| `fundNarrative` | 基金原始说明 | string | 否 | 来源 / 见布局 |
| `sourceSequence` | 原始序号 | string | 否 | 来源 / 见布局 |
| `projectName` | 被投企业简称 | string | 否 | 来源 / 见布局 |
| `industry` | 行业领域 | string | 否 | 来源 / 见布局 |
| `action` | Action | string | 否 | 来源 / 见布局 |
| `statusText` | 状态 | string | 否 | 来源 / 见布局 |
| `investmentDateText` | Inv. Date | string | 否 | 来源 / 见布局 |
| `investmentCost` | Costing<br> （万元）  | decimal | 否 | 来源 / 见布局 |
| `initialValuation` | 首次投资估值<br> （万元） | decimal | 否 | 来源 / 见布局 |
| `latestValuation` | 最新估值<br> （万元） | decimal | 否 | 来源 / 见布局 |
| `ownershipText` | 最新持股比例 | string | 否 | 来源 / 见布局 |
| `heldValue` | 最新所持股权价值（万元） | decimal | 否 | 来源 / 见布局 |
| `appreciationRate` | 增值率 | decimal | 否 | 来源 / 见布局 |
| `companyDescription` | 公司简介 | string | 否 | 来源 / 见布局 |
| `latestUpdate` | 最新情况 | string | 否 | 来源 / 见布局 |
| `realizedAmount` | 已退出金额 | decimal | 否 | 来源 / 见布局 |
| `returnMultiple` | 回报倍数 | decimal | 否 | 来源 / 见布局 |
| `distributionAmount` | 分红 | decimal | 否 | 来源 / 见布局 |
| `sourceC17` | 未命名原始列17 | string | 否 | 来源 / 见布局 |
| `sourceC18` | 未命名原始列18 | string | 否 | 来源 / 见布局 |
| `roundName` | Round | string | 否 | 来源 / 见布局 |
| `shares` | 持有股数（股） | decimal | 否 | 来源 / 见布局 |
| `fairValuePerShare` | FMV/share | decimal | 否 | 来源 / 见布局 |
| `website` | 官网链接 | string | 否 | 来源 / 见布局 |
| `totalEquityValue` | 总股权价值（万） | decimal | 否 | 来源 / 见布局 |
| `priorityProjectMarker` | 重点投资项目 | string | 否 | 来源 / 第18列 |
| `investmentDateTextProject` | Inv. Date | string | 否 | 来源 / 第20列 |
| `projectCostText` | Costing | string | 否 | 来源 / 第21列 |
| `latestFairValueText` | Latest FV | string | 否 | 来源 / 第22列 |
| `multipleText` | Multiple | string | 否 | 来源 / 第23列 |
| `latestRoundDateText` | 最近一轮融资 / 时间 | string | 否 | 来源 / 第24列 |
| `latestRoundStage` | 最近一轮融资 / Stage | string | 否 | 来源 / 第25列 |
| `latestPostMoneyValuationText` | 最近一轮融资 / 投后估值 | string | 否 | 来源 / 第26列 |
| `memo` | Memo | string | 否 | 来源 / 第27列 |
| `sourceC28` | 原始未命名列28 | string | 否 | 来源 / 第28列 |
| `reportingCompanyId` | 报送公司编码 | string | 是 | 规范化 / 见布局 |
| `fundId` | 基金编码 | string | 是 | 规范化 / 见布局 |
| `projectId` | 项目编码 | string | 是 | 规范化 / 见布局 |
| `asOfDate` | 快照日期 | date | 是 | 规范化 / 见布局 |
| `currency` | 币种 | string | 是 | 规范化 / 见布局 |
| `unit` | 金额单位 | string | 是 | 规范化 / 见布局 |

### investee_financial：被投企业分期财务

分区：`companyId + ledger + period + investeeId + periodGroup`。从持仓两个期间组分别规范化；年份必须按组明确，两组不得覆盖。

四个指标分别使用自己的币种字段，`units.metricCurrencyFields` 声明指标到币种的对应关系。现金源表头明确 RMB，因此 `cashCurrency` 固定 CNY；与显式上下文冲突时保留 CNY 并阻断。其余三个币种不能取自通用 `currency` 或现金币种。任一指标有值（包括零）时，对应币种必填；指标缺失不会要求补出该指标的币种。

| key | 中文名称 | 类型 | 必填 | 来源列 / 分类 |
| --- | --- | --- | --- | --- |
| `investeeName` | 被投资企业 | string | 否 | 来源 / 第4列 |
| `sourceMonth` | 原始月份 | string | 否 | 来源 / 见布局 |
| `cash` | 现金(RMB) | decimal | 否 | 来源 / 见布局 |
| `netAssets` | 净资产 | decimal | 否 | 来源 / 见布局 |
| `revenue` | 营业收入 | decimal | 否 | 来源 / 见布局 |
| `netProfit` | 净利润 | decimal | 否 | 来源 / 见布局 |
| `companyId` | 公司编码（已确认主数据） | string | 是 | 规范化 / 见布局 |
| `ledger` | 核算账簿编码 | string | 是 | 规范化 / 见布局 |
| `investeeId` | 被投资企业编码 | string | 是 | 规范化 / 见布局 |
| `period` | 会计期间 | period | 是 | 规范化 / 见布局 |
| `periodGroup` | 原始期间组 | integer | 是 | 规范化 / 见布局 |
| `unit` | 金额单位 | string | 是 | 规范化 / 见布局 |
| `cashCurrency` | 现金币种 | string | cash 有值时 | 规范化 / 固定 CNY |
| `netAssetsCurrency` | 净资产币种 | string | netAssets 有值时 | 规范化 / 明确上下文 |
| `revenueCurrency` | 营业收入币种 | string | revenue 有值时 | 规范化 / 明确上下文 |
| `netProfitCurrency` | 净利润币种 | string | netProfit 有值时 | 规范化 / 明确上下文 |

### investment_balance：投资月度资产余额

分区：`companyId + ledger + period`。重复方向列分别为期初/期末方向；月份缺年份时阻断；允许负数及父级科目。

| key | 中文名称 | 类型 | 必填 | 来源列 / 分类 |
| --- | --- | --- | --- | --- |
| `period` | 月份 | period | 是 | 来源 / 第1列 |
| `ledgerName` | 核算账簿名称 | string | 否 | 来源 / 第2列 |
| `accountName` | 科目名称 | string | 否 | 来源 / 第3列 |
| `counterpartyName` | 客商名称 | string | 否 | 来源 / 第4列 |
| `openingDirection` | 方向 | string | 否 | 来源 / 第5列 |
| `openingBalance` | 期初余额 | decimal | 否 | 来源 / 第6列 |
| `periodDebit` | 本期借方 | decimal | 否 | 来源 / 第7列 |
| `periodCredit` | 本期贷方 | decimal | 否 | 来源 / 第8列 |
| `cumulativeDebit` | 借方累计 | decimal | 否 | 来源 / 第9列 |
| `cumulativeCredit` | 贷方累计 | decimal | 否 | 来源 / 第10列 |
| `closingDirection` | 方向 | string | 否 | 来源 / 第11列 |
| `closingBalance` | 期末余额 | decimal | 否 | 来源 / 第12列 |
| `currency` | 币种 | string | 是 | 来源 / 第13列 |
| `fxRate` | 汇率 | decimal | 否 | 来源 / 第14列 |
| `amount` | 期末余额（人民币） | decimal | 否 | 来源 / 第15列 |
| `companyId` | 公司编码（已确认主数据） | string | 是 | 规范化 / 见布局 |
| `ledger` | 核算账簿编码 | string | 是 | 规范化 / 见布局 |
| `unit` | 金额单位 | string | 是 | 规范化 / 见布局 |
| `accountCode` | 科目编码 | string | 是 | 规范化 / 见布局 |
| `amountCurrency` | 本位币或报表金额币种 | string | 是 | 规范化 / 见布局 |

### investment_pnl：投资月度损益

分区：`companyId + ledger + period`。重复方向列分别为期初/期末方向；月份缺年份时阻断；允许负数及父级科目。

| key | 中文名称 | 类型 | 必填 | 来源列 / 分类 |
| --- | --- | --- | --- | --- |
| `period` | 月份 | period | 是 | 来源 / 第1列 |
| `ledgerName` | 核算账簿名称 | string | 否 | 来源 / 第2列 |
| `accountName` | 科目名称 | string | 否 | 来源 / 第3列 |
| `counterpartyName` | 客商名称 | string | 否 | 来源 / 第4列 |
| `openingDirection` | 方向 | string | 否 | 来源 / 第5列 |
| `openingBalance` | 期初余额 | decimal | 否 | 来源 / 第6列 |
| `periodDebit` | 本期借方 | decimal | 否 | 来源 / 第7列 |
| `periodCredit` | 本期贷方 | decimal | 否 | 来源 / 第8列 |
| `cumulativeDebit` | 借方累计 | decimal | 否 | 来源 / 第9列 |
| `cumulativeCredit` | 贷方累计 | decimal | 否 | 来源 / 第10列 |
| `closingDirection` | 方向 | string | 否 | 来源 / 第11列 |
| `closingBalance` | 期末余额 | decimal | 否 | 来源 / 第12列 |
| `originalAmount` | 本期发生（本位币） | decimal | 否 | 来源 / 第13列 |
| `currency` | 币种 | string | 是 | 来源 / 第14列 |
| `fxRate` | 汇率 | decimal | 否 | 来源 / 第15列 |
| `amount` | 本期发生（人民币） | decimal | 否 | 来源 / 第16列 |
| `companyId` | 公司编码（已确认主数据） | string | 是 | 规范化 / 见布局 |
| `ledger` | 核算账簿编码 | string | 是 | 规范化 / 见布局 |
| `unit` | 金额单位 | string | 是 | 规范化 / 见布局 |
| `accountCode` | 科目编码 | string | 是 | 规范化 / 见布局 |
| `amountCurrency` | 本位币或报表金额币种 | string | 是 | 规范化 / 见布局 |

### investment_position：投资持仓快照

分区：`companyId + ledger + asOfDate`。24个原始字段；两组同名财务数据按列位置保留，年度利润影响不按月份摊分。

| key | 中文名称 | 类型 | 必填 | 来源列 / 分类 |
| --- | --- | --- | --- | --- |
| `category` | 类别 | string | 否 | 来源 / 第1列 |
| `accountName` | 报表核算科目 | string | 否 | 来源 / 第2列 |
| `ledgerName` | 核算账簿名称 | string | 否 | 来源 / 第3列 |
| `investeeName` | 被投资企业 | string | 否 | 来源 / 第4列 |
| `ownershipRatio` | 持股比例 | decimal | 否 | 来源 / 第5列 |
| `carryingValue` | 账面价值(2025.12.31) | decimal | 否 | 来源 / 第6列 |
| `accumulatedImpairment` | 累计减值金额 | decimal | 否 | 来源 / 第7列 |
| `annualProfitImpact` | 2025年利润影响 | decimal | 否 | 来源 / 第8列 |
| `investmentIncome` | 其中：投资收益 | decimal | 否 | 来源 / 第9列 |
| `fairValueChange` | 其中：公允价值变动 | decimal | 否 | 来源 / 第10列 |
| `impairmentLoss` | 其中：资产减值损失 | decimal | 否 | 来源 / 第11列 |
| `financial1Month` | 月份 | string | 否 | 来源 / 第12列 |
| `financial1Cash` | 现金(RMB) | decimal | 否 | 来源 / 第13列 |
| `financial1NetAssets` | 净资产 | decimal | 否 | 来源 / 第14列 |
| `financial1Revenue` | 营业收入 | decimal | 否 | 来源 / 第15列 |
| `financial1NetProfit` | 净利润 | decimal | 否 | 来源 / 第16列 |
| `financial2Month` | 月份 | string | 否 | 来源 / 第17列 |
| `financial2Cash` | 现金(RMB) | decimal | 否 | 来源 / 第18列 |
| `financial2NetAssets` | 净资产 | decimal | 否 | 来源 / 第19列 |
| `financial2Revenue` | 营业收入 | decimal | 否 | 来源 / 第20列 |
| `financial2NetProfit` | 净利润 | decimal | 否 | 来源 / 第21列 |
| `insufficientCashFlag` | 现金流不足 | string | 否 | 来源 / 第22列 |
| `revenueDeclineFlag` | 收入大幅下滑 | string | 否 | 来源 / 第23列 |
| `negativeNetAssetsFlag` | 净资产为负 | string | 否 | 来源 / 第24列 |
| `companyId` | 公司编码（已确认主数据） | string | 是 | 规范化 / 见布局 |
| `ledger` | 核算账簿编码 | string | 是 | 规范化 / 见布局 |
| `asOfDate` | 快照日期 | date | 是 | 规范化 / 见布局 |
| `currency` | 币种 | string | 是 | 规范化 / 见布局 |
| `unit` | 金额单位 | string | 是 | 规范化 / 见布局 |
| `investeeId` | 被投资企业编码 | string | 是 | 规范化 / 见布局 |

### revenue_cost：收入成本明细

分区：`companyId + ledger + period`。23个原始字段；原始关系、原始游戏分类与计算/人工覆盖字段独立保留。

| key | 中文名称 | 类型 | 必填 | 来源列 / 分类 |
| --- | --- | --- | --- | --- |
| `period` | 会计期 | period | 是 | 来源 / 第1列 |
| `accountName` | 会计科目 | string | 否 | 来源 / 第2列 |
| `companyId` | 公司编码 | string | 是 | 来源 / 第3列 |
| `companyName` | 公司名称 | string | 否 | 来源 / 第4列 |
| `accountCode` | 科目编码 | string | 是 | 来源 / 第5列 |
| `category` | 类型 | string | 否 | 来源 / 第6列 |
| `counterpartyId` | 客商编码 | string | 否 | 来源 / 第7列 |
| `counterpartyName` | 客户名称 | string | 否 | 来源 / 第8列 |
| `customerRegion` | 客户区域 | string | 否 | 来源 / 第9列 |
| `originalRelationship` | 关联方 | string | 否 | 来源 / 第10列 |
| `projectId` | 游戏项目编码 | string | 否 | 来源 / 第11列 |
| `projectName` | 游戏名称 | string | 否 | 来源 / 第12列 |
| `originalGameClassification` | 游戏分类 | string | 否 | 来源 / 第13列 |
| `operationMode` | 运营方式 | string | 否 | 来源 / 第14列 |
| `channelMode` | 渠道方式 | string | 否 | 来源 / 第15列 |
| `currency` | 币种 | string | 是 | 来源 / 第16列 |
| `currencyName` | 币种名称 | string | 否 | 来源 / 第17列 |
| `originalAmount` | 本位币金额 | decimal | 否 | 来源 / 第18列 |
| `amount` | 人民币金额 | decimal | 否 | 来源 / 第19列 |
| `fxRate` | 汇率 | decimal | 否 | 来源 / 第20列 |
| `mappedRelationship` | 关联关系 | string | 否 | 来源 / 第21列 |
| `mappedGameType` | 游戏类型 | string | 否 | 来源 / 第22列 |
| `mappedRegion` | 区域 | string | 否 | 来源 / 第23列 |
| `ledger` | 核算账簿编码 | string | 是 | 规范化 / 见布局 |
| `unit` | 金额单位 | string | 是 | 规范化 / 见布局 |
| `amountCurrency` | 本位币或报表金额币种 | string | 是 | 规范化 / 见布局 |
