import { it, expect, vi } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import { renderApp } from '../../test/render';
import { ExpensePanel } from './ExpensePanel';
import type { ExpenseRequest } from './expenseTypes';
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
vi.mock('../../api/client', () => ({
  api: async (_url: string, init: RequestInit) => {
    const q = JSON.parse(String(init.body)) as ExpenseRequest;
    const fixed = q.scope.filters.some((f) => f.value === '固定成本');
    return {
      sections: [
        {
          id: 'special',
          dimension: q.dimension,
          query: q.scope,
          monthly: [
            {
              currency: 'CNY',
              unit: '元',
              period: '2025-01',
              status: 'READY',
              dimension: '薪酬',
              value: fixed ? '20' : '30',
              share: fixed ? '40' : '75',
            },
          ],
        },
      ],
    };
  },
}));
it('defaults to parallel independently scoped stacks, preserves empty months and drills by cost type', async () => {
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
    { stack: '固定成本', data: [40, null] },
    { stack: '变动成本', data: [75, null] },
  ]);
  expect(screen.getByText('75.00%')).toBeVisible();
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
