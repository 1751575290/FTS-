import type { DataQuery, DataRow } from '../../api/types';
import type { TaxDataset, TaxResult } from './taxData';

// Entirely invented fixtures. No uploaded workbook, real company, policy threshold or live query is used.
// They are isolated from imports, publication and real-data exports.
export const demoTaxCompanies = [
  { value: 'DEMO-A', label: '演示公司甲' },
  { value: 'DEMO-B', label: '演示公司乙' },
  { value: 'DEMO-C', label: '演示公司丙' },
];
export const demoTaxPeriods = ['2025-10', '2025-11', '2025-12'];
const observations: DataRow[] = [];
const cases: DataRow[] = [];
const titles = ['发票资料核对', '研发优惠资料复核', '跨期申报核对'];
for (const [p, period] of demoTaxPeriods.entries()) {
  for (const [c, company] of demoTaxCompanies.entries()) {
    const scale = BigInt(c + p + 2);
    const region = ['上海·浦东', '江苏', '境外·演示地区'][c];
    const put = (report: string, metric: string, value: string, unit = '万元', category = company.label) => {
      const row = observations.length + 2;
      observations.push({
        id: `demo-observation-${row}`,
        batchId: 'DEMO-ONLY',
        sheet: '演示税务指标',
        row,
        values: {
          companyId: company.value,
          companyName: company.label,
          period,
          report,
          metric,
          category,
          value,
          currency: unit === '万元' ? 'CNY' : '',
          unit,
          sourcePeriod: period,
          sourceFile: '演示税务样例（非真实数据）',
          sourceSheet: '演示税务指标',
          sourceCell: `F${row}`,
          basis: '合成交互样例，不代表正式税务口径',
        },
      });
    };
    const money = (n: number) => `${BigInt(n) * scale}.00`;
    put('invoice', 'quota', money(100));
    put('invoice', 'used', money(65));
    put('invoice', 'remaining', money(35));
    put('invoice', 'utilization', '65.00', '%');
    put('payments', 'inflow', money(12));
    put('payments', 'outflow', money(80));
    put('payments', 'accrued', money(88));
    put('regions', ['shanghai', 'domestic', 'overseas'][c], money(80), '万元', region);
    [25, 8, 30, 7, 6, 4].forEach((value, index) =>
      put(
        'tax-types',
        `tax-${index}`,
        money(value),
        '万元',
        ['企业所得税', '个人所得税', '增值税', '财产与行为税', '数字服务税', '其他税金'][index],
      ),
    );
    put('research', 'staffRatio', ['38.00', '46.00', '32.00'][c], '%');
    put('research', 'expenseRatio', ['14.00', '18.00', '11.00'][c], '%');
    put('research', 'researchExpense', money(48));
    for (const [metric, n] of Object.entries({
      profit: 120,
      adjustment: 20,
      adjustedIncome: 140,
      lossUsed: 30,
      taxPayable: 22,
    }))
      put('adjustments', metric, money(n));
    for (const [metric, n] of Object.entries({
      revenue: 400,
      advertising: 40,
      remaining: 20,
      carryforward: 8,
      adjustment: 2,
    }))
      put('advertising', metric, money(n));
    put('advertising', 'currentRatio', '10.00', '%');
    put('advertising', 'previousRatio', '12.00', '%');
    for (const [metric, n] of Object.entries({ expense: 8, revenue: 400, limit: 2, adjustment: 6 }))
      put('entertainment', metric, money(n));
    for (const [metric, n] of Object.entries({ lossByYear: 25, available: 100, expiring: 25, profit: 120 }))
      put('loss', metric, money(n));
    put('risk-overview', 'riskCount', '3', '项');
    put('risk-overview', 'completed', '1', '项');
    put('risk-overview', 'completion', '33.3333', '%');
    for (let i = 0; i < 3; i++) {
      const category = ['发票管理', '研发优惠', '申报管理'][i];
      put('risk-details', 'categoryCount', '1', '项', category);
      const row = cases.length + 2;
      cases.push({
        id: `demo-case-${row}`,
        batchId: 'DEMO-ONLY',
        sheet: '演示税务事项',
        row,
        values: {
          companyId: company.value,
          companyName: company.label,
          period,
          caseId: `DEMO-${period}-${c}-${i}`,
          category,
          description: titles[i],
          owner: '演示税务组',
          status: ['待处理', '处理中', '已完成'][i],
          occurredOn: `${period}-05`,
          dueOn: `${period}-${[20, 25, 28][i]}`,
          milestone: ['资料补齐', '口径复核', '完成归档'][i],
          sourcePeriod: period,
          sourceFile: '演示税务样例（非真实数据）',
          sourceSheet: '演示税务事项',
          sourceCell: `A${row}:N${row}`,
          basis: '合成事项，不代表真实税务风险',
        },
      });
    }
  }
}

