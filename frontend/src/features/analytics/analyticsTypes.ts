import type { DataQuery, Filter } from '../../api/types';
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
  dimensionOrder?: 'asc' | 'desc';
  dimensionSort?: 'none' | 'value' | 'change' | 'changeRate' | 'dimension';
  dimensionSortMetric?: string;
  periodMode?: 'latest-year' | 'selected';
  expandedProjects?: string[];
}
export interface ExpensePanelState {
  compositionBars?: boolean;
  composition?: boolean;
  periodSummary?: boolean;
  monthly?: boolean;
  period?: [string, string];
  comparison?: string;
  behavior?: string;
  showValues?: boolean;
}
export interface AnalyticsState {
  expenseBehavior?: boolean;
  expenseCategory?: string;
  expensePanels?: Record<string, ExpensePanelState>;
  applied: AnalyticsQuery;
  mode: string;
  chartMode: string;
  activeMetric?: string;
  comparisonDisabled?: boolean;
}
export interface MetricComparison {
  status: string;
  value?: string | null;
  change?: string | null;
  changeRate?: string | null;
  reason?: string;
  periodFrom?: string;
  periodTo?: string;
  version?: string;
  currentValue?: string | null;
  currentPeriodFrom?: string;
  currentPeriodTo?: string;
  currentVersion?: string;
}
export interface AnalysisRecord {
  metric: string;
  dimension: string | null;
  currency: string | null;
  unit: string | null;
  sourceUnit?: string | null;
  value: string | null;
  status: string;
  dimensionKey?: string;
  projectGroup?: string | null;
  projectChildCount?: number;
  projectId?: string | null;
  dimensionFilters?: Filter[];
  share?: string | null;
  shareStatus?: string;
  comparison?: {
    status: string;
    value?: string | null;
    change?: string | null;
    changeRate?: string | null;
    dimension?: string | null;
  };
}
export function analysisDimensionLabel(row: AnalysisRecord) {
  const label = row.dimension ?? (row.projectGroup === null ? '项目编码缺失' : '空值');
  const code = row.projectId || row.projectGroup;
  return code && label !== code ? `${label}（${code}）` : label;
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
  readiness: {
    status: string;
    reasons: string[];
    groupsTruncated: boolean;
    missingCoverage?: { companyId: string; dataset: string; period: string }[];
  };
  metrics: {
    key: string;
    label: string;
    value: string | null;
    currency: string | null;
    unit: string | null;
    status: string;
    definition: string;
    dimensionNotice?: string;
    sourceDatasets: string[];
    reasons: string[];
    groups: { currency: string | null; unit: string | null; value: string | null; status: string }[];
    comparison: { status: string; value: string | null; change: string | null; changeRate: string | null };
    comparisons?: Record<string, MetricComparison>;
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
  cardProjects?: {
    status: string;
    count: number;
    rows: (AnalysisRecord & { profit: string | null; costPresent: boolean })[];
  };
  metricScope?: AnalyticsResult['scope'];
  metricSourceVersions?: AnalyticsResult['sourceVersions'];
  metricRuleVersions?: AnalyticsResult['ruleVersions'];
  metricVersion?: string;
  comparisonSourceVersions?: AnalyticsResult['sourceVersions'];
  comparisonNotice?: string;
  companyCoverageNotice?: string;
  comparisonRuleVersions?: AnalyticsResult['ruleVersions'];
  comparisonScope?: { periodFrom?: string; periodTo?: string };
  cardComparisonSources?: Record<
    string,
    {
      sourceVersions: AnalyticsResult['sourceVersions'];
      ruleVersions: AnalyticsResult['ruleVersions'];
      scope?: { periodFrom?: string; periodTo?: string };
      currentSourceVersions?: AnalyticsResult['sourceVersions'];
      currentRuleVersions?: AnalyticsResult['ruleVersions'];
      currentScope?: { periodFrom?: string; periodTo?: string };
    }
  >;
  lossProjects?: AnalysisRecord[];
  lossProjectsStatus?: string;
  projectChildren?: AnalysisRecord[];
  projectChildrenTruncated?: boolean;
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
