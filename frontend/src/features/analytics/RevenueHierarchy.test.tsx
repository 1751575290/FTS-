import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { renderApp, waitForAnalysisReady } from '../../test/render';
import { AnalyticsWorkspace } from './AnalyticsWorkspace';
import type { AnalyticsQuery } from './analyticsTypes';
import { clickPlot, plots } from '../../test/plotHarness';
import { act } from '@testing-library/react';

vi.mock('@ant-design/plots', async () => {
  const { PlotHarness } = await import('../../test/plotHarness');
  return {
    Bar: PlotHarness,
    Column: PlotHarness,
    Line: PlotHarness,
    DualAxes: PlotHarness,
    Pie: PlotHarness,
  };
});

const queries: AnalyticsQuery[] = [];
const keys = ['revenue', 'cost', 'grossProfit', 'grossMargin'];
const server = setupServer(
  http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 't', headerName: 'X-CSRF-TOKEN' })),
  http.post('*/api/analytics/revenue/query', async ({ request }) => {
    const q = (await request.json()) as AnalyticsQuery;
    queries.push(q);
    const rows = keys.map((metric) => ({
      metric,
      dimension: '合成游戏',
      dimensionKey: '["20018"]',
      projectGroup: '20018',
      projectChildCount: 2,
      dimensionFilters: [{ field: 'projectGroup', operator: 'eq', value: '20018' }],
      value: '100.00',
      currency: 'CNY',
      unit: metric === 'grossMargin' ? '%' : '元',
      sourceUnit: '元',
      status: 'READY',
      comparison: { status: 'READY', value: '80.00', change: '20.00', changeRate: '25.00' },
    }));
    const parents = [
      ...rows,
      ...rows.map((row) => ({
        ...row,
        dimension: '单地区游戏',
        dimensionKey: '["30018"]',
        projectGroup: '30018',
        projectChildCount: 1,
      })),
    ];
    return HttpResponse.json({
      version: JSON.stringify(q),
      scope: { companyIds: ['C001'], periodFrom: '2025-12', periodTo: '2025-12' },
      readiness: { status: 'READY', reasons: [], groupsTruncated: false },
      metrics: keys.map((key) => ({
        key,
        value: '100.00',
        currency: 'CNY',
        unit: '元',
        status: 'READY',
        groups: [],
        reasons: [],
        sourceDatasets: ['revenue_cost'],
        definition: '合成测试',
      })),
      series: rows,
      table: parents,
      breakdowns: parents,
      sourceVersions: [{ dataset: 'revenue_cost', companyId: 'C001', partitionId: 'p', versionId: 'fixed' }],
      ruleVersions: [],
      comparisonSourceVersions: [
        { dataset: 'revenue_cost', companyId: 'C001', partitionId: 'p2', versionId: 'prior' },
      ],
      comparisonScope: {
        periodFrom: q.comparison === 'previous-period' ? '2025-11' : '2024-12',
        periodTo: q.comparison === 'previous-period' ? '2025-11' : '2024-12',
      },
      projectChildren: q.expandedProjects?.length
        ? rows.map((row) => ({
            ...row,
            dimension: '合成游戏韩国 / 韩国',
            projectId: '2001804',
            dimensionKey: '["2001804","韩国"]',
            dimensionFilters: [
              { field: 'projectCode', operator: 'eq', value: '2001804' },
              { field: 'mappedRegion', operator: 'eq', value: '韩国' },
            ],
          }))
        : [],
      projectChildrenTruncated: false,
    });
  }),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  server.resetHandlers();
  queries.length = 0;
  plots.clear();
  vi.restoreAllMocks();
});
afterAll(() => server.close());
const datasets = [
  {
    id: 'revenue_cost',
    name: '收入成本',
    module: 'revenue',
    fields: [
      { key: 'projectName', label: '项目', type: 'string' },
      { key: 'projectId', label: '编码', type: 'string' },
      { key: 'mappedRegion', label: '地区', type: 'string' },
    ],
  },
];
it.each(['营业收入', '营业成本', '毛利', '毛利率'])(
  'expands %s regions directly from the chart project button and collapses without changing scope',
  async (name) => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
    const drill = vi.fn();
    const remember = vi.fn();
    renderApp(
      <AnalyticsWorkspace
        module="revenue"
        datasets={datasets}
        onDrilldown={drill}
        onStateChange={remember}
        initialQuery={{ companyIds: ['C001'], periodFrom: '2025-12', periodTo: '2025-12' }}
      />,
    );
    await waitForAnalysisReady();
    await userEvent.click(screen.getByRole('button', { name: `按${name}查看图表` }));
    await waitForAnalysisReady();
    const expand = screen.getByRole('button', { name: '展开合成游戏' });
    expect(screen.queryByRole('button', { name: '展开单地区游戏' })).toBeNull();
    expect(expand).toHaveTextContent('2');
    const scroller = expand.closest('.analysis-chart-group')!;
    scroller.scrollTop = 720;
    expect(expand).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('combobox', { name: '展开项目地区' })).not.toBeInTheDocument();
    await userEvent.click(expand);
    await waitFor(() => expect(queries.at(-1)?.expandedProjects).toEqual(['20018']));
    expect(drill).not.toHaveBeenCalled();
    const chart = within(screen.getByRole('region', { name: '分析结果' })).getByRole('img', {
      name: new RegExp(`^${name} ·`),
    });
    await waitFor(() =>
      expect(plots.get(chart)?.config.data.some((point: any) => point.row.projectId === '2001804')).toBe(
        true,
      ),
    );
    const childIndex = plots
      .get(chart)!
      .config.data.findIndex((point: any) => point.row.projectId === '2001804' && !point.previous);
    act(() => clickPlot(chart, childIndex));
    expect(drill.mock.calls.at(-1)?.[1]).toMatchObject({
      versionIds: ['fixed'],
      filters: expect.arrayContaining([{ field: 'projectCode', operator: 'eq', value: '2001804' }]),
    });
    const collapse = screen.getByRole('button', { name: '收起合成游戏' });
    expect(collapse).toHaveTextContent('2');
    expect(collapse.closest('.analysis-chart-group')).toBe(scroller);
    expect(scroller.scrollTop).toBe(720);
    expect(collapse).toHaveAttribute('aria-expanded', 'true');
    collapse.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() =>
      expect(remember.mock.calls.at(-1)?.[0].applied).toMatchObject({
        expandedProjects: [],
        companyIds: ['C001'],
        periodFrom: '2025-12',
        periodTo: '2025-12',
        comparison: 'previous-year',
      }),
    );
    const collapsed = await screen.findByRole('button', { name: '展开合成游戏' });
    expect(collapsed).toHaveAttribute('aria-expanded', 'false');
    expect(collapsed.closest('.analysis-chart-group')).toBe(scroller);
    expect(scroller.scrollTop).toBe(720);
    vi.restoreAllMocks();
  },
);
it.each(['营业收入', '营业成本', '毛利', '毛利率'])(
  'switches %s to previous month while preserving scope and expands/collapses coded projects',
  async (name) => {
    const drill = vi.fn();
    renderApp(
      <AnalyticsWorkspace
        module="revenue"
        datasets={datasets}
        initialQuery={{ companyIds: ['C001'], periodFrom: '2025-12', periodTo: '2025-12' }}
        onDrilldown={drill}
      />,
    );
    await waitForAnalysisReady();
    await userEvent.click(screen.getByRole('button', { name: `按${name}查看图表` }));
    await waitForAnalysisReady();
    await userEvent.click(screen.getByRole('button', { name: '上月同期' }));
    await waitFor(() =>
      expect(queries.at(-1)).toMatchObject({
        comparison: 'previous-period',
        companyIds: ['C001'],
        periodFrom: '2025-12',
        periodTo: '2025-12',
      }),
    );
    if (name === '毛利' || name === '毛利率')
      expect(await screen.findByRole('heading', { name: '项目毛利率环比变动' })).toBeInTheDocument();
    await userEvent.click(screen.getByText('等价表格'));
    expect(within(screen.getByRole('table', { name: '分析等价表格' })).getByText('单地区游戏')).toBeVisible();
    expect(screen.queryByRole('button', { name: '展开单地区游戏' })).toBeNull();
    expect(screen.getByRole('button', { name: '展开合成游戏' })).toHaveTextContent('2');
    await userEvent.click(screen.getByRole('button', { name: '展开合成游戏' }));
    await waitFor(() => expect(queries.at(-1)?.expandedProjects).toEqual(['20018']));
    const child = await screen.findByText('合成游戏韩国 / 韩国');
    await userEvent.click(within(child.closest('tr')!).getByRole('button', { name: '查看来源明细' }));
    expect(drill.mock.calls.at(-1)?.[1]).toMatchObject({
      versionIds: ['fixed'],
      filters: expect.arrayContaining([{ field: 'projectCode', operator: 'eq', value: '2001804' }]),
    });
    await userEvent.click(screen.getByRole('button', { name: '收起合成游戏' }));
    await waitFor(() => expect(queries.at(-1)?.expandedProjects).toEqual([]));
    expect(queries.at(-1)?.comparison).toBe('previous-period');
  },
);
it('clears either comparison and keeps it cleared through metric changes, applying filters and restoration', async () => {
  const remember = vi.fn();
  const first = renderApp(
    <AnalyticsWorkspace
      module="revenue"
      datasets={datasets}
      onDrilldown={vi.fn()}
      onStateChange={remember}
      initialQuery={{ companyIds: ['C001'], periodFrom: '2025-12', periodTo: '2025-12' }}
    />,
  );
  await waitForAnalysisReady();
  await userEvent.click(screen.getByRole('button', { name: '按营业收入查看图表' }));
  await waitForAnalysisReady();
  const year = screen.getByRole('button', { name: '上年同期' });
  expect(year).toHaveAttribute('aria-pressed', 'true');
  await userEvent.click(screen.getByRole('combobox', { name: '排序依据' }));
  await userEvent.click(screen.getByText('同比变动率', { selector: '.ant-select-item-option-content' }));
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  await waitFor(() => expect(queries.at(-1)?.dimensionSort).toBe('changeRate'));
  await userEvent.click(screen.getByRole('button', { name: '上年同期' }));
  await waitFor(() => expect(queries.at(-1)).toMatchObject({ comparison: 'none', dimensionSort: 'value' }));
  expect(year).toHaveAttribute('aria-pressed', 'false');
  const month = screen.getByRole('button', { name: '上月同期' });
  expect(month).toHaveAttribute('aria-pressed', 'false');
  await userEvent.click(screen.getByRole('button', { name: '上月同期' }));
  await waitFor(() => expect(queries.at(-1)?.comparison).toBe('previous-period'));
  await userEvent.click(screen.getByRole('button', { name: '上月同期' }));
  // Reusing a cached current-only query need not trigger another HTTP request.
  await waitFor(() => expect(remember.mock.calls.at(-1)?.[0].applied.comparison).toBe('none'));
  expect(screen.getByRole('button', { name: '上月同期' })).toHaveAttribute('aria-pressed', 'false');
  await userEvent.click(screen.getByRole('button', { name: '按营业成本查看图表' }));
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  await waitForAnalysisReady();
  expect(queries.at(-1)).toMatchObject({
    comparison: 'none',
    companyIds: ['C001'],
    periodFrom: '2025-12',
    periodTo: '2025-12',
  });
  const saved = remember.mock.calls.at(-1)?.[0];
  first.unmount();
  const restored = renderApp(
    <AnalyticsWorkspace module="revenue" datasets={datasets} onDrilldown={vi.fn()} initialState={saved} />,
  );
  await waitForAnalysisReady();
  expect(queries.at(-1)?.comparison).toBe('none');
  expect(screen.getByRole('button', { name: '上年同期' })).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByRole('button', { name: '上月同期' })).toHaveAttribute('aria-pressed', 'false');
  restored.unmount();
  renderApp(<AnalyticsWorkspace module="revenue" datasets={datasets} onDrilldown={vi.fn()} />);
  await waitForAnalysisReady();
  expect(queries.at(-1)?.comparison).toBe('none');
  await userEvent.click(screen.getByRole('button', { name: '按毛利查看图表' }));
  await waitForAnalysisReady();
  expect(screen.queryByRole('region', { name: '项目毛利变动分析' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByText('等价表格'));
  expect(screen.queryByRole('button', { name: '查看基期明细' })).not.toBeInTheDocument();
  expect(
    within(screen.getByRole('table', { name: '分析等价表格' })).queryByRole('columnheader', {
      name: '上年同期',
    }),
  ).not.toBeInTheDocument();
});
it('drops stale single-child and absent projects from the expansion limit and next request', async () => {
  renderApp(
    <AnalyticsWorkspace
      module="revenue"
      datasets={datasets}
      onDrilldown={vi.fn()}
      initialState={{
        applied: {
          companyIds: ['C001'],
          filters: [],
          sort: [],
          page: 1,
          pageSize: 50,
          metricIds: keys,
          dimension: 'projectName',
          comparison: 'previous-year',
          expandedProjects: Array.from({ length: 20 }, (_, i) => String(30018 + i)),
        },
        activeMetric: 'revenue',
        mode: 'table',
        chartMode: 'breakdown',
      }}
    />,
  );
  await waitForAnalysisReady();
  const expand = screen.getByRole('button', { name: '展开合成游戏' });
  expect(expand).toBeEnabled();
  await userEvent.click(expand);
  await waitFor(() => expect(queries.at(-1)?.expandedProjects).toEqual(['20018']));
});
it('does not leak expansion into a pending non-project dimension', async () => {
  renderApp(<AnalyticsWorkspace module="revenue" datasets={datasets} onDrilldown={vi.fn()} />);
  await waitForAnalysisReady();
  await userEvent.click(screen.getByRole('button', { name: '按营业收入查看图表' }));
  await waitForAnalysisReady();
  await userEvent.click(screen.getByRole('combobox', { name: '聚合维度' }));
  await userEvent.click(screen.getByText('区域', { selector: '.ant-select-item-option-content' }));
  await userEvent.click(screen.getByText('等价表格'));
  await userEvent.click(screen.getByRole('button', { name: '展开合成游戏' }));
  await waitForAnalysisReady();
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  await waitFor(() => expect(queries.at(-1)?.dimension).toBe('mappedRegion'));
  expect(queries.at(-1)?.expandedProjects).toBeUndefined();
});
