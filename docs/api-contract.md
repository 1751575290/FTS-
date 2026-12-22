# FTS API and implementation contracts

## Dataset version management

`GET /data-versions?module=&dataset=&companyId=&includeDeleted=false&page=1&pageSize=20` returns `{items,total,page,pageSize}`. Requires imports permission plus the business module and **all** companies in each version; partly unauthorized versions are omitted entirely. Explicit dataset/module/company filters recheck permission. Each record includes `id,dataset,datasetName,module,versionNumber,operation,publishedAt,publishedByName,rowCount,companies,periods,status,sourceVersionId,filename,reason,canDelete,canRestore,deletedAt,deletedByName,deletionReason`. Status is ACTIVE, PARTIAL, HISTORICAL or DELETED. Numbering is monotonic per dataset, including deleted versions.

`GET /data-versions/{id}` returns metadata plus `scopes`, exact source `query` (companyIds + immutable versionIds), and `expectedRevision`. A version covers the partitions changed by that import/restore, not unrelated companies/periods. `POST /data-versions/{id}/restore {expectedRevision,reason}` requires MAINTAINER/ADMIN, atomically restores those partitions and creates a new version; source facts and other scopes remain unchanged. Locked months, deleted versions and stale confirmation tokens return 409. Reference datasets also append synchronized master-record versions.

`POST /data-versions/delete {ids,reason}` accepts 1–100 distinct IDs and a nonblank reason of at most 2000 characters. Requires MAINTAINER/ADMIN and all version scopes; bulk deletion is atomic. Active/partially active versions return 409. Deletion appends a tombstone and company-scoped audit records; immutable facts and existing published/export snapshots are retained. Deleted versions remain inspectable through includeDeleted, but cannot be restored. Import application and restoration record the actual publisher, timestamp, row count and partition membership transactionally.

## Transport

Base `/api`. JSON uses camelCase, UUID/string identifiers, `YYYY-MM` periods, ISO instants and decimal strings. Successful responses are the object itself; pagination is `{items,total,page,pageSize}`. Errors are RFC-style `{status,code,title,detail,traceId,fieldErrors?}`. Invalid user input=400/422; unauthenticated=401; forbidden=403; stale version/closed month=409. One-based pages; max pageSize=100. Download routes return files with safe Content-Disposition.

Session login uses an HttpOnly cookie; CSRF protection applies to mutations. `GET /auth/csrf` provides the CSRF token/header name. `POST /auth/login {username,password}`, `POST /auth/logout`, `GET /auth/me` -> `{id,username,displayName,roles,companyIds,modules,companies:[{id,name}]}`. Login and me both include the current names of only the user's authorized companies, including historical/inactive companies still authorized. This display directory requires an authenticated session, not master-data module access; it does not grant access to master records. Filtering continues to submit stable `companyIds`, never names. Clients tolerate older sessions without `companies` and explicitly label missing names. No default production password: bootstrap admin uses environment variables, demo profile gets a generated local secret in an ignored file.

Missing/invalid CSRF returns HTTP 403 with `code=CSRF_INVALID`, distinct from normal permission denial. A client clears cached CSRF/session state on 401; after CSRF_INVALID it can refresh the token and check login state but must not silently replay a business mutation.

The existing computed `admin` boolean is retained in login/me responses for compatibility; server authorization continues to use the current grants and roles.

Modules: `revenue`, `expense`, `investment`, `master`, `imports`, `releases`, `admin`; prototypes `consolidation`, `entities`, `impairment`, `tax`, `risk`. Functional datasets initially `expense`, `revenue_cost`, `investment_position`, `investment_pnl`, `investment_balance`, `investee_financial`, `fund_master`, `fund_position`, `fund_project`, `fund_round`, `fund_valuation`, `account_chart`. Each is a named versioned template, never inferred with AI.

## Shared Java boundaries

Package root `com.youzu.fts`; packages `auth`, `common`, `master`, `imports`, `datasets`, `analytics`, `releases`, `views`, `exports`.

Shared `CurrentUser` provides `UUID id()`, `boolean isAdmin()`, `Set<String> roles()`, `Set<String> companyIds()`, `Set<String> modules()`. `AccessPolicy.currentUser()`, `requireModule(String)`, `requireCompany(String)`, `requireCompanies(Collection<String>)`, `requireRole(String...)` are the only authorization boundary. Domain services may add stricter checks. `Company` IDs are stable codes represented as strings. Role values `ADMIN`, `MAINTAINER`, `REVIEWER`, `VIEWER`.

`ApiException(int status,String code,String message)` is translated centrally. Inject `JdbcTemplate` / `NamedParameterJdbcTemplate`, `Clock`, Jackson `ObjectMapper`, and application-configured storage root. Worker calls use captured user/grant context and revalidate grants before activation/download; never simulate a permissive logged-in user.

