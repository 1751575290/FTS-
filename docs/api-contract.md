# FTS API and implementation contracts

## Transport

Base `/api`. JSON uses camelCase, UUID/string identifiers, `YYYY-MM` periods, ISO instants and decimal strings. Successful responses are the object itself; pagination is `{items,total,page,pageSize}`. Errors are RFC-style `{status,code,title,detail,traceId,fieldErrors?}`. Invalid user input=400/422; unauthenticated=401; forbidden=403; stale version/closed month=409. One-based pages; max pageSize=100. Download routes return files with safe Content-Disposition.

Session login uses an HttpOnly cookie; CSRF protection applies to mutations. `GET /auth/csrf` provides the CSRF token/header name. `POST /auth/login {username,password}`, `POST /auth/logout`, `GET /auth/me` -> `{id,username,displayName,roles,companyIds,modules}`. No default production password: bootstrap admin uses environment variables, demo profile gets a generated local secret in an ignored file.

Modules: `revenue`, `expense`, `investment`, `master`, `imports`, `releases`, `admin`; prototypes `consolidation`, `entities`, `impairment`, `tax`, `risk`. Functional datasets initially `expense`, `revenue_cost`, `investment_position`, `investment_pnl`, `investment_balance`, `investee_financial`, `fund_master`, `fund_position`, `fund_project`, `fund_round`, `fund_valuation`, `account_chart`. Each is a named versioned template, never inferred with AI.

## Shared Java boundaries

Package root `com.youzu.fts`; packages `auth`, `common`, `master`, `imports`, `datasets`, `analytics`, `releases`, `views`, `exports`.

Shared `CurrentUser` provides `UUID id()`, `boolean isAdmin()`, `Set<String> roles()`, `Set<String> companyIds()`, `Set<String> modules()`. `AccessPolicy.currentUser()`, `requireModule(String)`, `requireCompany(String)`, `requireCompanies(Collection<String>)`, `requireRole(String...)` are the only authorization boundary. Domain services may add stricter checks. `Company` IDs are stable codes represented as strings. Role values `ADMIN`, `MAINTAINER`, `REVIEWER`, `VIEWER`.

`ApiException(int status,String code,String message)` is translated centrally. Inject `JdbcTemplate` / `NamedParameterJdbcTemplate`, `Clock`, Jackson `ObjectMapper`, and application-configured storage root. Worker calls use captured user/grant context and revalidate grants before activation/download; never simulate a permissive logged-in user.

## Imports and templates

- `GET /templates` -> template catalog `{id,name,module,dataset,version,description,status,fieldCount}`.
- `GET /templates/{id}` -> manifest with fields `{key,label,type,required,sourceColumn?,derived?,description?,allowedValues?}` and partition fields, units and instructions.
- `GET /templates/{id}/download` -> XLSX with visible instructions, machine metadata sheet, fixed header and synthetic example on separate sheet.
- `POST /imports` multipart `file,templateId,templateVersion,companyId?,period?,revisionOf?`, Idempotency-Key -> batch (202).
- `GET /imports` filters status/module/template/company/period -> paginated batches.
- `GET /imports/{id}` -> `{id,filename,templateId,templateVersion,module,dataset,status,stage,progress,totalRows,validRows,errorRows,warningRows,createdAt,finishedAt,partitions,revisionOf,appliedAt,canApply,blockingReason}`.
- `GET /imports/{id}/issues` filters severity/code/sheet/row -> issues `{id,severity,code,sheet,row,column,field,label,sourceValue,message,suggestion}`.
- `GET /imports/{id}/preview` -> paginated source/normalized rows; include issue indicators.
- `GET /imports/{id}/source`, `GET /imports/{id}/feedback` -> authorized downloads.
- `POST /imports/{id}/apply {expectedRevision}` -> applied batch or 409. All partitions activate atomically.

States `QUEUED,PARSING,VALIDATING,READY,INVALID,APPLYING,APPLIED,FAILED`. Parsing rows and issues are batched into immutable batch-scoped records. A lease-recoverable job row owns the active stage. Only APPLIED data is visible in draft facts. Domain facts retain `batch_id,row_number,sheet_name,partition_id`, typed dimensions and `raw_values`/`normalized_values` JSONB. Keep full original source cells in protected source file plus indexed row payload; never retain only the displayed projection.

