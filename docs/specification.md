# FTS approved specification

## Goal and decisions

Build a private-deployable financial data platform that accepts fixed Excel templates, validates deterministically, preserves every supplied field, stores immutable versions, exposes filterable row data, and calculates interactive dashboards and monthly releases. No AI import or validation. Backend Java.

Accepted decisions:

1. Standardized versioned XLSX templates retain all provided financial data fields. Legacy irregular layouts get explicit deterministic migration mappings and a field-by-field crosswalk.
2. A batch containing blocking errors never changes active data. Return an annotated derivative of the original workbook identifying sheet, row, column, rule, reason and corrective action; source files remain unchanged.
3. Revised imports replace only their declared dataset/company/ledger/period partition and retain prior versions. Investment snapshots partition by reporting owner or fund and as-of date. Empty input cannot clear data.
4. Prebuilt dashboards with selectable metrics, linked filters, dimension switches, drilldown, table mode and saved personal views; no freeform BI designer or user-written calculations.
5. Functional scope: revenue/cost/margin, expense, investment/funds, master data, import center, row browser, tasks/exports, dashboards, monthly releases, local accounts and access control.
6. Consolidated operations, entity operations, impairment and tax are honest interaction prototypes until source templates arrive. AI risk has an entry with a status explanation only.
7. Import success refreshes draft analytics. An authorized reviewer publishes a complete month and locks it; reopening requires a reason and preserves older release snapshots.
8. Unconfirmed units, FX policy, overlapping cost sources, allocation overrides and risk thresholds remain configurable and block the affected formal metric/release. Never invent a financial answer.
9. Local accounts; admin, maintainer, reviewer and viewer actions with explicit company/module grants. Expected <=50 users, about 10 concurrent.
10. Deliver to GitHub FTS-, then the supplied GitLab and Linux SSH test server. Docker Compose is the deployment baseline. Credentials are supplied privately through environment/config, never committed.

## Source preservation requirements

Private source inspection stays local. Public requirements describe how to preserve and validate the input, without publishing its record counts, financial results or coverage.

- Expense: preserve mixed numeric/text period forms and string identifiers. Detect conflicting account codes and display paths; do not silently repair them or double-count costs that overlap other datasets.
- Revenue/cost: preserve every declared detail field. Original relationship/classification, formula-derived mappings and fixed overrides are distinct. Pivot summaries are not additional facts; missing relationship mappings are not proof of third-party status.
- Account chart: build hierarchy from validated codes and explicit rules, never name equality alone. Allowed levels are template-specific; monthly investment aggregates may legitimately use parent accounts.
- Investment: keep position snapshots, period profit/loss and balances separate. Preserve independent financial-period groups until their semantics are confirmed; negative values are valid.
- Funds: separate fund masters, company positions, project financial snapshots, rounds and valuations. Retain currencies and units; blank ratios remain unknown. Never fill financial amounts down merged ranges or add subtotals to details.
- Never infer a business year from a downloaded filename. Preserve source period and report period independently.

## Architecture and data invariants

Java 21 / Spring Boot modular monolith plus an independently runnable worker. PostgreSQL with Flyway; local protected file storage with storage adapter. React/TypeScript/Vite, Ant Design controls, TanStack Query and Ant Design Charts (`@ant-design/plots`, Column/Line), as approved on 2026-12-18. Chart tooltips expose source-detail drilldown; columns also support direct clicking. The equivalent table retains exact values and keyboard drilldown.

Immutable source file and row payload plus typed financial projections. Use NUMERIC/BigDecimal and decimal strings at API boundaries. Preserve source formulas/cached values as evidence, never execute them. Uploaded archives are bounded by file, expanded size, row and column limits.

Import stages: upload -> parse -> partition preview -> validate -> ready or invalid -> explicit apply -> active. UI can automatically offer apply once validation passes; no hidden write while a user is only inspecting the preview. Any invalid partition makes the whole batch invalid. Apply uses one transaction and optimistic source-version checks across the full batch. Updates to closed months are rejected. Idempotency keys and source hashes prevent accidental replay, while explicit revised batches remain possible.

All jobs persist lease/heartbeat, progress and attempts, recover after process interruption and perform idempotent writes. Parsing, report generation and export use bounded memory. Pages are 50/100 rows, sorting and filtering use allowlisted SQL fields. Full-filter totals and chart aggregates are server-side. Source file access requires access to every company represented in that file.

Draft results reference active versions. A monthly release records a complete manifest of data and rule versions. Reopening does not alter an existing release. Changed configuration cannot rewrite published history.

## UI and workflows

Desktop-first, Chinese, shallow navigation, a restrained dark navigation rail and light workspace. Dense useful tables, thin dividers, modest radii and typographic hierarchy; avoid decorative gradients, giant rounded cards and marketing copy. Main modules have analysis/data tabs with a persistent applied-filter bar.

The user's latest navigation clarification removes the former 01/02/06/08 entries from the financial workspace. This group now contains only 收入、成本、毛利、费用管理、投资管理、税务管理 (former 03/04/05/07; no visible numeric prefixes). The topic workspace contains 合并经营、主体经营、减值测算、AI 风险预警; its duplicate tax entry has been removed. Remove the separate monthly-collaboration sidebar group and all monthly checking/publication buttons and dialogs from business modules. Keep `/releases` compatible with existing bookmarks and release-only home access; the underlying company/month-wide checklist, immutable snapshot, locking, reopening and authorization semantics remain unchanged.