Concrete client shapes: CSRF is `{token,headerName}`. Dataset catalog entries are `{id,name,module,description,fields,partitionFields}`. Saved views return `{id,name,module,configuration,version,createdAt,updatedAt}`. Export job detail is `{id,dataset,status,totalRows,progress,createdAt,finishedAt,filename,error,canDownload}` with states `QUEUED,RUNNING,READY,FAILED`. Import detail includes `expectedRevision`, an opaque string binding the entire declared partition/version preview; clients return it unmodified when applying. Empty or stale tokens cannot activate data.

## Imports and templates

2026-12-18 review addition: `POST /imports/{id}/return {reason}` returns the updated batch. Requires REVIEWER/ADMIN plus current imports, dataset module and every batch company grant. Only completed, unapplied READY/INVALID batches may be returned. Reason is required (1–1000 trimmed characters). The transaction serializes with apply on the batch row; a concurrent apply/return has one winner. RETURNED is a terminal batch state: cannot apply, cannot overwrite its review reason, and workers do not reprocess it. Use the existing `revisionOf` upload to correct data in a new batch. Original file, parsed rows, issues, prior active partitions and history remain intact.

Batch detail/list now include `canReturn`, `returnReason`, `returnedBy`, `returnedAt` (ISO instant). Returned batches remain readable/downloadable subject to existing complete source-scope checks. Invalid role/scope -> 403; missing/invalid reason -> 400 `RETURN_REASON_REQUIRED`; incompatible state -> 409 `BATCH_NOT_RETURNABLE`. `IMPORT_RETURNED` audit stores the reason and previous state. No financial formula, import partition key or active-version semantics changed.

- `GET /templates` -> template catalog `{id,name,module,dataset,version,description,status,fieldCount}`.
- `GET /templates/{id}` -> manifest with fields `{key,label,type,required,sourceColumn?,derived?,description?,allowedValues?}` and partition fields, units and instructions.
- `GET /templates/{id}/download` -> XLSX with visible instructions, machine metadata sheet, fixed header and synthetic example on separate sheet.
- `POST /imports` multipart `file,templateId,templateVersion,companyId?,period?,revisionOf?`, Idempotency-Key -> batch (202).
- `GET /imports` filters status/module/template/company/period -> paginated batches.
- `GET /imports/{id}` -> `{id,filename,templateId,templateVersion,module,dataset,status,stage,progress,totalRows,validRows,errorRows,warningRows,createdAt,finishedAt,partitions,revisionOf,appliedAt,canApply,blockingReason}`.
- `GET /imports/{id}/issues` filters severity/code/sheet/row -> issues `{id,severity,code,sheet,row,column,field,label,sourceValue,message,suggestion}`.
- `GET /imports/{id}/preview` -> paginated source/normalized rows; include issue indicators. Optional exact `sheet,row` filters support error-to-source navigation.
- `GET /imports/{id}/source`, `GET /imports/{id}/feedback` -> authorized downloads.

Import list/detail responses expose `canDownloadSource`, `canDownloadFeedback` and nullable `downloadBlockingReason`. Clients disable unavailable downloads and show the reason. Arbitrary extra instructions/examples/metadata are never trusted as company-scope evidence; if the whole workbook's scope cannot be verified, complete original/annotated workbook downloads are denied. Authorized facts and structured issue lists remain readable, and the original bytes stay preserved server-side. Fixed server-generated auxiliary pages are verified against their template version. Locally normalized legacy evidence is explicitly unverified and cannot grant permission to download hidden source evidence.
- `POST /imports/{id}/apply {expectedRevision}` -> applied batch or 409. All partitions activate atomically.

States `QUEUED,PARSING,VALIDATING,READY,INVALID,APPLYING,APPLIED,FAILED`. Parsing rows and issues are batched into immutable batch-scoped records. A lease-recoverable job row owns the active stage. Only APPLIED data is visible in draft facts. Domain facts retain `batch_id,row_number,sheet_name,partition_id`, typed dimensions and `raw_values`/`normalized_values` JSONB. Keep full original source cells in protected source file plus indexed row payload; never retain only the displayed projection.

Preview rows are `{id,sheet,row,sourceValues,normalizedValues,hasErrors,hasWarnings}`. Value maps use field keys. Detailed raw cell evidence (type, formula, cached value, column) is preserved in `fts_import_row.raw_values` and returned as lineage `cellEvidence`; no formula evaluator is used. Template versions and sourceColumn are numbers. The normalized monthly `amountCurrency` is distinct from the original source `currency`: expense base currency requires confirmed ledger context, while explicit RMB source columns can map deterministically to CNY. Typed `fts_data_row.currency` means the currency of projected `amount`; `original_currency` belongs to `original_amount`. The global query currency selects reporting currency. Never aggregate original amounts across original currencies or group base amounts by original currency.

Partition defaults: monthly datasets `dataset + companyId + ledger + period` where ledger is explicit when applicable; all currencies in that partition belong to the same snapshot. Fund project/round/valuation uses `dataset + reportingCompanyId + fundId + asOfDate`. Chart and fund masters are versioned reference sets, not empty clearing operations. Manifest controls all required partition fields.

## Data and analytics

