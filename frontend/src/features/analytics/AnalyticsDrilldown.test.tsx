import { useState } from 'react';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { renderApp } from '../../test/render';
import { clearCsrf } from '../../api/client';
import type { DataQuery, Dataset } from '../../api/types';
import { AnalyticsWorkspace } from './AnalyticsWorkspace';

// JSDOM has no chart layout. Keep our chart adapter real and trigger the registered
// third-party click callback, then assert the actual workspace's emitted query.
const chartClicks = vi.hoisted(() => new Map<HTMLElement, (event: { dataIndex: number }) => void>());
vi.mock('echarts/core', () => ({
  use: () => {},
  init: (root: HTMLElement) => ({
    setOption: () => {},
    resize: () => {},
    dispose: () => chartClicks.delete(root),
    on: (_event: string, handler: (event: { dataIndex: number }) => void) => chartClicks.set(root, handler),
  }),
}));
const datasets: Dataset[] = [
  {
    id: 'revenue_cost',
    name: '收入成本明细',
    module: 'revenue',
    fields: [
      { key: 'projectName', label: '项目', type: 'string' },
      { key: 'unit', label: '单位', type: 'string' },
      { key: 'currency', label: '原币币种', type: 'string' },
      { key: 'amountCurrency', label: '报表币种', type: 'string' },
    ],
  },
];
let ratio = false;
let nullCurrency = false;
let sourceUnits = false;
const server = setupServer(
  http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' })),
  http.post('*/api/analytics/revenue/query', () => {
    const rows = (sourceUnits ? ['CNY', 'CNY'] : nullCurrency ? [null] : ['CNY', 'USD']).map(
      (currency, index) => ({
        metric: ratio ? 'grossMargin' : 'revenue',
        dimension: '合成项目',
        currency,
        unit: ratio ? '%' : '元',
        ...(sourceUnits && { sourceUnit: index ? '万元' : '元' }),
        value: '12.34',
        status: 'READY',
      }),
    );
    return HttpResponse.json({
      version: '分币种分析',
      scope: { companyIds: ['C001'] },
      readiness: { status: 'READY', reasons: [], groupsTruncated: false },
      metrics: [
        {
          key: 'revenue',
          label: '营业收入',
          value: null,
          currency: null,
          unit: '元',
          status: 'MIXED_CURRENCY',
          definition: '按币种独立展示',
          sourceDatasets: ['revenue_cost'],
          groups: [],
          reasons: [],
          comparison: { status: 'NOT_REQUESTED' },
        },
      ],
      series: [],
      breakdowns: rows,
      table: rows,
      sourceVersions: [
        { dataset: 'revenue_cost', companyId: 'C001', partitionId: 'p', versionId: 'source-fixed' },
      ],
      ruleVersions: [],
    });
  }),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  server.resetHandlers();
  clearCsrf();
  vi.restoreAllMocks();
  chartClicks.clear();
  ratio = false;
  nullCurrency = false;
  sourceUnits = false;
});
afterAll(() => server.close());
function Harness({ catalog = datasets }: { catalog?: Dataset[] }) {
  const [drill, setDrill] = useState<DataQuery>();
  return (
    <>
      <AnalyticsWorkspace module="revenue" datasets={catalog} onDrilldown={(_, query) => setDrill(query)} />
      <output aria-label="下钻范围">{JSON.stringify(drill)}</output>
    </>
  );
}
it.each(['table', 'chart'])(
  'retains the selected reporting currency and monetary unit through %s drilldown',
  async (mode) => {
    if (mode === 'chart') vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900);
    renderApp(<Harness />);
    await screen.findByText('分币种分析');
    if (mode === 'table') {
      await userEvent.click(screen.getByText('等价表格'));
      const table = within(screen.getByRole('table', { name: '分析等价表格' }));
      await userEvent.click(table.getAllByRole('button', { name: '查看来源明细' })[0]);
    } else {
      const chart = screen.getByRole('img', {
        name: '营业收入 · CNY · 元，精确数值和键盘下钻请使用等价表格',
      });
      act(() => chartClicks.get(chart)!({ dataIndex: 0 }));
    }
    expect(JSON.parse(screen.getByLabelText('下钻范围').textContent!)).toEqual({
      companyIds: ['C001'],
      currency: 'CNY',
      versionIds: ['source-fixed'],
      filters: [
        { field: 'projectName', operator: 'eq', value: '合成项目' },
        { field: 'unit', operator: 'eq', value: '元' },
      ],
      sort: [],
      page: 1,
      pageSize: 50,
    });
    await userEvent.click(screen.getByRole('button', { name: '收入成本明细来源' }));
    expect(JSON.parse(screen.getByLabelText('下钻范围').textContent!)).toEqual({
      companyIds: ['C001'],
      versionIds: ['source-fixed'],
      filters: [],
      sort: [],
      page: 1,
      pageSize: 50,
    });
  },
);
it('preserves a ratio currency without applying the derived percent unit to money source rows', async () => {
  ratio = true;
  renderApp(<Harness />);
  await screen.findByText('分币种分析');
  await userEvent.click(screen.getByText('等价表格'));
  await userEvent.click(
    within(screen.getByRole('table', { name: '分析等价表格' })).getAllByRole('button', {
      name: '查看来源明细',
    })[0],
  );
  const query = JSON.parse(screen.getByLabelText('下钻范围').textContent!);
  expect(query.currency).toBe('CNY');
  expect(query.filters).toEqual([{ field: 'projectName', operator: 'eq', value: '合成项目' }]);
});

