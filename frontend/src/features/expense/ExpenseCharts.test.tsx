import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { plots } from '../../test/plotHarness';
import { ExpenseCharts } from './ExpenseCharts';
import type { ExpenseSection } from './expenseTypes';

vi.mock('@ant-design/plots', async () => ({
  Column: (await import('../../test/plotHarness')).PlotHarness,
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
      { ...row, dimension: '研发费用', value: '100.10', share: '7.5135', shareStatus: 'READY' },
      { ...row, dimension: '管理费用', value: '1234.565' },
      { ...row, dimension: '财务费用', value: '-2.40', share: '-0.1801', shareStatus: 'READY' },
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
    { name: '研发费用', value: '100.10 元 · 占比 7.51%', color: '#e8872f' },
    { name: '管理费用', value: '1,234.57 元 · 占比 —', color: '#555b64' },
    { name: '财务费用', value: '-2.40 元 · 占比 -0.18%', color: '#f5b779' },
  ]);
  expect(bars.labels[0].text(bars.data[1])).toBe('1,234.57');
  expect(line.tooltip.items[0](line.data[0])).toMatchObject({ name: '费用率', value: '12.35%' });
  const legend = screen.getByRole('group', { name: '费用图例' });
  expect(
    legend.compareDocumentPosition(screen.getByRole('img')) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(legend).toHaveTextContent('费用率（右轴）');
  const toggle = screen.getByRole('button', { name: '管理费用' });
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-pressed', 'false');
  const visible = () => (plots.get(screen.getByRole('img'))!.config.children as any[])[0].data;
  expect(visible().map((p: { category: string }) => p.category)).toEqual(['研发费用', '财务费用']);
  fireEvent.click(toggle);
  expect(visible()).toHaveLength(3);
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

it('colors by column share even when showing amounts', () => {
  const row = { currency: 'CNY', unit: '元', status: 'READY', count: 1, dimension: '研发费用' };
  const section: ExpenseSection = {
    id: 'overview',
    title: '费用',
    dimension: 'accountLevel1',
    rows: [],
    totals: [],
    comparisonQueries: {},
    truncated: false,
    query: { companyIds: [], filters: [], sort: [], page: 1, pageSize: 50 },
    monthly: [
      { ...row, period: '2025-01', value: '30', share: '30' },
      { ...row, period: '2025-02', value: '3000', share: '30' },
      { ...row, period: '2025-03', value: '30', share: '60' },
      { ...row, period: '2025-04', value: '30', share: null },
    ],
  };
  const view = (showValues: boolean) => (
    <ExpenseCharts
      kind="composition"
      section={section}
      rateSeries={[]}
      showValues={showValues}
      onSource={vi.fn()}
    />
  );
  const { rerender } = render(view(false));
  const colors = () => screen.getAllByRole('button').map((b) => b.style.backgroundColor);
  const initial = colors();
  expect(initial[0]).toBeTruthy();
  expect(initial[0]).toBe(initial[1]);
  expect(initial[0]).not.toBe(initial[2]);
  expect(initial[3]).toBe('');
  rerender(view(true));
  expect(colors()).toEqual(initial);
});

it('shows one signed percentage bar per level-three account and drills into the chosen month', () => {
  const row = { currency: 'CNY', unit: '元', status: 'READY', count: 1, period: '2025-12' };
  const section: ExpenseSection = {
    id: 'special',
    title: '职工薪酬专项分析',
    dimension: 'expenseAccountLevel3',
    rows: [],
    totals: [],
    comparisonQueries: {},
    truncated: false,
    query: {
      companyIds: [],
      filters: [],
      sort: [],
      page: 1,
      pageSize: 50,
      periodFrom: '2025-12',
      periodTo: '2025-12',
    },
    monthly: [
      { ...row, dimension: '工资', value: '105', share: '105', shareStatus: 'SIGNED' },
      { ...row, dimension: '福利费', value: '-5', share: '-5', shareStatus: 'SIGNED' },
      { ...row, dimension: '奖金', value: '0', share: '0' },
      { ...row, dimension: '工资', period: '2025-11', value: '0', share: null },
    ],
  };
  const drill = vi.fn();
  render(
    <ExpenseCharts section={section} kind="monthly" rateSeries={[]} showValues={false} onSource={drill} />,
  );
  const legend = screen.getByRole('group', { name: '三级科目占比图例' });
  const wage = screen.getByRole('button', { name: /工资.*105.00%/ });
  expect(legend.compareDocumentPosition(wage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByRole('button', { name: /奖金.*0.00%/ })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /福利费.*-5.00%/ }));
  expect(drill).toHaveBeenCalledWith(section.monthly[1]);
  cleanup();
  section.query.periodFrom = section.query.periodTo = '2025-11';
  render(
    <ExpenseCharts section={section} kind="monthly" rateSeries={[]} showValues={false} onSource={drill} />,
  );
  expect(screen.getByText('占比不可用')).toBeVisible();
  expect(screen.queryByText('105.00%')).toBeNull();
  cleanup();
  section.query.periodFrom = '2025-01';
  section.query.periodTo = '2025-12';
  render(
    <ExpenseCharts section={section} kind="monthly" rateSeries={[]} showValues={false} onSource={drill} />,
  );
  expect(screen.getByRole('button', { name: '只看工资' })).toBeVisible();
});

it.each([
  ['departmentLevel3', '部门'],
  ['counterpartyName', '供应商／客商'],
  ['projectName', '游戏项目'],
])('shows individual percentages for a single month by %s', (dimension, label) => {
  const row = { currency: 'CNY', unit: '元', status: 'READY', count: 1, period: '2025-12' };
  const section: ExpenseSection = {
    id: 'special',
    title: '薪酬',
    dimension,
    rows: [],
    totals: [],
    comparisonQueries: {},
    truncated: false,
    query: {
      companyIds: [],
      filters: [],
      sort: [],
      page: 1,
      pageSize: 50,
      periodFrom: '2025-12',
      periodTo: '2025-12',
    },
    monthly: [
      { ...row, dimension: '发行中心-运营部', value: '160', share: '80' },
      { ...row, dimension: '市场部', value: '40', share: '20' },
    ],
  };
  const drill = vi.fn();
  render(
    <ExpenseCharts section={section} kind="monthly" rateSeries={[]} showValues={false} onSource={drill} />,
  );
  const legend = screen.getByRole('group', { name: label + '占比图例' });
  const ops = screen.getByRole('button', { name: /运营部.*80.00%/ });
  expect(legend.compareDocumentPosition(ops) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText('20.00%')).toBeVisible();
  if (dimension === 'projectName') expect(screen.getByText('160.00 元')).toBeVisible();
  fireEvent.click(ops);
  expect(drill).toHaveBeenCalledWith(section.monthly[0]);
});