- `GET /datasets` -> authorized dataset catalog.
- `POST /datasets/{dataset}/query` with `{companyIds,periodFrom,periodTo,currency,releaseId?,versionIds?,revenueSource?,filters:[{field,operator,value}],sort:[{field,direction}],page,pageSize}` -> `{items,total,page,pageSize,columns,totals,version,versionIds,readiness}`.
- Row `{id,batchId,sheet,row,values,sourceValues?}`; columns from template manifest. Supported operators `eq,in,contains,gte,lte`; allowlist per field. Raw/normalized field distinction is explicit.
- `GET /datasets/{dataset}/rows/{id}/lineage` -> original values, normalized values, batch and rules. Re-check current access.
- `POST /analytics/{module}/query` same scope/filter with `{metricIds,dimension,comparison}` -> `{version,scope,readiness,metrics:[{key,label,value,unit,status,definition,sourceDatasets}],series,breakdowns,table}`. Charts consume aggregate rows; no hidden full-file response. No currency conversion without explicit confirmed FX policy.

Optional `versionIds` pins authorized immutable dataset versions for dashboard drilldown; a release further constrains pins to its manifest. Empty pins select no facts. Snapshot drilldown clears monthly range filters and uses the pinned latest snapshots. Analytics details and rule configuration are in `docs/analytics-contract.md`.

The detail browser copies the response's exact `versionIds` (including an empty array) into its export request along with the displayed query. This does not pin subsequent live table refreshes. Existing export clients may still explicitly request a fresh snapshot by omitting versionIds.

For `revenue_cost` query and export only, `revenueSource: {metric: "revenue"|"cost"|"grossProfit"|"grossMargin", ruleVersionIds: UUID[]}` selects the contributing rows from the pinned `versionIds` or `releaseId`. Supply only `revenue-classification` and `cost-source` references from the matching card, chart or comparison rule versions. The server uses authorized, validated rule versions per company, checks release membership and fails closed on missing or ambiguous rules. It adds read-only row fields `sourceKind` (营业收入/营业成本) and `metricContribution` (signed reporting amount, costs subtracted for gross profit and margin), preserving original row values. These computed fields cannot be used as raw filters or sort keys. In this mode only, monetary totals use `metricContribution` by reporting currency and unit, with `revenue`, `cost` and `grossMargin` (%) for reconciliation on derived metrics. Missing or zero denominators have no margin. XLSX details label the two additional fields as 指标分类 and either 毛利贡献 (gross profit or margin) or 计入金额 (revenue or cost). The notes retain the grouped reconciliation. Regular dataset results retain the totals below.

Dataset results also expose `totalsByCurrency: [{currency,unit,kind:'REPORTING'|'ORIGINAL',totals:{field:decimalString|null}}]`. REPORTING amount and ORIGINAL originalAmount have distinct groups. Flat totals are populated only for homogeneous reporting currency/unit scopes; mixed scopes return null monetary totals and a readiness explanation. Browser code never adds these groups together.

## Monthly releases

- `GET /releases/checklist?companyId&period` -> `{companyId,period,asOfDate,status,ready,requirementsConfigured,datasets:[{id,name,module,required,status,partitions}],missingRules:[{key,status}],rules,currentVersions:{partitions},expectedVersions,latestRelease,blockingReasons}`. Dataset `required` is a boolean distinguishing mandatory completeness from other existing applicable data. `status` is DRAFT/LOCKED; `asOfDate` is the month-end cutoff; `latestRelease` is null or a release summary. The opaque SHA-256 `expectedVersions` binds the declared company/month, month state, latest rule versions and all selected immutable partition versions, including nonrequired existing datasets; return it unmodified when publishing.
- `POST /releases {companyId,period,note,expectedVersions}` -> HTTP 201 immutable release `{id,companyId,period,note,manifest,ruleVersions,publishedBy,publishedAt,status}`. REVIEWER/ADMIN, releases module, company and every required or existing applicable dataset module grant are required. A partial module grant fails with 403 instead of silently omitting company data. Missing completeness/rules=422; stale token or locked month=409.
- `GET /releases?companyId=&period=&page=1&pageSize=50` -> paginated authorized history; `GET /releases/{id}` -> the same release shape. `status` is LOCKED only for the currently locked latest release, otherwise HISTORICAL.
- `POST /releases/{id}/reopen {reason}` -> `{id,companyId,period,status:'DRAFT',reason,reopenedAt}`. REVIEWER/ADMIN only, nonblank reason required. Only the current latest locked release may be reopened; attempting an older release returns 409. Reopening appends an audit event and preserves the original immutable snapshot.

