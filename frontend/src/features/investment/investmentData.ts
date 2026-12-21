import type { DataQuery, Filter } from '../../api/types';
import { formatPercentage } from '../../components/format';

export const topics = {
  mix: '投资资产构成',
  projects: '项目集中度',
  profits: '利润影响',
  losses: '减值影响前十',
  risk: '投资风险',
  funds: '基金持仓',
  holdings: '基金对外投资',
};
export type Topic = keyof typeof topics;
export function datasetOf(topic: Topic) {
  return topic === 'funds' ? 'fund_position' : topic === 'holdings' ? 'fund_project' : 'investment_position';
}
export interface Point {
  company?: string;
  label: string | null;
  id: string | null;
  account: string | null;
  value: string | null;
  share: string | null;
  cumulative?: string | null;
  income?: string | null;
  fair?: string | null;
  loss?: string | null;
  profit?: string | null;
  cost?: string | null;
  dpi?: string | null;
  missing?: number;
  cashRisk?: string[];
  revenueRisk?: string[];
  assetRisk?: string[];
}
export interface Portfolio {
  missingCost: number;
  dates: string[];
  currency: string;
  unit: string;
  count: number;
  missing: number;
  missingProfit: number;
  missingLoss: number;
  total: string | null;
  profit: string | null;
  loss: string | null;
  accumulated: string | null;
  cost: string | null;
  accounts: Point[];
  assets: Point[];
  projects: Point[];
  profits: Point[];
  losses: Point[];
}
export interface Board {
  dataset: string;
  asOfDate: string | null;
  query: DataQuery;
  groups: Portfolio[];
}
export function amount(val?: string | null, pct = false) {
  return val == null ? '—' : formatPercentage(val) + (pct ? '%' : '');
}
export function sourceQuery(q: DataQuery, g: Portfolio, topic: Topic, point?: Point, inner = false) {
  const filters: Filter[] = [...q.filters, { field: 'unit', operator: 'eq', value: g.unit }];
  if (point) {
    if (topic === 'mix' || topic === 'profits') {
      filters.push({ field: 'accountName', operator: 'eq', value: point.account });
      if (topic === 'mix' && !inner) filters.push({ field: 'category', operator: 'eq', value: point.label });
    } else {
      filters.push({
        field: topic === 'funds' ? 'fundId' : topic === 'holdings' ? 'projectId' : 'investeeId',
        operator: 'eq',
        value: point.id,
      });
      filters.push({
        field: datasetOf(topic) === 'investment_position' ? 'companyId' : 'reportingCompanyId',
        operator: 'eq',
        value: point.company,
      });
    }
  }
  return { ...q, currency: g.currency, filters };
}
