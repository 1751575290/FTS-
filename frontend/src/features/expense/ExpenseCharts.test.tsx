import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { plots } from '../../test/plotHarness';
import { ExpenseCharts } from './ExpenseCharts';
import type { ExpenseSection } from './expenseTypes';

vi.mock('@ant-design/plots', async () => ({
  DualAxes: (await import('../../test/plotHarness')).PlotHarness,
}));

it('uses the category, segment colour and original decimals in a stacked expense tooltip', () => {
  const row = { period: '2025-12', currency: 'CNY', unit: '元', status: 'READY', count: 1 };
  const section: ExpenseSection = {
    id: 'overview',
    title: '费用',
    dimension: 'accountLevel1',
    rows: [],
    totals: [],
    query: {
      companyIds: [],
      filters: [],
      sort: [],
      page: 1,
      pageSize: 50,
      periodFrom: '2025-01',
      periodTo: '2025-12',
    },
    comparisonQueries: {},
    truncated: false,
    monthly: [
      { ...row, dimension: '研发费用', value: '100.10' },
      { ...row, dimension: '管理费用', value: '1234.565' },
      { ...row, dimension: '财务费用', value: '-2.40' },
    ],
  };
  render(
    <ExpenseCharts
      section={section}
      kind="overview"
      showValues
      onSource={vi.fn()}
      rateSeries={['2025-10', '2025-12'].map((dimension) => ({
        dimension,
        currency: 'CNY',
        sourceUnit: '元',
        value: '12.345',
      }))}
    />,
  );
  const [bars, line] = plots.get(screen.getByRole('img'))!.config.children as any[];
  expect(plots.get(screen.getByRole('img'))!.config.scale).toMatchObject({
    x: { domain: Array.from({ length: 12 }, (_, i) => '2025-' + String(i + 1).padStart(2, '0')) },
  });
  expect(bars.style.maxWidth).toBeLessThanOrEqual(60);
  expect(line.data[0].segment).not.toEqual(line.data[1].segment);
  expect(line.encode.series).toBe('segment');
  expect(bars.axis.y.labelFormatter(150000)).toBe('15万');
  expect(line.axis.y.labelFormatter(36.23)).toBe('36.23%');
  const tooltip = bars.tooltip.items[0];
  expect(tooltip).toBeTypeOf('function');
  expect(bars.data.map((point: unknown) => tooltip(point))).toEqual([
    { name: '研发费用', value: '100.10 元', color: '#e8872f' },
    { name: '管理费用', value: '1,234.57 元', color: '#555b64' },
    { name: '财务费用', value: '-2.40 元', color: '#f5b779' },
  ]);
  expect(bars.labels[0].text(bars.data[1])).toBe('1,234.57');
  expect(line.tooltip.items[0](line.data[0])).toMatchObject({ name: '费用率', value: '12.35%' });
});

it('shows one account per row with missing months, negatives and exact drilldown', () => {
  const base = { period: '2025-01', currency: 'CNY', unit: '元', status: 'READY', count: 1 };
  const monthly = Array.from({ length: 18 }, (_, i) => ({
    ...base,
    dimension: '科目' + i,
    value: i ? '0' : '-1234.50',
    share: i ? '0' : '-5.25',
    shareStatus: 'READY',
  }));
  const section: ExpenseSection = {
    id: '管理费用',
    title: '管理费用',
    dimension: 'expenseAccountLevel2',
    rows: [],
    totals: [],
    query: {
      companyIds: [],
      filters: [],
      sort: [],
      page: 1,
      pageSize: 50,
      periodFrom: '2025-01',
      periodTo: '2025-02',
    },
    comparisonQueries: {},
    truncated: false,
    monthly,
  };
  const drill = vi.fn();
  render(
    <ExpenseCharts
      section={section}
      kind="composition"
      rateSeries={[]}
      showValues={false}
      onSource={drill}
    />,
  );
  const table = screen.getByRole('table', { name: /管理费用/ });
  expect(table.querySelectorAll('tbody tr')).toHaveLength(18);
  expect(table.querySelector('tbody tr')?.textContent).toContain('-1,234.50');
  expect(table.querySelector('tbody tr td:last-child')?.textContent).toBe('—');
  expect(table.querySelectorAll('tbody tr')[1].textContent).toContain('0.00');
  const cell = screen.getByRole('button', { name: /科目0.*2025-01.*-5.25%/ });
  cell.click();
  expect(drill).toHaveBeenCalledWith(monthly[0]);
});