Partition defaults: monthly datasets `dataset + companyId + ledger + period` where ledger is explicit when applicable; all currencies in that partition belong to the same snapshot. Fund project/round/valuation uses `dataset + reportingCompanyId + fundId + asOfDate`. Chart and fund masters are versioned reference sets, not empty clearing operations. Manifest controls all required partition fields.

## Data and analytics

- `GET /datasets` -> authorized dataset catalog.
- `POST /datasets/{dataset}/query` with `{companyIds,periodFrom,periodTo,currency,releaseId?,filters:[{field,operator,value}],sort:[{field,direction}],page,pageSize}` -> `{items,total,page,pageSize,columns,totals,version,readiness}`.
- Row `{id,batchId,sheet,row,values,sourceValues?}`; columns from template manifest. Supported operators `eq,in,contains,gte,lte`; allowlist per field. Raw/normalized field distinction is explicit.
- `GET /datasets/{dataset}/rows/{id}/lineage` -> original values, normalized values, batch and rules. Re-check current access.
- `POST /analytics/{module}/query` same scope/filter with `{metricIds,dimension,comparison}` -> `{version,scope,readiness,metrics:[{key,label,value,unit,status,definition,sourceDatasets}],series,breakdowns,table}`. Charts consume aggregate rows; no hidden full-file response. No currency conversion without explicit confirmed FX policy.

## Monthly releases

- `GET /releases/checklist?companyId&period` -> required datasets and readiness, current draft versions, missing rules, latest release.
- `POST /releases {companyId,period,note,expectedVersions}` -> immutable release manifest; reviewer role, completeness, transaction and concurrent checks.
- `GET /releases` and `GET /releases/{id}` -> history/manifest.
- `POST /releases/{id}/reopen {reason}` -> an audit event reopening the affected month; prior snapshot remains readable.

## Master data, configuration, views and exports

- `GET /master/{type}` query/page (types companies/accounts/counterparties/projects/departments/funds/mappings/rules); `POST /master/{type}` and `PUT /master/{type}/{id}` create a new effective version with reason rather than destructive historical rewrite. Account tree supports more than four levels.
- `GET/POST /views`, `PUT/DELETE /views/{id}`; private user-owned `{name,module,configuration}` where configuration stores filters, sort, columns and widget preferences only. Reapply current authorization on load.
- `POST /exports {dataset,query}` -> persistent export job; `GET /exports/{id}`, `GET /exports/{id}/download` revalidate user scope. Export metadata includes filters, unit, versions and timestamp.
- `GET/POST /admin/users`, `PUT /admin/users/{id}`; roles/grants and password reset require ADMIN; secrets never returned.
- `GET /audit-events` authorized filters; security-sensitive writes and business transitions append audit events.

## Shared SQL contract (coordinator-owned)

Use UUID primary keys for transactional rows, string codes for master IDs, `timestamptz`, `numeric`, JSONB for full source payload and manifest. Core migration `V001__platform.sql` owns `fts_user`, `fts_user_role`, `fts_user_company`, `fts_user_module`, `fts_company`, `fts_audit_event`, `fts_master_record`, `fts_rule_version`, `fts_saved_view`, `fts_month_state`, `fts_month_release`.

Import migration `V002__imports.sql` owns `fts_template`, `fts_import_batch`, `fts_import_row`, `fts_import_issue`, `fts_data_partition`, `fts_partition_version`, `fts_data_row`, `fts_job`, `fts_export`. `fts_data_row` is a typed analytical projection of an immutable import row: `dataset,company_id,ledger,period,as_of_date,currency,account_code,account_name,counterparty_id,counterparty_name,project_id,project_name,department_id,department_name,fund_id,category,amount,original_amount,fx_rate,unit,values_json,source_values_json,batch_id,sheet_name,row_number,partition_version_id`. Index scope/version/dataset/period and common dimensions; explicitly retain all original domain fields in named JSON keys and expose them through template columns. Separate position/project/round grains use their dataset IDs and cannot be blindly unioned.

Module agents must synchronize exact table columns before accessing another module's tables. Core and import schema owners publish their complete SQL definitions before dependent analytics code. No feature may bypass active partition version joins.