Settings navigation (corrected with the user's screenshot on 2026-12-18): “系统设置” is an expandable inline Ant Design sidebar submenu, with the standard template library, master data, user permissions and audit as four indented child items. There are no additional horizontal settings tabs. Clicking its title/chevron only expands or collapses the submenu and preserves the current page. Opening a settings child route automatically expands the parent and highlights the child; manual collapse remains effective until another settings route is opened. Original feature URLs, master-data subtype links, query parameters and permission gates remain supported. The legacy /settings URL opens the first authorized function. Import/export history remains in the shared header dialog. The screenshot supplies the navigation pattern; the existing orange/gray/black/white theme is retained.

Import dialog: choose template/version, download instructions/example, upload, progress, partition preview, issue filters, source row drilldown, annotated report download, apply and revision chain. Distinguish business invalidity from system failure.

Row browser: company/period/currency and domain dimensions, search, query/reset, saved views, columns, server sorting, totals and asynchronous export; source drawer shows raw versus normalized values, batch, file, row, template and rules.

Import/export placement (corrected and merged by the user on 2026-12-18): a single compact “导入导出” header icon opens one centered Ant Design modal, with an internal segmented switch for imports and exports. It includes global import history and the authenticated user's export history across authorized functions. All contextual import and export task entry points reuse this same modal component: module/template imports select the import workflow, and exports select the created job's details. Revenue, expense, investment and template-library imports retain fixed templates, validation, revision and explicit apply. Switching between imports and exports preserves selected upload files, revision context, filters and history pagination. Hidden histories/details pause polling; closing preserves the underlying page and its filter draft. Detail exports remain initiated in the data browser, and analysis pages export source details with applied filters and pinned source versions without navigating away. History/detail, revision and template selection stay inside the shared modal. No import scope means the import switch is disabled and import data is not requested. Existing direct task/detail URLs remain supported for compatibility. No owner, module, company or release permissions change.

Dashboards: revenue/cost/margin trends and customer/game/region analysis; expense monthly composition, rates and department/vendor special topics; investment asset mix, P&L impact, concentration, fund/project drilldown. Show missing versus zero explicitly; display units, period, comparison basis and source version. Every chart has equivalent tabular data. Preserve navigation/filter state when returning from drilldown.

Monthly workspace: required dataset checklist per company/month, validation/rule readiness, reviewer publish, locked state, release manifest and reopen history. Original facts change by revised imports, not inline editing.

Master data: company, account tree, customer/counterparty, project, department, fund and mappings. Exact code/approved alias matching only. Name conflicts and missing references route to an explicit mapping queue. Users and scope grants are admin-managed.

## Acceptance

### 2026-12-18 business-priority update

The user's newer mind map prioritizes revenue/cost/margin, expense, investment and tax (03/04/05/07). The detailed source inventory, record-model alignment, completed UI/workflow changes and unanswered financial rules are in [business-alignment-2026-12.md](business-alignment-2026-12.md). This supersedes tax's earlier low-priority prototype classification, while formal tax ingestion/calculation remains blocked on confirmed source and calculation rules. The user confirmed monthly full replacement applies only to company/period partitions represented in the file; omitted partitions retain their active versions. Existing atomic partition replacement implements this scope. Revenue mapping columns and their lookup keys have been verified directly from source formulas; external FX snapshot provenance remains unconfirmed.

The subsequent tax mind map resolves the numbered priority: 1 invoice quota monitoring, 2 tax payment analysis, 3 tax burden monitoring, 4 tax risk; prioritize 2/3/4. These are business sections, not workbook sheet numbers. Payment analysis includes inflow/outflow, region and tax type. Burden monitoring includes R&D incentives, key tax adjustments and available losses. Risk includes annual counts, category details and item timelines. Existing advertising, entertainment and loss source structures remain under burden monitoring. The supplied chart examples guide presentation; screenshot amounts, years, thresholds and completion rates are not approved calculation rules. Source/period/currency alignment, tax policies and real risk records still require confirmation before data integration or calculation.

Reviewers/admins may return completed unapplied imports with an immutable reason and uploaders correct through a new revision. One merged import/export dialog remains mandatory. Financial pages use dashboard/detail tabs and business topic presets; investment project details open as same-page tabs with missing values distinct from zero. Business menu order follows 01–08, with 09 public fields/rules beneath system settings.

- End-to-end valid/invalid fixed-template import with annotated errors, apply, rows, dashboard, release/lock, reopen, revised import and old-version replay.
- Field crosswalk covers every supplied column including duplicated headers and supplemental text. Legacy totals remain reconciliation evidence, not additional facts.
- Real PostgreSQL tests for atomic replacement, concurrent applies, duplicate requests, recovery, scope enforcement and immutable releases.
- Financial fixtures include exact hand-calculated decimals, mixed periods, unknown mappings, account hierarchy, multiple currencies, fund rounds/subtotals and manual adjustments.
- 100,000 rows per standard import, 1,000,000 accumulated rows, about 10 concurrent users; baseline 4 vCPU / 8 GB SSD. Target detail p95 <=2 seconds, common dashboard p95 <=3 seconds, 100k-row validation <=180 seconds; provide measurements and limitations.
- UI tested at 1366x768 and 1440x900, keyboard core actions, local horizontal table scrolling, request race handling, separate loading/empty/error/pending states.
- CI builds frontend/backend, runs behavior and PostgreSQL tests, and checks formatting/types. Deploy artifacts include start/stop, configuration, backup/restore, health checks, smoke test and rollback documentation.
