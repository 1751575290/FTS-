import type { DataQuery } from '../../api/types';
import type { AnalyticsResult, MetricComparison } from '../analytics/analyticsTypes';
export type ExpenseView = 'overview' | 'composition' | 'special' | 'behavior';
export interface ExpenseRequest {
  scope: DataQuery;
  view: ExpenseView;
  dimension: string;
  specialty: string;
  order: 'none' | 'asc' | 'desc';
}
export interface ExpenseRow {
  dimension: string | null;
  currency: string;
  unit: string;
  value: string | null;
  status: string;
  count: number;
  share?: string | null;
  shareStatus?: string;
  period?: string;
  comparisons?: Record<string, MetricComparison>;
}
export interface ExpenseSection {
  id: string;
  title: string;
  dimension: string;
  query: DataQuery;
  rows: ExpenseRow[];
  monthly: ExpenseRow[];
  pairedMonthly?: (ExpenseRow & { costBehavior: string })[];
  totals: ExpenseRow[];
  truncated: boolean;
  comparisonQueries: Record<string, DataQuery>;
}
export type ExpenseCard = AnalyticsResult['metrics'][number] & {
  share?: string | null;
  sourceQuery?: DataQuery;
};
export interface ExpenseResult {
  payroll?: {
    companyId: string;
    companyName: string;
    period: string;
    currency: string | null;
    unit: string | null;
    staffRowId: string | null;
    staffVersionId: string | null;
    amount: string | null;
    headcount: string | null;
    perPerson: string | null;
  }[];
  scope: DataQuery;
  metricScope?: DataQuery;
  metrics: ExpenseCard[];
  rate: AnalyticsResult['metrics'][number];
  denominatorQuery?: DataQuery;
  rateCoverageNotice?: string;
  trendCoverageNotice?: string;
  rateSeries: { dimension: string; currency: string; sourceUnit: string; value: string | null }[];
  sections: ExpenseSection[];
  notes: string[];
}
export const expenseDimensions = [
  ['expenseAccountLevel3', '三级科目'],
  ['expenseAccountLevel2', '二级科目'],
  ['departmentName', '部门'],
  ['counterpartyName', '供应商／客商'],
  ['projectName', '游戏项目'],
  ['budgetItemName', '预算项目'],
  ['accountName', '完整科目'],
  ['companyName', '公司'],
  ['costBehavior', '成本性态'],
].map(([value, label]) => ({ value, label }));
export const expenseSpecialties = [
  '职工薪酬',
  '外包服务费',
  '折旧摊销',
  '固定资产折旧费',
  '无形资产摊销费',
  '游戏项目摊销',
  '使用权资产折旧',
  '中介服务费',
  '业务招待费',
  '差旅费',
  '交通费',
  '办公费',
  '物业租赁费',
  'AI工具费用',
  '全部专项',
];
export const compositionSummary = '四项期间费用';