The latest company rule with key `monthly-requirements` must be ACTIVE and contain `requiredDatasets:[datasetId,...]` (nonempty) and `requiredRules:[ruleKey,...]`. No configuration means no inferred completeness. Configured requiredRules are additional requirements: intrinsic dependencies are always included for required or existing applicable datasets (`revenue_cost` requires `revenue-classification` and `cost-source`; `investment_pnl` requires `investment-pnl`). Each dependency must have a latest ACTIVE version with valid configuration; an older ACTIVE row never overrides a later PENDING/DISABLED row. Every selected revenue_cost classification value must belong to that company's confirmed revenue/cost sets; unknown or null values mark the dataset PENDING and block publication with 422. The `revenue-classification` configuration accepts `classificationField: "category" | "accountCode"` (omitted defaults to `category` for existing rules). `revenueCategories` and `costCategories` hold exact values of that field; account codes are not prefix matches. Both sets must be nonempty and disjoint, and `revenueSign`/`costSign` must be 1 or -1. Unsupported fields keep analytics and publication pending. Superseded versions, other months and other companies are excluded from that check. The release pins the latest version of every company rule, including PENDING/DISABLED records, as `ruleVersions:[{companyId,ruleKey,versionId,version}]`; `versionId` identifies `fts_rule_version.id`.

`manifest` contains `{partitions:[{partitionId,versionId,dataset,companyId,asOfDate?}],asOfDate}` for all existing applicable company datasets. `requiredDatasets` defines which missing datasets block publication, not which existing facts may be omitted; missing nonrequired datasets do not block, but any existing selected data that is unready does. Monthly data uses the exact month. Snapshot data selects the latest active snapshot at or before month end per dataset/company/ledger/fund/reference-set grain; actual snapshot dates accompany the partition references and earlier snapshots are not added together. Reference datasets pin their current active reference sets. All selected versions participate in the preview token, lock set and immutable release.

Publication and import application lock in this order: sorted `company-data|companyId`, sorted `month|companyId|YYYY-MM`, sorted `partition|keyHash`, using PostgreSQL transaction advisory locks on `hashtextextended(key,0)`. Publication briefly prevents concurrent rule-version insertion while checking/pinning rules. Snapshot imports conservatively reject when any same-company locked month is at or after the snapshot month; those affected months must be reopened before applying the revision.

## Master data, configuration, views and exports

- `GET /exports?status=&page=1&pageSize=50` -> `{items,total,page,pageSize}` of the authenticated user's export jobs across currently authorized modules. Items use the same public summary as `GET /exports/{id}`. Apply owner, module, full company scope and published-version access checks before counting and paging; never return another user's jobs or filesystem paths. Optional status: QUEUED/RUNNING/READY/FAILED. Maximum page size 100. Download continues to revalidate current scope separately.

- `GET /master/{type}` query/page (types companies/accounts/counterparties/projects/departments/funds/mappings/rules); `POST /master/{type}` and `PUT /master/{type}/{id}` create a new effective version with reason rather than destructive historical rewrite. Account tree supports more than four levels.
- `GET /views?module=&page=1&pageSize=50` -> paginated private views; `GET /views/{id}` -> one owned view. `POST /views {name,module,configuration}` -> 201. `PUT /views/{id} {name,module,configuration,expectedVersion}` -> 200; stale version=409. `DELETE /views/{id}` -> 204. All authenticated roles may manage their own views, subject to current module/company grants; another owner sees 404. Response `{id,name,module,configuration,version,createdAt,updatedAt}`.
- Saved-view configuration allows only `dataset`, `query`, `columns`, `metricIds`, `dimension`, `comparison`, `widgetPreferences`. Query uses the contracted DataQuery fields, including optional `versionIds`; pinned versionIds require an explicit configuration.dataset. Columns/metricIds are string arrays and widgetPreferences contains presentation preferences only. No SQL or user calculations. An omitted/empty company list on save captures the current nonempty authorized companies; no current company scope returns 403. Legacy stored empty/unspecified scopes return 409 on load and are excluded from listing, so later grants cannot expand their meaning. Explicit company scope and release/version grants are checked again on load; revoked scope cannot silently widen the saved query.
- `POST /exports {dataset,query}` -> HTTP 202 persistent private export job. `GET /exports/{id}` -> `{id,dataset,status,totalRows,progress,createdAt,finishedAt,filename,error,canDownload}`; status is QUEUED/RUNNING/READY/FAILED. `GET /exports/{id}/download` returns XLSX only when READY and revalidates current owner/module/company/version scope; another owner sees 404. The request pins the resolved company scope and immutable versions before enqueue. Export uses the same server-side filters and sorting as the row browser, ignores page/pageSize, and writes the complete filtered result. XLSX opens on the first `数据明细` sheet, whose columns use dataset field labels and readable source identifiers; additional detail sheets precede the final `导出说明` sheet. Workbook metadata preserves filters, currency/unit groups, all pinned versions and generation timestamp; long metadata continues across labeled rows without truncation. Worker lease recovery is idempotent, and exhausted retries end the export as FAILED.
- `GET/POST /admin/users`, `PUT /admin/users/{id}`; roles/grants and password reset require ADMIN; secrets never returned.
- `GET /audit-events` authorized filters; security-sensitive writes and business transitions append audit events.

## Revenue analysis additions (December 2026)

`POST /analytics/revenue/query` accepts optional `versionIds` using DataQuery's exact version semantics, including an explicit empty list. Version IDs fix a single dataset; expenseRatio and multi-dataset investment selections with versionIds return `400 MULTI_DATASET_FIXED_SCOPE`. Multi-dataset released queries remain supported. Fixed sources/releases return PENDING comparison until an explicit comparable-version selection is supported; they never compare a partial pinned selection to a wider active period.

