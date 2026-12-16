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

## Source review findings to encode

Private workbooks have been fully inspected. Names and structural findings are retained here, without their private financial values:

- Expense: a flat 29-column, 54,600-row source plus a totals row. Periods mix numeric/text forms; identifiers require string handling. Cost accounts overlap revenue/cost data. 25 account-code cells conflict with an accompanying display path; flag, do not repair silently.
- Revenue/cost: 16 sheets including hidden disclosures, mappings and pivots; 17,519 source rows. Keep all 23 detail columns. Original relationship/classification, formula-derived mapping and manual overrides are distinct fields. Stale pivots are not facts. Preserve uncertainty instead of treating missing relationship mappings as third-party.
- Account chart: 1,282 accounts, five levels, 88 roots; infer the sample parent pattern from validated 4/6/8/10/12-character codes. Names are not unique. Allowed account levels are template-specific: investment monthly aggregates legitimately use parent accounts.
- Investment detail: position snapshot plus 327 monthly P&L and 1,136 monthly balance records. Preserve two financial period groups while requesting explicit year/period semantics. Negative values are valid.
- Fund overview: 17 fund blocks with parent-child project rows. Separate fund master, company fund position, project financial snapshot. Explicit currencies and units; blank DPI is unknown.
- Fund external investments: 13 heterogeneous sheets; separate projects, rounds, valuations, repeated headers and subtotals. Do not fill amounts down merged ranges or double-count round details and project totals.
- Never infer the business year from a downloaded filename. Historical 2025 data exists in files named 2026.

## Architecture and data invariants

Java 21 / Spring Boot modular monolith plus an independently runnable worker. PostgreSQL with Flyway; local protected file storage with storage adapter. React/TypeScript/Vite, Ant Design controls, TanStack Query and ECharts.

Immutable source file and row payload plus typed financial projections. Use NUMERIC/BigDecimal and decimal strings at API boundaries. Preserve source formulas/cached values as evidence, never execute them. Uploaded archives are bounded by file, expanded size, row and column limits.

Import stages: upload -> parse -> partition preview -> validate -> ready or invalid -> explicit apply -> active. UI can automatically offer apply once validation passes; no hidden write while a user is only inspecting the preview. Any invalid partition makes the whole batch invalid. Apply uses one transaction and optimistic source-version checks across the full batch. Updates to closed months are rejected. Idempotency keys and source hashes prevent accidental replay, while explicit revised batches remain possible.

All jobs persist lease/heartbeat, progress and attempts, recover after process interruption and perform idempotent writes. Parsing, report generation and export use bounded memory. Pages are 50/100 rows, sorting and filtering use allowlisted SQL fields. Full-filter totals and chart aggregates are server-side. Source file access requires access to every company represented in that file.

Draft results reference active versions. A monthly release records a complete manifest of data and rule versions. Reopening does not alter an existing release. Changed configuration cannot rewrite published history.

## UI and workflows

Desktop-first, Chinese, shallow navigation, a restrained dark navigation rail and light workspace. Dense useful tables, thin dividers, modest radii and typographic hierarchy; avoid decorative gradients, giant rounded cards and marketing copy. Main modules have analysis/data tabs with a persistent applied-filter bar.

Import center: choose template/version, download instructions/example, upload, progress, partition preview, issue filters, source row drilldown, annotated report download, apply and revision chain. Distinguish business invalidity from system failure.

Row browser: company/period/currency and domain dimensions, search, query/reset, saved views, columns, server sorting, totals and asynchronous export; source drawer shows raw versus normalized values, batch, file, row, template and rules.

Dashboards: revenue/cost/margin trends and customer/game/region analysis; expense monthly composition, rates and department/vendor special topics; investment asset mix, P&L impact, concentration, fund/project drilldown. Show missing versus zero explicitly; display units, period, comparison basis and source version. Every chart has equivalent tabular data. Preserve navigation/filter state when returning from drilldown.

Monthly workspace: required dataset checklist per company/month, validation/rule readiness, reviewer publish, locked state, release manifest and reopen history. Original facts change by revised imports, not inline editing.

Master data: company, account tree, customer/counterparty, project, department, fund and mappings. Exact code/approved alias matching only. Name conflicts and missing references route to an explicit mapping queue. Users and scope grants are admin-managed.

## Acceptance

- End-to-end valid/invalid fixed-template import with annotated errors, apply, rows, dashboard, release/lock, reopen, revised import and old-version replay.
- Field crosswalk covers every supplied column including duplicated headers and supplemental text. Legacy totals remain reconciliation evidence, not additional facts.
- Real PostgreSQL tests for atomic replacement, concurrent applies, duplicate requests, recovery, scope enforcement and immutable releases.
- Financial fixtures include exact hand-calculated decimals, mixed periods, unknown mappings, account hierarchy, multiple currencies, fund rounds/subtotals and manual adjustments.
- 100,000 rows per standard import, 1,000,000 accumulated rows, about 10 concurrent users; baseline 4 vCPU / 8 GB SSD. Target detail p95 <=2 seconds, common dashboard p95 <=3 seconds, 100k-row validation <=180 seconds; provide measurements and limitations.
- UI tested at 1366x768 and 1440x900, keyboard core actions, local horizontal table scrolling, request race handling, separate loading/empty/error/pending states.
- CI builds frontend/backend, runs behavior and PostgreSQL tests, and checks formatting/types. Deploy artifacts include start/stop, configuration, backup/restore, health checks, smoke test and rollback documentation.
