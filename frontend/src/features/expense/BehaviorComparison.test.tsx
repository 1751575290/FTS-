import { it, expect, vi } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import { renderApp } from '../../test/render';
import { CompositionBars } from './CompositionBars';
import { ExpensePanel } from './ExpensePanel';
import type { ExpenseRequest, ExpenseRow } from './expenseTypes';
import type { ComponentProps } from 'react';
import type { FinancialChart } from '../../components/FinancialChart';

const state = vi.hoisted(() => ({ chart: null as ComponentProps<typeof FinancialChart> | null }));
vi.mock('../../components/FinancialChart', () => ({
  FinancialChart: (props: ComponentProps<typeof FinancialChart>) => {
    state.chart = props;
    return <div role="img" aria-label={props.label} />;
  },
}));
vi.mock('@ant-design/plots', () => ({ Bar: () => null, Column: () => null }));
it('uses combined monthly shares, preserves empty months and drills by cost type', async () => {
  const query = {
    companyIds: ['A'],
    periodFrom: '2025-01',
    periodTo: '2025-02',
    page: 1,
    pageSize: 50,
    filters: [],
    sort: [],
    versionIds: ['v1'],
  };
  const source = vi.fn(),
    controls = vi.fn();
  renderApp(
    <ExpensePanel
      section={{
        id: 'behavior',
        dimension: 'costBehavior',
        query,
        title: '成本性态分布',
        rows: [],
        monthly: [],
        pairedMonthly: ['固定成本', '变动成本'].map((costBehavior, i) => ({
          period: '2025-01',
          currency: 'CNY',
          unit: '元',
          dimension: '薪酬',
          value: i ? '40' : '60',
          share: i ? '40' : '60',
          count: 1,
          status: 'READY',
          costBehavior,
        })),
        totals: [],
        truncated: false,
        comparisonQueries: {},
      }}
      request={{ view: 'behavior', scope: query, dimension: 'costBehavior', specialty: '', order: 'none' }}
      rateSeries={[]}
      onSource={source}
      onOverview={vi.fn()}
      onControls={controls}
      controls={{}}
    />,
  );
  await screen.findByRole('img', { name: /固定.*变动/ });
  expect(state.chart?.option.series).toMatchObject([
    { stack: '固定成本', data: [{ value: 60 }, null] },
    { stack: '变动成本', data: [{ value: 40 }, null] },
  ]);
  expect(screen.getByText('40.00%')).toBeVisible();
  expect(screen.getByText('60.00%')).toBeVisible();
  expect(screen.getByText('占两类合计')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '数据明细' }));
  expect(source).toHaveBeenCalledWith(
    expect.objectContaining({
      filters: [{ field: 'costBehavior', operator: 'in', value: ['固定成本', '变动成本'] }],
    }),
  );
  state.chart?.onPoint(1, 0, null);
  expect(source).toHaveBeenCalledWith(
    expect.objectContaining({
      periodFrom: '2025-01',
      periodTo: '2025-01',
      versionIds: ['v1'],
      filters: expect.arrayContaining([
        { field: 'costBehavior', operator: 'eq', value: '变动成本' },
        { field: 'expenseAccountLevel2', operator: 'eq', value: '薪酬' },
      ]),
    }),
  );
  fireEvent.click(screen.getByText('月度构成'));
  expect(controls).toHaveBeenCalledWith(expect.objectContaining({ monthly: true }));
});

it('keeps each stack in server order when categories change rank', () => {
  const rows: ExpenseRow[] = ['工资', '房租', '房租', '工资'].map((dimension, i) => ({
    dimension,
    currency: 'CNY',
    unit: '元',
    period: '2025-01',
    count: 1,
    value: String([35, 25, 22, 18][i]),
    share: String([35, 25, 22, 18][i]),
    status: 'READY',
  }));
  const source = vi.fn();
  renderApp(
    <CompositionBars
      months={['2025-01']}
      rows={rows}
      title="对比"
      share
      percentageLabels
      paired={{
        names: ['固定成本', '变动成本'],
        stackOf: (r) => (rows.indexOf(r) < 2 ? '固定成本' : '变动成本'),
      }}
      onSource={source}
    />,
  );
  state.chart?.onPoint(2, 0, null);
  expect(source).toHaveBeenCalledWith(rows[2]);
});