Revenue dimension `projectRegion` groups `(projectName,mappedRegion)` in PostgreSQL. Returned rows include `dimensionKey` (opaque tuple identity), a display `dimension`, and `dimensionFilters` (the two exact `eq` filters, retaining nulls). Pass the filters to source queries; do not split human-readable labels. Plain dimensions are unchanged.

Revenue/cost breakdowns include `share` (percentage decimal string or null) and `shareStatus`; the denominator is the full same-currency/source-unit total before the 200-group chart limit. Missing data/rules remain PENDING; only a known, complete zero denominator is UNDEFINED. Nonperiod revenue/cost groups sort by precise amount descending; periods remain chronological.

Revenue dimension/trend rows include `comparison` with `status`, `value`, `change`, `changeRate`, and corresponding prior `dimension`. Missing comparable groups are not inferred as zero. Gross-margin change is in percentage points; changeRate uses the absolute previous value. Truncated comparisons remain PENDING. The response also exposes `comparisonScope`, `comparisonSourceVersions`, `comparisonRuleVersions`; use those exact versions/periods for prior-row drilldown, never current-source versions.

For projectName/projectRegion and a selected grossProfit metric, `lossProjectsStatus` and `lossProjects` expose negative gross-profit groups only when the complete grouping is ready. Truncated or incomplete results return PENDING and no formal loss list. Unassigned costs remain their own null-project group; no allocation or anomaly threshold is inferred. Source scope, authorization, decimal-string transport, immutable versions and snapshot FX are unchanged.

## Shared SQL contract (coordinator-owned)

Use UUID primary keys for transactional rows, string codes for master IDs, `timestamptz`, `numeric`, JSONB for full source payload and manifest. Core migration `V001__platform.sql` owns `fts_user`, `fts_user_role`, `fts_user_company`, `fts_user_module`, `fts_company`, `fts_audit_event`, `fts_master_record`, `fts_rule_version`, `fts_saved_view`, `fts_month_state`, `fts_month_release`.

Import migration `V002__imports.sql` owns `fts_template`, `fts_import_batch`, `fts_import_row`, `fts_import_issue`, `fts_data_partition`, `fts_partition_version`, `fts_data_row`, `fts_job`, `fts_export`. `fts_data_row` is a typed analytical projection of an immutable import row: `dataset,company_id,ledger,period,as_of_date,currency,account_code,account_name,counterparty_id,counterparty_name,project_id,project_name,department_id,department_name,fund_id,category,amount,original_amount,fx_rate,unit,values_json,source_values_json,batch_id,sheet_name,row_number,partition_version_id`. Index scope/version/dataset/period and common dimensions; explicitly retain all original domain fields in named JSON keys and expose them through template columns. Separate position/project/round grains use their dataset IDs and cannot be blindly unioned.

Module agents must synchronize exact table columns before accessing another module's tables. Core and import schema owners publish their complete SQL definitions before dependent analytics code. No feature may bypass active partition version joins.

## Tax source observations (2026-12)

`POST /api/tax/{dataset}/query` accepts the existing `DataQuery` for `tax_observation` or `tax_case` only. All company/module authorization and active/released/pinned version validation are inherited from `QueryScope`. Response extends the dataset query response with `chartRows: DataRow[]`, `chartTruncated: boolean`, `versionIds: UUID[]`, and `dataMode: "SOURCE_VALUES"`. The service resolves versions once for the table and chart. Up to 200 matching records are returned in full for the chart regardless of table pagination; above 200, `chartRows=[]` and `chartTruncated=true`. Export through the existing `/api/exports` with the same filters and returned version IDs. Normal row-lineage endpoints remain available.

POST `/api/tax/tax_observation/query` additionally returns `summary` over the entire pinned selection, grouped by period, report, metric, category, currency, unit, sourcePeriod and basis. Each group includes companies (distinct count), missing (null count), status and decimal-string value. Duplicate company rows, missing values, percentages and incompatible units yield null. Above 500 groups, summaryTruncated is true and summary is empty. These sums are for reconciliation only.

`tax_observation-v1`: companyId, period, report, metric, category, nullable decimal-string value, currency, unit, sourcePeriod, sourceFile, sourceSheet, sourceCell, basis. Report/metric combinations are fixed; the service does not calculate tax metrics or aggregate unlike observations. Unit may explicitly be `未确认`; such observations cannot be used for comparative plots or proportions. Value never projects into the generic `amount` total.

`tax_case-v1`: companyId, period, caseId, category, description, nullable owner, status, nullable occurredOn/dueOn/milestone, and the same source provenance fields. A duplicate company/period/caseId in one batch blocks activation. Dates/statuses are source facts, not inferred deadlines or risk conclusions. Chart counts from tax_observation are not implicitly recomputed from tax_case across unconfirmed reporting periods.

