# Implementation status

The release is prepared on `demo/ooizhendai` for the repository default branch `codex/fts-platform`. GitHub delivery contains application code, template definitions, generic requirements and synthetic fixtures. Private workbooks, financial results, credentials and local runtime evidence remain outside Git.

## Current workspace

- Financial navigation contains revenue/cost/margin, expense, investment and tax, without numeric prefixes. The topic workspace contains consolidated operations, entity operations, impairment and AI risk; its duplicate tax entry is removed.
- Settings use an expandable Ant Design sidebar submenu for templates, master data, user permissions and audit. A compact breadcrumb and shared dashboard/detail navigation preserve the current feature state.
- Ant Design controls and Ant Design Charts follow the orange/gray/black/white theme. Charts retain source drilldown, exact table values and local export actions.
- Import and export share one header icon and one modal. Feature actions open the corresponding section in place; history, details and revisions stay in the shared window.
- Business-module monthly checking/publication buttons and dialogs are removed. Legacy `/releases`, immutable release history, company/month locking, reopening and authorization remain supported.

## Financial behavior

Revenue has four metric cards. By default the cards show the latest authorized data month while the main chart shows that year; explicit filters synchronize their range. Year-over-year compares the corresponding prior-year period, and month-over-month compares the selected cutoff month with its preceding month. Missing comparison data is shown explicitly.

Revenue, cost and gross profit default to horizontal bars when selected; the combined chart shows revenue/cost and gross margin on separate axes. Dimension aggregation, no aggregation, exact-value sorting, project/region grouping, equivalent tables, immutable source drilldown and exports share the same authorized query. Source fields, formula evidence, cached values and exchange-rate snapshots remain preserved. Costs without a confirmed allocation rule stay unallocated; anomaly thresholds remain pending.

Expense and investment retain dashboard/detail workflows. Investment and fund-project records support same-page detail tabs with immutable source lineage. Blank values remain distinct from zero, and unconfirmed percentage/amount conversions are not inferred.

Tax provides invoice quota, payment analysis, tax burden and tax risk sections. Ant Design Charts, company scope, period filters, search, records and timelines are available. Clearly labeled synthetic demonstration data is separate from authenticated source queries. Fixed `tax_observation-v1` and `tax_case-v1` templates support source-value import; formal tax calculations and upstream conversions remain subject to confirmed rules.

## Import behavior

The default-company field is removed; template and default period share a row. New valid data can activate after upload; duplicates and partition replacements require explicit confirmation with old and incoming detail. Results distinguish success, failure and pending rows. Failed-row Excel downloads preserve original fields, positions and failure reasons.

A blocking error prevents the whole batch from activating. Replacement covers only declared file partitions, preserves other company/period partitions and retains history. Company/module permissions, version concurrency checks and audited return/revision flows continue to apply. Opening historical records never triggers automatic activation.

## Verification and limits

The release checks cover 160 backend cases, 240 frontend cases and 27 migration cases, plus TypeScript, build and formatting. The initial frontend failures were resolved by aligning outdated tests with the current import dialog; exact execution and rerun boundaries are in [verification.md](verification.md).

Independent reviewers checked analytics, transfers and workspace behavior. This release has no new browser visual acceptance or external deployment result. Consolidation, entity operations and impairment remain marked prototypes; AI risk remains a future workflow preview. Public status does not disclose private import outcomes or financial statistics.

See [business-alignment-2026-12.md](business-alignment-2026-12.md), [revenue-workspace-2026-12.md](revenue-workspace-2026-12.md), [tax-workspace-2026-12.md](tax-workspace-2026-12.md), [api-contract.md](api-contract.md) and [operations.md](operations.md) for requirements, contracts and operations.
