import { expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderApp } from '../../test/render';
import { RevenueMetricCards } from './RevenueMetricCards';
import type { AnalyticsResult } from './analyticsTypes';

it('shows directional changes and rounds percentages while retaining exact amounts and missing baselines', () => {
  const metric = (key: string, change: string, changeRate: string | null) => ({
    key,
    label: key,
    value: key === 'grossMargin' ? '42.99945' : '100',
    currency: 'CNY',
    unit: key === 'grossMargin' ? '%' : '元',
    status: 'READY',
    definition: '',
    sourceDatasets: [],
    reasons: [],
    groups: [],
    comparison: { status: 'NOT_REQUESTED', value: null, change: null, changeRate: null },
    comparisons: {
      'previous-year': { status: 'READY', value: '50', change, changeRate },
      'previous-period':
        key === 'cost'
          ? { status: 'READY', value: '100', change: '0.00', changeRate: '0' }
          : { status: 'PENDING', reason: '缺少基期数据' },
    },
  });
  const data: AnalyticsResult = {
    version: 'synthetic',
    companyCoverageNotice: '环比公司覆盖不同，按各月实际金额计算',
    scope: { companyIds: [], periodFrom: '2025-12', periodTo: '2025-12' },
    readiness: { status: 'READY', reasons: [], groupsTruncated: false },
    metrics: [
      metric('revenue', '9007199254740993.01', '159.1742'),
      metric('cost', '-2.50', '-5.125'),
      metric('grossProfit', '7.25', null),
      metric('grossMargin', '2.125', '10'),
    ],
    series: [],
    table: [],
    breakdowns: [],
    sourceVersions: [],
    ruleVersions: [],
  };
  renderApp(
    <RevenueMetricCards
      data={data}
      datasets={[]}
      activeMetric="all"
      busy={false}
      onSelect={vi.fn()}
      onSource={vi.fn()}
    />,
  );
  expect(
    within(screen.getByRole('button', { name: '按营业收入查看图表' })).getByText(
      '+9,007,199,254,740,993.01 元',
    ),
  ).toBeVisible();
  expect(screen.getByText('+159.17%')).toBeVisible();
  expect(screen.getByText('环比公司覆盖不同，按各月实际金额计算')).toBeVisible();
  expect(screen.getByText('-5.13%')).toBeVisible();
  expect(screen.getByText('-2.50 元')).toBeVisible();
  expect(screen.getByText('+7.25 元')).toBeVisible();
  expect(screen.getByText('基期为零，变动率未定义')).toBeVisible();
  const margin = within(screen.getByRole('button', { name: '按毛利率查看图表' }));
  expect(margin.getByText('+2.13%')).toBeVisible();
  expect(margin.getByText('43.00')).toBeVisible();
  expect(screen.queryByText(/个百分点/)).not.toBeInTheDocument();
  expect(screen.getAllByRole('img', { name: '上升' })).toHaveLength(3);
  expect(screen.getAllByRole('img', { name: '下降' })).toHaveLength(1);
  expect(screen.getByText('0.00%')).toBeVisible();
  expect(screen.getAllByText('缺少基期数据')).toHaveLength(3);
});