Both fixed templates replace only included company/report-month partitions and preserve all prior versions. Existing blocking validation, preview, return, revision, apply and source evidence endpoints apply. There is no tax demo API: client demo fixtures are synthetic, separately labeled, and never serve as fallback for real query errors or empty source records.
# 收入分析指标卡双比较（2026-12）

收入指标 comparisons 始终提供 previous-year，仅当卡片统计范围为单月时提供 previous-period。比较在同一次只读事务中读取，none 关闭图表比较。

顶层 `cardComparisonSources[mode]` 返回基期 `sourceVersions`、`ruleVersions`、`scope`，以及比较本期的 `currentSourceVersions`、`currentRuleVersions`、`currentScope`，供追溯。固定发布／源版本不扩大到活动基期，比较标为 PENDING；缺少完整期间或可比数据也为 PENDING。零基期的 changeRate 为 null，毛利率 change 为百分点。

收入、成本、毛利、毛利率按实际统计范围比较。单月支持上月同期和上年同期，多月只支持上年同期。旧多月 previous-period 请求统一切换为 previous-year。单月环比两期都有数据而公司集合不同时，按各月实际覆盖合计计算，顶层 companyCoverageNotice 提示差异。基期为零保留变动额，增长率为 null。基期整月无记录、共同公司账簿或币种单位不一致、同比期间覆盖缺失时仍阻止比较，保留来源追溯。费用和投资的比较规则不变。
# Revenue dimension ordering

Revenue additionally accepts `dimensionSort: none | value | change | changeRate | dimension` and `dimensionSortMetric: revenue | cost | grossProfit | grossMargin`, together with `dimensionOrder: asc | desc`. Explicit `none` cancels user ranking: all metrics use stable dimension identity (project code for project groupings), currency and source unit order, independently of metric values or `dimensionOrder`. The workspace omits `dimensionOrder` when cancelled and retains `none` across cards, filters and restored state. Comparative sorts use the requested comparison (the workspace uses prior year). Sorting uses exact server decimals after complete grouping, derivation and comparison; unavailable values stay last. All displayed metrics follow the selected metric's group order. Monthly sequences stay chronological. The server bounds intermediate aggregate groups; if that bound is exceeded it rejects the ranked query and asks for narrower filters. Display truncation happens after ranking and does not invalidate a complete row comparison. No source facts are sent to the browser for sorting.

`dimensionOrder` defaults to `desc`. Totals and contribution shares use the complete authorized range. This does not change source-row `sort` or version scope. For revenue, up to 10,000 aggregate groups are read before deriving and ranking all four metrics; exceeding this bound rejects the request instead of ranking a partial input. The displayed 200 groups are selected from the union of metric keys, so cost-only and unassigned groups are not lost. A display limit alone does not suppress a valid derived comparison; incomplete input coverage still does.

### Project hierarchy and comparative display (2026-12-21)

Revenue `projectName` now means project-code grouping: the first five characters of `projectId`, never name-based identity. `projectRegion` groups full project ID plus mapped region. Missing codes remain an explicit missing-code bucket. Display names come only from authorized source rows; the exact five-digit parent name takes precedence over a regional alias. `dimensionKey`, `projectGroup`, optional `projectId`, and `dimensionFilters` describe identity and exact drilldown. The revenue-only virtual string filter `projectGroup` is accepted by analysis, source query and export using the same first-five-character expression.

For revenue analysis, virtual `projectCode` trims IDs and treats blanks as null for grouping and drilldown filtering; source cells and the ordinary `projectId` field remain unchanged. This grouping policy is enabled only in the revenue workspace. Expense ratio's existing project-name and project-ID joins are preserved.

For revenue `projectName` rows, `projectChildCount` is the number of distinct current project-code and mapped-region pairs for that metric, currency and source unit, before expansion or display limits. Profit and margin use the union of income and cost pairs. A missing parent code has zero expandable children. Only counts above one enable the region toggle.

Revenue queries optionally accept `expandedProjects` (maximum 20 distinct nonblank project prefixes of at most five characters) for `projectName` only. The response adds `projectChildren` and `projectChildrenTruncated`, calculated on the server inside the same read transaction and original company/period/version/comparison scope; children never alter parent totals. Missing or incomplete child data does not substitute zero for a parent. Both parent and child margins are calculated from summed profit/revenue, never averaged. `previous-period` is available only for single months.

### Original revenue workbook compatibility

The existing upload API also accepts the explicitly declared `revenue_cost-v1` source layout. It requires the manifest's main-sheet ordinal, exact header signature and column positions. Workbooks containing `数据` or `_fts_metadata` continue through standard template validation. Only the declared main sheet produces facts; the original workbook, original cells, formulas and cached results are preserved.

For this approved format, `YYYYMM` periods normalize to `YYYY-MM`; the confirmed defaults are `ledger=基准账簿`, `unit=元`, `amountCurrency=CNY`. Neither company nor reporting-company codes may be filled from upload defaults. Missing required company codes and missing financial formula caches remain blocking. Optional mapping Excel errors and counterparty `N/A` remain traceable missing values with warnings; no mapping or FX formula is executed. Extra populated columns block instead of disappearing. Auxiliary sheets remain unverified for company scope, so whole-workbook source/feedback download stays denied; authorized previews and the independent failed-row Excel remain available. Existing duplicate review, explicit overwrite confirmation and atomic whole-batch activation apply unchanged.

