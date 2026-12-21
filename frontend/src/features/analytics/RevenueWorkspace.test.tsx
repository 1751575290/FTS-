import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { renderApp } from '../../test/render';
import { AnalyticsWorkspace } from './AnalyticsWorkspace';
import type { AnalyticsQuery, AnalyticsResult } from './analyticsTypes';
import { CostStructureTrend } from './CostStructureTrend';
const fields = ['period', 'projectName', 'mappedRegion', 'accountName', 'unit', 'amountCurrency'].map(
  (key) => ({ key, label: key, type: 'string' }),
);
const applied: AnalyticsQuery = {
  companyIds: ['C001'],
  periodFrom: '2025-12',
  periodTo: '2025-12',
  currency: 'CNY',
  metricIds: ['revenue'],
  dimension: 'projectRegion',
  comparison: 'previous-year',
  filters: [],
  sort: [],
  page: 1,
  pageSize: 100,
};
const row = {
  metric: 'revenue',
  dimension: '同名 / 项目 / 区域缺失',
  dimensionKey: '["同名 / 项目",null]',
  dimensionFilters: [
    { field: 'projectName', operator: 'eq' as const, value: '同名 / 项目' },
    { field: 'mappedRegion', operator: 'eq' as const, value: null },
  ],
  currency: 'CNY',
  unit: '元',
  sourceUnit: '元',
  value: '100.00',
  status: 'READY',
  share: '25.00',
  shareStatus: 'READY',
  comparison: { status: 'READY', value: '50.00', change: '50.00', changeRate: '100.00' },
};
const data: AnalyticsResult = {
  version: '当前分析版本',
  scope: { companyIds: ['C001'], periodFrom: '2025-12', periodTo: '2025-12' },
  readiness: { status: 'READY', reasons: [], groupsTruncated: false },
  metrics: [],
  series: [],
  table: [row],
  breakdowns: [row],
  sourceVersions: [
    { dataset: 'revenue_cost', companyId: 'C001', partitionId: 'p', versionId: 'current-source' },
  ],
  comparisonSourceVersions: [
    { dataset: 'revenue_cost', companyId: 'C001', partitionId: 'prior-p', versionId: 'prior-source' },
  ],
  comparisonScope: { periodFrom: '2024-12', periodTo: '2024-12' },
  ruleVersions: [],
};
const server = setupServer(
  http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' })),
  http.post('*/api/analytics/revenue/query', () => HttpResponse.json(data)),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
it('exports a selected loss project with the same compound dimension and source version', async () => {
  let exported: unknown;
  server.use(
    http.post('*/api/analytics/revenue/query', () =>
      HttpResponse.json({
        ...data,
        lossProjectsStatus: 'READY',
        lossProjects: [{ ...row, metric: 'grossProfit', value: '-10.00' }],
      }),
    ),
    http.post('*/api/exports', async ({ request }) => {
      exported = await request.json();
      return HttpResponse.json({ id: 'loss-export', status: 'FAILED' });
    }),
    http.get('*/api/exports/loss-export', () => HttpResponse.json({ id: 'loss-export', status: 'FAILED' })),
  );
  renderApp(
    <AnalyticsWorkspace
      module="revenue"
      datasets={[{ id: 'revenue_cost', name: '收入成本主表', module: 'revenue', fields }]}
      initialState={{
        applied: { ...applied, metricIds: ['grossProfit', 'grossMargin'] },
        activeMetric: 'grossProfit',
        mode: 'chart',
        chartMode: 'breakdown',
      }}
      onDrilldown={() => {}}
    />,
  );
  const panel = await screen.findByRole('region', { name: '亏损项目分析' });
  expect(within(panel).getByRole('button', { name: '导出所选项目来源' })).toBeDisabled();
  await userEvent.click(within(panel).getByRole('combobox', { name: '筛选亏损项目' }));
  await userEvent.click(
    await screen.findByText('同名 / 项目 / 区域缺失 · CNY · 元', {
      selector: '.ant-select-item-option-content',
    }),
  );
  await userEvent.click(within(panel).getByRole('button', { name: '导出所选项目来源' }));
  await waitFor(() =>
    expect(exported).toMatchObject({
      dataset: 'revenue_cost',
      query: {
        versionIds: ['current-source'],
        currency: 'CNY',
        filters: expect.arrayContaining(row.dimensionFilters),
      },
    }),
  );
});
it('drills compound dimensions and comparative values with exact fields and the matching source period', async () => {
  const drill = vi.fn();
  renderApp(
    <AnalyticsWorkspace
      module="revenue"
      datasets={[{ id: 'revenue_cost', name: '收入成本主表', module: 'revenue', fields }]}
      initialState={{ applied, mode: 'table', chartMode: 'breakdown' }}
      onDrilldown={drill}
    />,
  );
  const table = await screen.findByRole('table', { name: '分析等价表格' });
  await within(table).findByText('25.00');
  await userEvent.click(within(table).getByRole('button', { name: '查看来源明细' }));
  expect(drill.mock.calls[0][1]).toMatchObject({
    periodFrom: '2025-12',
    versionIds: ['current-source'],
    filters: expect.arrayContaining(row.dimensionFilters),
  });
  await userEvent.click(within(table).getByRole('button', { name: '查看基期明细' }));
  expect(drill.mock.calls[1][1]).toMatchObject({
    companyIds: ['C001'],
    periodFrom: '2024-12',
    periodTo: '2024-12',
    currency: 'CNY',
    versionIds: ['prior-source'],
    filters: expect.arrayContaining(row.dimensionFilters),
  });
  expect(
    drill.mock.calls[1][1].filters.some((filter: { field: string }) => filter.field === 'projectRegion'),
  ).toBe(false);
});
it.each([false, true])(
  'fetches linked cost trends with resolved periods (default=%s), pins versions, and blocks changed rules',
  async (defaults) => {
    const queries: AnalyticsQuery[] = [];
    server.use(
      http.post('*/api/analytics/revenue/query', async ({ request }) => {
        queries.push((await request.json()) as AnalyticsQuery);
        return HttpResponse.json({
          ...data,
          ruleVersions: [{ companyId: 'C001', ruleKey: 'cost-source', versionId: 'changed', version: 2 }],
        });
      }),
    );
    renderApp(
      <CostStructureTrend
        applied={{
          ...applied,
          metricIds: ['cost'],
          dimension: 'accountName',
          ...(defaults && { periodMode: 'latest-year', periodFrom: undefined, periodTo: undefined }),
        }}
        data={{ ...data, breakdowns: [{ ...row, metric: 'cost', dimension: '合成渠道成本' }] }}
        onDrill={() => {}}
      />,
    );
    expect(queries).toHaveLength(0);
    await userEvent.click(screen.getByRole('combobox', { name: '选择成本构成' }));
    await userEvent.click(screen.getByText('合成渠道成本', { selector: '.ant-select-item-option-content' }));
    await waitFor(() => expect(queries).toHaveLength(1));
    expect(queries[0]).toMatchObject({
      versionIds: ['current-source'],
      companyIds: ['C001'],
      periodFrom: '2025-12',
      periodTo: '2025-12',
      dimension: 'period',
      comparison: 'none',
      filters: [{ field: 'accountName', operator: 'eq', value: '合成渠道成本' }],
    });
    expect(await screen.findByText('规则版本已变化，请刷新主分析后重新选择构成项')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '导出来源明细' })).toBeDisabled();
  },
);
it('provides exact monthly cost values and keyboard drilldown for a selected composition', async () => {
  const drill = vi.fn();
  server.use(
    http.post('*/api/analytics/revenue/query', () =>
      HttpResponse.json({
        ...data,
        series: [{ ...row, metric: 'cost', dimension: '2025-12', value: '9007199254740993.01' }],
      }),
    ),
  );
  renderApp(
    <CostStructureTrend
      applied={{ ...applied, metricIds: ['cost'], dimension: 'accountName' }}
      data={{ ...data, breakdowns: [{ ...row, metric: 'cost', dimension: '合成分成成本' }] }}
      onDrill={drill}
    />,
  );
  await userEvent.click(screen.getByRole('combobox', { name: '选择成本构成' }));
  await userEvent.click(screen.getByText('合成分成成本', { selector: '.ant-select-item-option-content' }));
  await userEvent.click(screen.getByText('月度明细'));
  expect(await screen.findByText('9,007,199,254,740,993.01')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '查看该月成本明细' }));
  expect(drill).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      dimensionFilters: [
        { field: 'accountName', operator: 'eq', value: '合成分成成本' },
        { field: 'period', operator: 'eq', value: '2025-12' },
      ],
    }),
    'linkedCost',
  );
});