it.each(['amountCurrency', 'currency'])(
  'constrains a missing reporting-currency group with the template reporting field %s',
  async (reportingField) => {
    nullCurrency = true;
    const catalog = datasets.map((dataset) => ({
      ...dataset,
      fields: dataset.fields?.filter(
        (field) => reportingField === 'amountCurrency' || field.key !== 'amountCurrency',
      ),
    }));
    renderApp(<Harness catalog={catalog} />);
    await screen.findByText('分币种分析');
    await userEvent.click(screen.getByText('等价表格'));
    await userEvent.click(
      within(screen.getByRole('table', { name: '分析等价表格' })).getByRole('button', {
        name: '查看来源明细',
      }),
    );
    const filters = JSON.parse(screen.getByLabelText('下钻范围').textContent!).filters;
    expect(filters).toContainEqual({
      field: reportingField,
      operator: 'eq',
      value: null,
    });
    if (reportingField === 'amountCurrency')
      expect(filters).not.toContainEqual({ field: 'currency', operator: 'eq', value: null });
  },
);
it.each(['table', 'chart'])(
  'retains separate source monetary units in same-currency ratio groups through %s drilldown',
  async (mode) => {
    ratio = true;
    sourceUnits = true;
    if (mode === 'chart') vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900);
    renderApp(<Harness />);
    await screen.findByText('分币种分析');
    if (mode === 'table') {
      await userEvent.click(screen.getByText('等价表格'));
      const table = within(screen.getByRole('table', { name: '分析等价表格' }));
      await userEvent.click(table.getAllByRole('button', { name: '查看来源明细' })[1]);
      const updatedTable = within(screen.getByRole('table', { name: '分析等价表格' }));
      expect(updatedTable.getByRole('columnheader', { name: '来源单位' })).toBeInTheDocument();
      expect(updatedTable.getByRole('cell', { name: '万元' })).toBeInTheDocument();
    } else {
      const chart = screen.getByRole('img', {
        name: '毛利率 · CNY · % · 来源万元，精确数值和键盘下钻请使用等价表格',
      });
      act(() => chartClicks.get(chart)!({ dataIndex: 0 }));
    }
    const query = JSON.parse(screen.getByLabelText('下钻范围').textContent!);
    expect(query.currency).toBe('CNY');
    expect(query.filters).toContainEqual({ field: 'unit', operator: 'eq', value: '万元' });
  },
);