### 导入结果核对（2026-12-18）
- 相同原文件允许创建新的校验批次；相同幂等键仍返回同一批次。上传和校验不直接改变生效数据。
- 批次新增 `requiresOverwriteConfirmation`、`fieldLabels`；已有版本或文件内重复需用户确认。`POST /imports/{id}/apply` 接受 `overwriteConfirmed`，未确认时返回 `409 OVERWRITE_CONFIRMATION_REQUIRED`；继续校验 `expectedRevision`，原子覆盖文件包含的完整分区，保留其他范围和历史。
- `GET /imports/{id}/preview` 增加服务端 `result=errors|valid`、`change=duplicate|new|replacement|fileDuplicate` 筛选。行返回 `changeType=DUPLICATE|NEW|UNRESOLVED`、`replacesPartition`、`fileDuplicate`、`importResult=SUCCESS|ERROR|PENDING`、`errors`。重复按校验时保存的版本和完整规范值一致判断；NEW 指没有完全相同的内容，覆盖范围内可能是修改或新增，不推断未经确认的业务唯一键。
- `GET /imports/{id}/existing?partition={keyHash}` 分页查看本批次覆盖范围的原版本明细；省略 partition 为所有受影响的原版本。相同批次及公司权限检查，不能任意指定版本读取。
- 反馈 Excel 在原始数据与校验问题页之外增加“失败数据”页：错误行的原字段、原位置、失败原因和修改建议。全量覆盖仍需修正完整数据文件后上传；反馈下载继续遵守完整来源公司范围授权。
- `GET /imports/{id}/failures` 独立导出“失败数据与原因.xlsx”，只含已解析且有错误的来源行、完整原字段、原位置和失败原因。`canDownloadFailedRows` 独立于整本原件/反馈授权；批次权限、公司范围及非拥有者来源核验照常检查，生成前后及分页时复核授权。允许拥有者下载自己提交的未知公司错误行，不包含任何附属工作表或旧业务数据。无错误行返回 `404 NO_FAILED_ROWS`。
- 新上传入口提交 autoApplyNew，完成校验后由后台执行新增数据的自动生效。既有数据的覆盖仍需显式确认。详见[导入与审计](import-p1.md)。

### 收入成本取消聚合维度（2026-12-18）
`POST /analytics/revenue/query` 支持显式 `dimension: "none"`，表示不按业务维度拆组，展示所选范围整体指标。继续按币种、单位分别计算，不混加；table/breakdowns 每个指标及币种单位一条“所选范围”，series 为空，不偷偷恢复月度聚合。公司、期间、filters、releaseId/versionIds 与同比环比口径保持原有规则。省略 dimension 继续使用旧默认行为，其他模块维度行为不变。

### 收入仪表盘默认期间（2026-12-18）

收入分析可传 `periodMode: "latest-year"`。仅在未提供起止期间且非发布／固定版本时，从授权活动版本内、符合当前筛选的实际数据取得最新月份。`metrics` 使用该月金额、上年同月同比及上月环比；`series/table/breakdowns` 使用该年1月至最新数据月。显式期间或 `periodMode: "selected"` 按所选范围汇总卡片、同范围分月绘图；累计同比为上年同范围，多月不提供月环比。省略 periodMode 保持原接口语义。

收入响应增加 `metricScope`、`metricSourceVersions`、`metricRuleVersions`、`metricVersion`，用于卡片标题和卡片来源追溯；原 `scope/sourceVersions/ruleVersions/version` 对应主图与导出范围。两组数据及其比较在同一只读事务中读取。固定版本（含空列表）不扩大范围；无实际数据不猜测最新月份；缺基期明确返回缺失期间，不生成同比数值。

### 财务工作区补充约定

- [分析维度、月份完整性和项目收入贡献](analytics-p1.md)
- [税务来源、月度发布和规则校验](tax-rules-p1.md)
- [导入和批次审计](import-p1.md)

# Expense workspace query

`trendCoverageNotice` reports the monthly chart's own coverage when its range differs from the card.

Expense workspace rates use the ratio of the two authorized period totals. Partial company or month coverage is non-blocking and reported as `rateCoverageNotice`. Missing or zero revenue has no rate. Monthly points use each month's own totals. Expense-only filters affect only the numerator. Shared currency, unit, ledger, access and version checks still apply. The denominator query pins the included classified income sources.

Expense dimensions and dataset filters accept `departmentLevel1` through `departmentLevel5`. Each is the full prefix of the source department name through the requested hyphen-separated segment, retaining shorter paths and nulls. `departmentName` remains the unmodified full path.

Expense cards include a version-pinned `sourceQuery`. In overview the total stays first, followed by the four categories in descending signed `share` (decimal percent of positive period expenses). Missing or incompatible amounts and nonpositive totals produce null shares, ordered last.

