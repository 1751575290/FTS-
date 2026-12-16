import type { DataQuery } from '../../api/types';
export const metricOptions: Record<string, { key: string; label: string; dataset: string }[]> = {
  revenue: [
    { key: 'revenue', label: '营业收入', dataset: 'revenue_cost' },
    { key: 'cost', label: '营业成本', dataset: 'revenue_cost' },
    { key: 'grossProfit', label: '毛利', dataset: 'revenue_cost' },
    { key: 'grossMargin', label: '毛利率', dataset: 'revenue_cost' },
  ],
  expense: [
    { key: 'expense', label: '费用总额', dataset: 'expense' },
    { key: 'expenseRatio', label: '费用率', dataset: 'expense' },
  ],
  investment: [
    { key: 'carryingValue', label: '投资账面价值', dataset: 'investment_position' },
    { key: 'fundCarryingValue', label: '基金账面价值', dataset: 'fund_position' },
    { key: 'investmentPnl', label: '投资损益', dataset: 'investment_pnl' },
    { key: 'topConcentration', label: '最大单一被投方占比', dataset: 'investment_position' },
  ],
};
export const statusLabels: Record<string, string> = {
  READY: '已就绪',
  PENDING: '待确认口径',
  NO_DATA: '无数据',
  MIXED_CURRENCY: '按币种或单位分别展示',
  UNDEFINED: '分母为零 · 未定义',
  NOT_REQUESTED: '未选择比较',
};
export interface AnalyticsQuery extends DataQuery {
  metricIds: string[];
  dimension: string;
  comparison: string;
  asOfDate?: string;
}
export interface AnalyticsState {
  applied: AnalyticsQuery;
  mode: string;
  chartMode: string;
}
export interface AnalysisRecord {
  metric: string;
  dimension: string | null;
  currency: string | null;
  unit: string | null;
  sourceUnit?: string | null;
  value: string | null;
  status: string;
}
export interface AnalyticsResult {
  version: string;
  scope: {
    companyIds: string[];
    periodFrom?: string;
    periodTo?: string;
    asOfDate?: string;
    releaseId?: string;
  };
  readiness: { status: string; reasons: string[]; groupsTruncated: boolean };
  metrics: {
    key: string;
    label: string;
    value: string | null;
    currency: string | null;
    unit: string | null;
    status: string;
    definition: string;
    sourceDatasets: string[];
    reasons: string[];
    groups: { currency: string | null; unit: string | null; value: string | null; status: string }[];
    comparison: { status: string; value: string | null; change: string | null; changeRate: string | null };
  }[];
  series: AnalysisRecord[];
  breakdowns: AnalysisRecord[];
  table: AnalysisRecord[];
  sourceVersions: {
    dataset: string;
    partitionId: string;
    versionId: string;
    companyId: string;
    asOfDate?: string;
  }[];
  ruleVersions: { companyId: string; ruleKey: string; versionId: string; version: number }[];
}
export function primaryDataset(module: string, metrics: string[]) {
  if (module === 'revenue') return 'revenue_cost';
  if (module === 'expense') return 'expense';
  if (metrics.length === 1 && metrics[0] === 'fundCarryingValue') return 'fund_position';
  if (metrics.length === 1 && metrics[0] === 'investmentPnl') return 'investment_pnl';
  return 'investment_position';
}

export const metricNames = Object.fromEntries(
  Object.values(metricOptions)
    .flat()
    .map((metric) => [metric.key, metric.label]),
);

export const breakdownMetricNames: Record<string, string> = {
  ...metricNames,
  topConcentration: '维度敞口占比',
};
