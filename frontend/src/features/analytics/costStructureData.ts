import { revenueSource } from './revenueSource';
import type { DataQuery } from '../../api/types';
import type { AnalysisRecord, AnalyticsQuery, AnalyticsResult } from './analyticsTypes';

export interface AnnualCostResult {
  year: number;
  query: AnalyticsQuery;
  data: AnalyticsResult;
}
export const costIdentity = (row: AnalysisRecord) =>
  JSON.stringify([row.dimension, row.currency, row.sourceUnit ?? row.unit]);
export const costGroup = (row: AnalysisRecord) => JSON.stringify([row.currency, row.sourceUnit ?? row.unit]);
export function annualCostQuery(applied: AnalyticsQuery, companyIds: string[], year: number): AnalyticsQuery {
  return {
    ...applied,
    companyIds,
    periodFrom: `${year}-01`,
    periodTo: `${year}-12`,
    periodMode: 'selected',
    metricIds: ['cost'],
    dimension: 'accountName',
    comparison: 'previous-year',
    dimensionSort: 'value',
    dimensionSortMetric: 'cost',
    expandedProjects: undefined,
  };
}
export function costSourceQuery(
  annual: AnnualCostResult,
  row?: AnalysisRecord,
  previous = false,
): DataQuery | undefined {
  const { data, query } = annual;
  const versions = previous ? data.comparisonSourceVersions : data.sourceVersions;
  const versionIds = versions?.filter((v) => v.dataset === 'revenue_cost').map((v) => v.versionId) || [];
  if (!versionIds.length) return undefined;
  const scope = previous ? data.comparisonScope : data.scope;
  if (!scope?.periodFrom || !scope.periodTo) return undefined;
  return {
    companyIds: data.scope.companyIds,
    periodFrom: scope.periodFrom,
    periodTo: scope.periodTo,
    versionIds,
    revenueSource: revenueSource('cost', previous ? (data.comparisonRuleVersions ?? []) : data.ruleVersions),
    ...(!previous && query.releaseId && { releaseId: query.releaseId }),
    currency: row ? row.currency || undefined : query.currency,
    filters: [
      ...query.filters,
      ...(row
        ? [
            { field: 'accountName', operator: 'eq' as const, value: row.dimension },
            { field: 'unit', operator: 'eq' as const, value: row.sourceUnit ?? row.unit },
            ...(row.currency === null
              ? [{ field: 'amountCurrency', operator: 'eq' as const, value: null }]
              : []),
          ]
        : []),
    ],
    sort: query.sort,
    page: 1,
    pageSize: 100,
  };
}
export function costVersionsConsistent(results: AnnualCostResult[]) {
  const seen = new Map<string, string>();
  for (const { data } of results)
    for (const v of [...data.sourceVersions, ...(data.comparisonSourceVersions || [])]) {
      const key = `${v.dataset}:${v.partitionId}`;
      if (seen.has(key) && seen.get(key) !== v.versionId) return false;
      seen.set(key, v.versionId);
    }
  const rules = new Map<string, string>();
  for (const { data } of results)
    for (const rule of [...data.ruleVersions, ...(data.comparisonRuleVersions || [])]) {
      const key = `${rule.companyId}:${rule.ruleKey}`;
      if (rules.has(key) && rules.get(key) !== rule.versionId) return false;
      rules.set(key, rule.versionId);
    }
  return true;
}

export interface CostComparisonRow extends AnalysisRecord {
  priorOnly?: AnnualCostResult;
  currentIncomplete?: boolean;
}
export function costComparisonRows(
  current: AnnualCostResult,
  previous?: AnnualCostResult,
): CostComparisonRow[] {
  const rows: CostComparisonRow[] = current.data.table.filter((row) => row.metric === 'cost');
  const identities = new Set(rows.map(costIdentity));
  for (const old of previous?.data.table.filter((row) => row.metric === 'cost') || []) {
    if (!identities.has(costIdentity(old)))
      rows.push({
        ...old,
        value: null,
        status:
          current.data.readiness.groupsTruncated || current.data.readiness.status === 'PENDING'
            ? 'PENDING'
            : 'NO_DATA',
        share: null,
        shareStatus: 'NO_DATA',
        comparison: { status: 'PENDING', value: old.value, change: null, changeRate: null },
        priorOnly: previous,
        currentIncomplete:
          current.data.readiness.groupsTruncated || current.data.readiness.status === 'PENDING',
      });
  }
  return rows;
}
