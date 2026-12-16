# Financial analytics contract

`POST /api/analytics/{revenue|expense|investment}/query` accepts the flat data-query scope plus `metricIds`, `dimension`, `comparison` (`none`, `previous-period`, `previous-year`) and optional `asOfDate` (`YYYY-MM-DD`). The currency filter always means reporting currency. Snapshot metrics use the latest snapshot on or before the cutoff for each company/ledger or fund; absent asOfDate uses periodTo month-end. Source versions identify the actual snapshot dates. No range-sum of position snapshots.

Response:

```json
{
  "version": "immutable scope-and-rule fingerprint",
  "scope": {"companyIds": ["A"], "periodFrom": "2025-12", "periodTo": "2025-12", "asOfDate": "2025-12-31", "releaseId": null},
  "readiness": {"status": "READY", "reasons": [], "groupsTruncated": false},
  "metrics": [{"key": "revenue", "label": "营业收入", "value": "150.00", "currency": "CNY", "unit": "元", "status": "READY", "definition": "...", "sourceDatasets": ["revenue_cost"], "groups": [{"currency":"CNY","unit":"元","value":"150.00","status":"READY"}], "reasons": [], "comparison": {"status":"NOT_REQUESTED","value":null,"change":null,"changeRate":null}}],
  "series": [{"metric":"revenue","dimension":"2025-12","currency":"CNY","unit":"元","value":"150.00","status":"READY"}],
  "breakdowns": [{"metric":"revenue","dimension":"项目甲","currency":"CNY","unit":"元","value":"100.00","status":"READY"}],
  "table": [],
  "sourceVersions": [{"dataset":"revenue_cost","partitionId":"uuid","versionId":"uuid","companyId":"A"}],
  "ruleVersions": [{"companyId":"A","ruleKey":"revenue-classification","versionId":"uuid","version":1}]
}
```

`table` equals the breakdown records for equivalent accessible table mode. Metric IDs: revenue = `revenue,cost,grossProfit,grossMargin`; expense = `expense,expenseRatio`; investment = `carryingValue,fundCarryingValue,investmentPnl,topConcentration`. Snapshot positions and fund positions stay separate metrics. `topConcentration` is the largest investee carrying-value share, with exact complete SQL aggregation. Fund/project/round drilldown is provided through existing dataset browser using explicit fund/project filters, never by summing their incompatible grains.

All decimals are strings or null. Status values include READY, PENDING, NO_DATA, MIXED_CURRENCY and UNDEFINED. Mixed units/currencies expose groups, with null flat values. A zero denominator is UNDEFINED; missing/unknown rules are PENDING. Charts may be truncated with an explicit flag, while metric totals are always calculated independently over the complete filtered scope. Metric IDs only change visible results, not permission checks. Dimension must be a text/date/period field in the relevant primary dataset. Investment fund-only and pnl-only metric selections use their corresponding dataset dimensions. Cross-dataset ratios with unmappable dimension filters remain pending instead of dropping a filter silently.

Group, series and table rows carry `sourceUnit`, the original monetary group unit. A percentage row has `unit: "%"` and e.g. `sourceUnit: "元"`; drilldown filters the original unit, never the percentage display unit. Clicked group currency is also preserved, including an explicitly missing currency group. Use sourceUnit when distinguishing same-currency ratio groups in table/chart identities.

Company-specific exact classifications and signs are applied in SQL before global grouping and chart limits. A displayed group always includes every selected company's contribution. Derived charts with truncated operands remain pending. Expense-rate breakdowns use matched denominators for common dimensions (including month and company); dimensions unavailable in revenue use that dimension's expense divided by total revenue in the applied scope. The concentration KPI is the largest single-investee share, while its breakdown is each selected dimension's exposure share; no concentration trend is fabricated from a single cutoff snapshot.

When an ACTIVE `monthly-requirements` rule explicitly requires a monthly dataset, an explicit period range checks every company/month for a selected version of that dataset. Missing coverage makes dependent formal metrics PENDING and appears in `readiness.missingCoverage` as `{companyId,dataset,period}`. No zero values or unknown ledger counts are inferred. Snapshot source references retain their actual `asOfDate`, including released views. Selecting multiple distinct versions of the same partition is rejected with `CONFLICTING_PARTITION_VERSIONS`; pins for different partitions remain supported.

Rule configuration is versioned through master/rules. Rule status must be ACTIVE:

- `revenue-classification`: `revenueCategories: string[]`, `costCategories: string[]`, `revenueSign: 1|-1`, `costSign: 1|-1`. Nonempty exact categories, disjoint sets; unknown row categories block formal revenue metrics.
- `cost-source`: `dataset: "revenue_cost"`. Other choices remain pending until their implementation and business mapping are confirmed; expense rows never silently join revenue costs.
- `investment-pnl`: `accountCodes: string[]`, `sign: 1|-1`. Exact, nonoverlapping account scope is required. Parent/descendant overlapping selections are rejected as pending.

Rules vary by company. Draft reads use current immutable versions; a release reads only its `rule_versions` array and never falls back to current rules. Publication pins all current company rule versions, including non-ACTIVE state where applicable. Comparisons on a published release remain PENDING until a specific comparable release can be selected, preventing mixing published current values with an unpinned draft baseline.