// Filtering is permitted only for this finite synthetic fixture, never for downloaded financial rows.
export function queryTaxDemo(dataset: TaxDataset, query: DataQuery): TaxResult {
  const selected = (dataset === 'tax_case' ? cases : observations).filter(
    (row) =>
      (!query.companyIds.length || query.companyIds.includes(String(row.values.companyId))) &&
      (!query.periodFrom || String(row.values.period) >= query.periodFrom) &&
      (!query.periodTo || String(row.values.period) <= query.periodTo) &&
      query.filters.every((filter) =>
        filter.operator === 'in' && Array.isArray(filter.value)
          ? filter.value.includes(row.values[filter.field])
          : filter.operator === 'contains'
            ? String(row.values[filter.field] ?? '').includes(String(filter.value))
            : row.values[filter.field] === filter.value,
      ),
  );
  if (dataset === 'tax_case')
    selected.sort(
      (a, b) =>
        String(a.values.dueOn).localeCompare(String(b.values.dueOn)) ||
        String(a.values.caseId).localeCompare(String(b.values.caseId)),
    );
  return {
    items: selected.slice((query.page - 1) * query.pageSize, query.page * query.pageSize),
    chartRows: selected.length <= 200 ? selected : [],
    total: selected.length,
    page: query.page,
    pageSize: query.pageSize,
    chartTruncated: selected.length > 200,
    versionIds: [],
  };
}

export function taxDemoCsv(rows: DataRow[]): string {
  const keys = [
    'companyName',
    'companyId',
    'period',
    'report',
    'metric',
    'category',
    'value',
    'currency',
    'unit',
    'description',
    'owner',
    'status',
    'dueOn',
    'milestone',
    'sourceFile',
    'sourceSheet',
    'sourceCell',
  ];
  const cell = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  return (
    '\uFEFF' +
    [['演示数据（非真实财务结果）'], keys, ...rows.map((row) => keys.map((key) => row.values[key]))]
      .map((row) => row.map(cell).join(','))
      .join('\r\n')
  );
}

// KPI arithmetic is confined to the synthetic fixture. It never accepts actual server rows.
export function demoTaxMetrics(query: DataQuery) {
  const rows = queryTaxDemo('tax_observation', { ...query, page: 1, pageSize: 100 }).chartRows;
  const units = 10000n;
  const decimal = (value: string) => {
    const [whole, fraction = ''] = value.split('.');
    return BigInt(whole) * units + BigInt(fraction.padEnd(4, '0'));
  };
  const text = (value: bigint) => `${value / units}.${String(value % units).padStart(4, '0')}`;
  const sums = new Map<string, { value: bigint; unit: string }>();
  for (const row of rows) {
    const key = String(row.values.metric),
      unit = String(row.values.unit);
    if (unit === '%') continue;
    sums.set(key, { value: (sums.get(key)?.value || 0n) + decimal(String(row.values.value)), unit });
  }
  const result = new Map([...sums].map(([key, item]) => [key, { value: text(item.value), unit: item.unit }]));
  for (const [key, numerator, denominator] of [
    ['utilization', 'used', 'quota'],
    ['completion', 'completed', 'riskCount'],
  ]) {
    const n = sums.get(numerator)?.value,
      d = sums.get(denominator)?.value;
    if (n !== undefined && d !== undefined && d > 0n)
      result.set(key, { value: text((n * 100n * units) / d), unit: '%' });
  }
  return result;
}