For unpinned overview requests without dates, `metricScope` is the latest authorized matching period with one of the four expense categories. It controls all cards, comparisons, `rate` and `denominatorQuery`. Chart and detail `scope` spans January through December of that year. `rateSeries` covers elapsed data months only. Missing observations remain absent. Explicit periods, releases, pinned versions and other views use the same scope for both.

When the expense ratio is ready, `denominatorQuery` is a revenue_cost DataQuery for the classified revenue drilldown. It pins the matching company, ledger and period versions and classification rules, excluding expense-only filters. Omit it when the denominator is unavailable. Revenue analysis and reconciliation require classification for companies represented in the selected revenue partitions. Mandatory monthly coverage remains evaluated across the requested company scope.

Counterparty master identifiers additionally permit internal ASCII spaces (no leading/trailing spaces, control characters or separators). Exact source codes are retained; no whitespace stripping or inferred mapping is performed.

`POST /api/analytics/expense/workspace` accepts `{scope: DataQuery, view: overview|composition|special|behavior, dimension?, specialty?, order?: none|asc|desc}`. Requires expense module and authorized companies. Omitted periods resolve to the latest available expense year. Read-only repeatable-read transaction returns resolved `scope`, `metrics`, `rate`, `sections`, and source version lineage. Each section contains `query` (fixed source versions for full-detail exports), `dimension`, decimal-string `rows`, `monthly`, `totals`, previous-year/month comparisons, and `truncated`. Source scopes, including exact specialty and category filters, are identical for charts, drilldown and exports. Virtual expense dimensions `expenseAccountLevel2/3` are deterministic path segments and are also accepted by dataset filters/exports. No arbitrary SQL or fuzzy classification.

For expense workspace cards and single-month section comparisons, previous-period differences in company or ledger coverage are advisory. READY comparisons can carry a coverage warning in reason. Missing observations prevent comparison. A zero base retains change and returns null changeRate.

### Investment dashboard
POST /api/analytics/investment/workspace accepts {scope?:DataQuery, asOfDate?:ISO date, dataset?:investment_position|fund_position|fund_project}. Snapshot endpoint only. Omitted cutoff uses the latest authorized snapshot date. Output query pins the exact dataset versions, groups separate currencies and units. Each group provides reported total, profit, missing counts, accounts, per-account assets, descending projects with cumulative percentages, and up to ten nonzero current impairment impacts by absolute magnitude. Decimal values are strings. Missing values remain null, sums with omissions are reported subtotals. Project identifiers are scoped to company. Project rows include company for exact drilldown. Fund missingCost counts unreported costs. Concentration uses disclosed carrying values only and missing rows have no share. Nonpositive totals or negative positions disable concentration percentages. Profit shares are signed contributions relative to the sum of absolute account impacts. No cross-year profit aggregation. The existing investment/query endpoint remains responsible for monthly profit and comparisons.

### 职工薪酬人效
费用权限下的 expense_staff-v1 按公司和月份独立分区，每月每公司一行，headcount 为非负整数，保留来源文件、工作表、单元格和口径。费用 workspace 查询 special / 职工薪酬 / companyName 返回 payroll 数组，按月份、公司、币种和单位返回 period、companyId、companyName、currency、unit、amount、headcount、perPerson（数值为十进制字符串）。金额或人数缺失、人数为零、人群范围无法匹配时人均值为空。限定费用版本时不混入当前人数。
人数有记录时返回 staffRowId 和 staffVersionId 追溯源行和分区版本。仅有人数的月份也保留，金额、币种、单位及人均值为空。

### 成本性态分组对比
POST /analytics/expense/workspace 的 behavior 视图在首个 section 增加 pairedMonthly。沿用 monthly 行结构，dimension 为二级科目，costBehavior 为固定成本或变动成本。share 为该行金额占同月同币种同单位固定与变动成本净额合计的百分数，十进制字符串。缺失金额或合计为零时返回 null。混合及未分类不参与。沿用 section.query 的授权与版本，下钻追加性态与科目过滤。

费用专项的 metricScope 叠加 specialty 条件，scope 保留原筛选。性态分组对比通过 scope.filters 的 costBehavior in [固定成本, 变动成本] 限定，单项使用 eq。指标卡、对比和费用率分子只取筛选后的四项期间费用，分母仍为同期营业收入。专项图保留其他成本科目。

费用率 rate.comparisons 中 previous-year 比较所选期间和上年同期，previous-period 比较末月和前一个月。change 为费用率差（百分点），不返回相对增幅。无可比期间、不可计算或币种单位不一致时不返回数值。

### 测试服更新站内信
登录用户 GET /announcements?page=1 按发布时间倒序取全站公告，每页 10 条。返回 {items:[{id,version,body,publishedAt,read}],unread,total}，时间为 ISO 8601，全局未读数按当前登录用户独立统计。POST /announcements/{id}/read 需 CSRF，幂等返回 204，不存在返回 404。无浏览器发布接口。发布流程只写不含业务数据的纯文本更新摘要，同一版本只入库一次。
