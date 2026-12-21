import { useState } from 'react';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { renderApp, setDateField, waitForAnalysisReady } from '../../test/render';
import type { DataQuery, Dataset } from '../../api/types';
import { AnalyticsWorkspace } from './AnalyticsWorkspace';
import type { AnalyticsState } from './analyticsTypes';
const datasets: Dataset[] = [
  {
    id: 'revenue_cost',
    name: '收入成本明细',
    module: 'revenue',
    fields: [
      { key: 'period', label: '期间', type: 'period' },
      { key: 'projectName', label: '项目', type: 'string' },
      { key: 'mappedRegion', label: '区域', type: 'string' },
      { key: 'originalGameClassification', label: '游戏分类', type: 'string' },
      { key: 'companyId', label: '公司编码', type: 'string' },
      { key: 'ledger', label: '核算账簿', type: 'string' },
      { key: 'currency', label: '原币币种', type: 'string' },
    ],
  },
];
const server = setupServer(
  http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' })),
  http.post('*/api/analytics/revenue/query', async ({ request }) => {
    const body = (await request.json()) as DataQuery & {
      metricIds: string[];
      dimension: string;
      comparison: string;
    };
    const applied = body.dimension === 'projectName' && body.periodFrom === '2025-12';
    return HttpResponse.json({
      version: applied ? '分析版本二' : '分析版本一',
      scope: { ...body, asOfDate: '2025-12-31' },
      readiness: { status: 'READY', reasons: [], groupsTruncated: false },
      metrics: body.metricIds.map((key) => ({
        key,
        label: key === 'revenue' ? '营业收入' : key,
        value: '9007199254740993.01',
        currency: 'CNY',
        unit: '元',
        status: 'READY',
        definition: '合成精确口径',
        sourceDatasets: ['revenue_cost'],
        groups: [],
        reasons: [],
        comparison: {
          status: applied ? 'READY' : 'NOT_REQUESTED',
          value: '10.01',
          change: '3.00',
          changeRate: '0.2997002997',
        },
      })),
      series: [
        {
          metric: 'revenue',
          dimension: '2025-12',
          currency: 'CNY',
          unit: '元',
          value: '9007199254740993.01',
          status: 'READY',
        },
      ],
      breakdowns: [
        {
          metric: 'revenue',
          dimension:
            body.dimension === 'projectName'
              ? '项目甲'
              : body.dimension === 'mappedRegion'
                ? '区域甲'
                : '2025-12',
          currency: 'CNY',
          unit: '元',
          value: '9007199254740993.01',
          status: 'READY',
        },
      ],
      table: [
        {
          metric: 'revenue',
          dimension:
            body.dimension === 'projectName'
              ? '项目甲'
              : body.dimension === 'mappedRegion'
                ? '区域甲'
                : '2025-12',
          currency: 'CNY',
          unit: '元',
          value: '9007199254740993.01',
          status: 'READY',
        },
      ],
      sourceVersions: [
        {
          dataset: 'revenue_cost',
          partitionId: 'partition-test',
          versionId: 'source-fixed',
          companyId: 'C001',
        },
      ],
      ruleVersions: [],
    });
  }),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
it.each([
  { entry: 'session', metricIds: ['cost'], pin: {} },
  { entry: 'restored', metricIds: ['grossProfit', 'grossMargin'], pin: { releaseId: 'fixed-release' } },
  { entry: 'restored', metricIds: ['revenue'], pin: { versionIds: [] } },
])(
  'restores all four cards from a legacy $entry page without changing its source scope',
  async ({ entry, metricIds, pin }) => {
    const stateChanged = vi.fn();
    const legacy: AnalyticsState = {
      applied: {
        companyIds: ['C001'],
        periodFrom: '2025-11',
        periodTo: '2025-12',
        filters: [{ field: 'projectName', operator: 'eq', value: '合成游戏' }],
        sort: [],
        page: 1,
        pageSize: 100,
        metricIds,
        dimension: 'mappedRegion',
        comparison: 'none',
        ...pin,
      },
      mode: 'table',
      chartMode: 'breakdown',
      activeMetric: metricIds[0],
    };
    if (entry === 'session')
      sessionStorage.setItem('fts:analysis:user-test:revenue:draft', JSON.stringify(legacy));
    renderApp(
      <AnalyticsWorkspace
        module="revenue"
        datasets={datasets}
        initialState={entry === 'restored' ? legacy : undefined}
        onStateChange={stateChanged}
        onDrilldown={() => {}}
      />,
    );
    await waitForAnalysisReady();
    for (const name of ['营业收入', '营业成本', '毛利', '毛利率'])
      expect(screen.getByRole('button', { name: `按${name}查看图表` })).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(stateChanged).toHaveBeenLastCalledWith(
      expect.objectContaining({
        applied: {
          ...legacy.applied,
          metricIds: ['revenue', 'cost', 'grossProfit', 'grossMargin'],
          comparison: 'previous-year',
          dimensionSort: 'value',
          dimensionSortMetric: metricIds[0],
        },
        activeMetric: metricIds[0],
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: '按营业收入查看图表' }));
    expect(screen.getByRole('button', { name: '按营业成本查看图表' })).toBeInTheDocument();
  },
);
it('resets applied and pending filters immediately to the unified overview', async () => {
  const stateChanged = vi.fn();
  const starting: AnalyticsState = {
    applied: {
      companyIds: ['C001'],
      periodFrom: '2025-11',
      periodTo: '2025-12',
      currency: 'USD',
      filters: [{ field: 'projectName', operator: 'eq', value: '合成游戏' }],
      sort: [],
      page: 1,
      pageSize: 100,
      metricIds: ['revenue'],
      dimension: 'mappedRegion',
      comparison: 'previous-year',
    },
    mode: 'table',
    chartMode: 'breakdown',
    activeMetric: 'revenue',
  };
  renderApp(
    <AnalyticsWorkspace
      module="revenue"
      datasets={datasets}
      initialState={starting}
      onStateChange={stateChanged}
      onDrilldown={() => {}}
    />,
  );
  await waitForAnalysisReady();
  await setDateField('分析开始期间', '2025-10');
  await userEvent.click(screen.getByRole('button', { name: /重\s*置/ }));
  expect(screen.getByLabelText('分析开始期间')).toHaveValue('');
  expect(screen.getByLabelText('分析结束期间')).toHaveValue('');
  expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  expect(screen.queryByText('条件已修改，请应用')).not.toBeInTheDocument();
  expect(stateChanged).toHaveBeenLastCalledWith(
    expect.objectContaining({
      applied: {
        companyIds: [],
        filters: [],
        sort: [],
        page: 1,
        pageSize: 100,
        metricIds: ['revenue', 'cost', 'grossProfit', 'grossMargin'],
        dimension: 'period',
        comparison: 'none',
        periodMode: 'latest-year',
        dimensionSort: 'value',
        dimensionSortMetric: 'revenue',
      },
    }),
  );
  expect(
    await within(screen.getByRole('table', { name: '分析等价表格' })).findByText('2025-12'),
  ).toBeInTheDocument();
});

it.each([{ releaseId: 'release-fixed' }, { versionIds: ['fixed'] }, { versionIds: [] }])(
  'resets presentation filters without dropping a fixed source scope: %j',
  async (pin) => {
    const stateChanged = vi.fn();
    const applied: AnalyticsState['applied'] = {
      companyIds: ['C001'],
      periodFrom: '2025-12',
      periodTo: '2025-12',
      currency: 'USD',
      filters: [{ field: 'projectName', operator: 'eq', value: '合成游戏' }],
      sort: [],
      page: 1,
      pageSize: 100,
      metricIds: ['revenue', 'cost', 'grossProfit', 'grossMargin'],
      dimension: 'mappedRegion',
      comparison: 'none',
      ...pin,
    };
    renderApp(
      <AnalyticsWorkspace
        module="revenue"
        datasets={datasets}
        initialState={{ applied, mode: 'chart', chartMode: 'breakdown', activeMetric: 'cost' }}
        onStateChange={stateChanged}
        onDrilldown={() => {}}
      />,
    );
    await waitForAnalysisReady();
    await userEvent.click(screen.getByRole('button', { name: /重\s*置/ }));
    expect(stateChanged).toHaveBeenLastCalledWith(
      expect.objectContaining({
        applied: expect.objectContaining({ ...applied, dimension: 'period' }),
        activeMetric: 'all',
      }),
    );
    expect(screen.getByLabelText('分析开始期间')).toHaveValue('2025-12');
  },
);
it.each([
  ['expense', 'expense', 'expense'],
  ['investment', 'fund_position', 'fundCarryingValue'],
])(
  'resets %s within the pinned dataset instead of adding metrics from other sources',
  async (module, dataset, metric) => {
    const queries: AnalyticsState['applied'][] = [];
    server.use(
      http.get('*/api/views', () => HttpResponse.json([])),
      http.post(`*/api/analytics/${module}/query`, async ({ request }) => {
        const query = (await request.json()) as AnalyticsState['applied'];
        queries.push(query);
        return HttpResponse.json({
          version: `fixed-${queries.length}`,
          scope: query,
          readiness: { status: 'READY', reasons: [], groupsTruncated: false },
          metrics: [],
          series: [],
          table: [],
          breakdowns: [],
          sourceVersions: [],
          ruleVersions: [],
        });
      }),
    );
    const scope = {
      companyIds: ['C001'],
      periodFrom: '2025-12',
      periodTo: '2025-12',
      asOfDate: '2025-12-31',
      currency: 'CNY',
      versionIds: [],
      filters: [],
    };
    renderApp(
      <AnalyticsWorkspace
        module={module}
        datasets={[
          {
            id: dataset,
            name: '合成明细',
            module,
            fields: [
              { key: 'period', label: '期间', type: 'period' },
              { key: 'companyName', label: '公司', type: 'string' },
            ],
          },
        ]}
        initialState={{
          applied: {
            ...scope,
            metricIds: [metric],
            dimension: 'companyName',
            comparison: 'previous-year',
            sort: [],
            page: 3,
            pageSize: 50,
          },
          mode: 'table',
          chartMode: 'breakdown',
        }}
        onDrilldown={() => {}}
      />,
    );
    await screen.findByText('fixed-1');
    await userEvent.click(screen.getByRole('button', { name: /重\s*置/ }));
    await screen.findByText('fixed-2');
    expect(queries.at(-1)).toEqual({
      ...scope,
      metricIds: [metric],
      dimension: 'period',
      comparison: 'none',
      sort: [],
      page: 1,
      pageSize: 100,
    });
  },
);
it('keeps only business aggregation controls with game, region and classification first', async () => {
  renderApp(<Harness />);
  await waitForAnalysisReady();
  expect(screen.queryByRole('combobox', { name: '分析报表币种' })).not.toBeInTheDocument();
  expect(screen.queryByRole('combobox', { name: '比较基准' })).not.toBeInTheDocument();
  expect(screen.queryByRole('radio', { name: '维度构成' })).not.toBeInTheDocument();
  expect(screen.queryByRole('radio', { name: '期间趋势' })).not.toBeInTheDocument();
  for (const name of ['分产品', '分区域', '成本结构年度同比'])
    expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('combobox', { name: '聚合维度' }));
  const labels = [...document.querySelectorAll('.ant-select-item-option-content')].map(
    (node) => node.textContent,
  );
  expect(labels.slice(0, 3)).toEqual(['游戏项目（合并地区）', '游戏项目（分地区）', '区域']);
  expect(labels).not.toEqual(expect.arrayContaining(['公司编码', '核算账簿', '原币币种']));
});
it('opens on the monthly trend, switches dimensions and resets to the overview trend', async () => {
  renderApp(<Harness />);
  await waitForAnalysisReady();
  await userEvent.click(screen.getByText('等价表格'));
  const table = () => within(screen.getByRole('table', { name: '分析等价表格' }));
  expect(table().getByRole('columnheader', { name: '期间' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('combobox', { name: '聚合维度' }));
  await userEvent.click(
    screen.getByText('游戏项目（合并地区）', { selector: '.ant-select-item-option-content' }),
  );
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  expect(await table().findByText('项目甲')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('combobox', { name: '聚合维度' }));
  await userEvent.click(screen.getByText('区域', { selector: '.ant-select-item-option-content' }));
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  expect(await table().findByText('区域甲')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /重\s*置/ }));
  expect(table().getByRole('columnheader', { name: '期间' })).toBeInTheDocument();
});
const oldOverviewState: AnalyticsState = {
  applied: {
    companyIds: ['C001'],
    periodFrom: '2025-01',
    periodTo: '2025-12',
    filters: [],
    sort: [],
    page: 1,
    pageSize: 100,
    metricIds: ['revenue', 'cost', 'grossProfit', 'grossMargin'],
    dimension: 'period',
    comparison: 'previous-year',
  },
  mode: 'chart',
  chartMode: 'breakdown',
  activeMetric: 'all',
};
it('retires hidden currency/comparison preferences and removed dimensions while retaining the selected range', async () => {
  const key = 'fts:analysis:user-test:revenue:draft';
  sessionStorage.setItem(
    key,
    JSON.stringify({
      ...oldOverviewState,
      applied: { ...oldOverviewState.applied, dimension: 'ledger', currency: 'USD' },
    }),
  );
  const first = renderApp(<Harness />);
  await waitForAnalysisReady();
  expect(JSON.parse(sessionStorage.getItem(key)!).applied).toEqual({
    ...oldOverviewState.applied,
    comparison: 'none',
    dimensionSort: 'value',
    dimensionSortMetric: 'revenue',
    dimensionOrder: 'desc',
  });
  await userEvent.click(screen.getByRole('combobox', { name: '聚合维度' }));
  await userEvent.click(
    screen.getByText('游戏项目（合并地区）', { selector: '.ant-select-item-option-content' }),
  );
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  first.unmount();
  renderApp(<Harness />);
  await waitForAnalysisReady();
  await userEvent.click(screen.getByText('等价表格'));
  expect(
    await within(screen.getByRole('table', { name: '分析等价表格' })).findByText('项目甲'),
  ).toBeInTheDocument();
});
it('preserves an explicitly restored drilldown state instead of applying the new default', async () => {
  const stateChanged = vi.fn();
  renderApp(
    <AnalyticsWorkspace
      module="revenue"
      datasets={datasets}
      initialState={oldOverviewState}
      onStateChange={stateChanged}
      onDrilldown={() => {}}
    />,
  );
  await waitForAnalysisReady();
  expect(stateChanged).toHaveBeenLastCalledWith(
    expect.objectContaining({
      applied: {
        ...oldOverviewState.applied,
        dimensionSort: 'value',
        dimensionSortMetric: 'revenue',
        dimensionOrder: 'desc',
      },
      chartMode: 'trend',
    }),
  );
});
it('preserves an existing product grouping preference', async () => {
  sessionStorage.setItem(
    'fts:analysis:user-test:revenue:draft',
    JSON.stringify({
      ...oldOverviewState,
      applied: { ...oldOverviewState.applied, dimension: 'projectName' },
    }),
  );
  renderApp(<Harness />);
  await waitForAnalysisReady();
  await userEvent.click(screen.getByText('等价表格'));
  expect(
    await within(screen.getByRole('table', { name: '分析等价表格' })).findByText('项目甲'),
  ).toBeInTheDocument();
});
it('opens the margin project analysis without changing the release scope', async () => {
  const queries: unknown[] = [];
  server.use(
    http.post('*/api/analytics/revenue/query', async ({ request }) => {
      queries.push(await request.json());
      return HttpResponse.json({
        version: `topic-${queries.length}`,
        scope: { companyIds: ['C001'] },
        readiness: { status: 'READY', reasons: [], groupsTruncated: false },
        metrics: ['revenue', 'cost', 'grossProfit', 'grossMargin'].map((key) => ({
          key,
          value: '100.00',
          currency: 'CNY',
          unit: key === 'grossMargin' ? '%' : '元',
          status: 'READY',
          groups: [],
          reasons: [],
          sourceDatasets: [],
          definition: '合成口径',
        })),
        series: [],
        breakdowns: [],
        table: [],
        sourceVersions: [],
        ruleVersions: [],
      });
    }),
  );
  renderApp(
    <AnalyticsWorkspace
      module="revenue"
      datasets={datasets}
      initialQuery={{
        companyIds: ['C001'],
        periodFrom: '2025-12',
        periodTo: '2025-12',
        releaseId: 'release-fixed',
      }}
      onDrilldown={() => {}}
    />,
  );
  await waitForAnalysisReady();
  await userEvent.click(screen.getByRole('button', { name: '按毛利查看图表' }));
  await waitFor(() => expect(queries).toHaveLength(2));
  expect(queries[1]).toMatchObject({
    metricIds: ['revenue', 'cost', 'grossProfit', 'grossMargin'],
    dimension: 'projectName',
    comparison: 'previous-year',
    companyIds: ['C001'],
    periodFrom: '2025-12',
    periodTo: '2025-12',
    releaseId: 'release-fixed',
  });
  expect(screen.getByRole('button', { name: '按毛利查看图表' })).toHaveAttribute('aria-pressed', 'true');
  await userEvent.click(screen.getByRole('combobox', { name: '聚合维度' }));
  await userEvent.click(screen.getByText('区域', { selector: '.ant-select-item-option-content' }));
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  await waitFor(() => expect(queries).toHaveLength(3));
  expect(queries[2]).toMatchObject({ dimension: 'mappedRegion', releaseId: 'release-fixed' });
});
function Harness({ releaseId }: { releaseId?: string }) {
  const [drill, setDrill] = useState<unknown>();
  return (
    <>
      <AnalyticsWorkspace
        module="revenue"
        datasets={datasets}
        initialQuery={
          releaseId
            ? { companyIds: ['C001'], periodFrom: '2025-12', periodTo: '2025-12', releaseId }
            : undefined
        }
        onDrilldown={(dataset, query) => setDrill({ dataset, query })}
      />
      <output aria-label="下钻请求">{JSON.stringify(drill)}</output>
    </>
  );
}
it('applies metric, dimension and period together, keeps exact equivalent-table values and pins drilldown versions', async () => {
  renderApp(<Harness />);
  expect(await waitForAnalysisReady()).toBeInTheDocument();
  await setDateField('分析开始期间', '2025-12');
  await userEvent.click(screen.getByRole('combobox', { name: '聚合维度' }));
  await userEvent.click(
    screen.getByText('游戏项目（合并地区）', { selector: '.ant-select-item-option-content' }),
  );
  await userEvent.click(screen.getByRole('button', { name: '按营业收入查看图表' }));
  expect(screen.getByRole('button', { name: '按营业收入查看图表' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  expect(await waitForAnalysisReady()).toBeInTheDocument();
  await userEvent.click(screen.getByText('等价表格'));
  const table = screen.getByRole('table', { name: '分析等价表格' });
  expect(within(table).getByText('9,007,199,254,740,993.01')).toBeInTheDocument();
  await userEvent.click(within(table).getByRole('button', { name: '查看来源明细' }));
  expect(screen.getByLabelText('下钻请求')).toHaveTextContent('source-fixed');
  expect(screen.getByLabelText('下钻请求')).toHaveTextContent(
    '"field":"projectName","operator":"eq","value":"项目甲"',
  );
});
it('keeps released drilldown on the same release instead of active source versions', async () => {
  renderApp(<Harness releaseId="release-fixed" />);
  expect(await waitForAnalysisReady()).toBeInTheDocument();
  await userEvent.click(screen.getByText('等价表格'));
  await userEvent.click(
    within(screen.getByRole('table', { name: '分析等价表格' })).getByRole('button', { name: '查看来源明细' }),
  );
  expect(screen.getByLabelText('下钻请求')).toHaveTextContent('"releaseId":"release-fixed"');
  expect(screen.getByLabelText('下钻请求')).not.toHaveTextContent('versionIds');
});
it('selects a card to change chart/table metric while retaining exact values, both comparisons and drill state', async () => {
  server.use(
    http.post('*/api/analytics/revenue/query', () => {
      const metrics = [
        ['revenue', '150.01'],
        ['cost', '40.01'],
        ['grossProfit', '110.00'],
        ['grossMargin', '73.33'],
      ];
      const rows = metrics.map(([metric, value]) => ({
        metric,
        value,
        dimension: '产品甲',
        currency: 'CNY',
        unit: metric === 'grossMargin' ? '%' : '元',
        status: 'READY',
      }));
      return HttpResponse.json({
        version: 'cards-fixed',
        scope: { companyIds: ['C001'], periodFrom: '2025-12', periodTo: '2025-12' },
        readiness: { status: 'READY', reasons: [], groupsTruncated: false },
        metrics: metrics.map(([key, value]) => ({
          key,
          label: key,
          value,
          currency: 'CNY',
          unit: '元',
          status: 'READY',
          definition: '合成口径',
          sourceDatasets: ['revenue_cost'],
          reasons: [],
          groups: [],
          comparison: { status: 'NOT_REQUESTED' },
          comparisons: {
            'previous-year': { status: 'READY', value: '20.00', change: '20.01', changeRate: '100.05' },
            'previous-period': { status: 'PENDING', reason: '缺少可比基期数据' },
          },
        })),
        series: rows,
        table: rows,
        breakdowns: rows,
        sourceVersions: [
          { dataset: 'revenue_cost', partitionId: 'p', versionId: 'card-version', companyId: 'C001' },
        ],
        ruleVersions: [],
      });
    }),
  );
  function CardsHarness() {
    const [state, setState] = useState<unknown>();
    return (
      <>
        <AnalyticsWorkspace
          module="revenue"
          datasets={datasets}
          onDrilldown={(_dataset, _query, analysis) => setState(analysis)}
        />
        <output aria-label="卡片下钻状态">{JSON.stringify(state)}</output>
      </>
    );
  }
  renderApp(<CardsHarness />);
  await waitForAnalysisReady();
  const card = () => screen.getByRole('button', { name: '按营业成本查看图表' });
  await userEvent.click(card());
  await waitForAnalysisReady();
  expect(card()).toHaveAttribute('aria-pressed', 'true');
  expect(card()).toHaveAccessibleDescription(/月环比：截止月对上月/);
  expect(within(card()).getByText(/同比/)).toBeInTheDocument();
  expect(within(card()).getByText(/环比/)).toBeInTheDocument();
  await userEvent.click(screen.getByText('等价表格'));
  const table = screen.getByRole('table', { name: '分析等价表格' });
  expect(within(table).getByText('40.01')).toBeInTheDocument();
  expect(within(table).queryByText('150.01')).not.toBeInTheDocument();
  await userEvent.click(within(table).getByRole('button', { name: '查看来源明细' }));
  expect(screen.getByLabelText('卡片下钻状态')).toHaveTextContent('"activeMetric":"cost"');
  await userEvent.click(card());
  await waitForAnalysisReady();
  expect(card()).toHaveAttribute('aria-pressed', 'false');
  expect(within(screen.getByRole('table', { name: '分析等价表格' })).getByText('150.01')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: '期间趋势分析' })).not.toBeInTheDocument();
  expect(screen.queryByRole('combobox', { name: '个人视图' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '综合对比' })).not.toBeInTheDocument();
  const main = screen.getByRole('region', { name: '分析结果' });
  await userEvent.click(within(main).getByRole('combobox', { name: '分析结果指标' }));
  await userEvent.click(screen.getByText('毛利', { selector: '.ant-select-item-option-content' }));
  expect(
    await within(screen.getByRole('table', { name: '分析等价表格' })).findByText('110.00'),
  ).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '按营业成本查看图表' }));
  expect(
    await within(screen.getByRole('table', { name: '分析等价表格' })).findByText('40.01'),
  ).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '按营业成本查看图表' }));
  expect(
    await within(screen.getByRole('table', { name: '分析等价表格' })).findByText('150.01'),
  ).toBeInTheDocument();
  expect(within(main).getByRole('button', { name: '导出来源明细' })).toBeEnabled();
});
it('clears a local cost metric when deselecting the active revenue card', async () => {
  renderApp(<Harness />);
  await userEvent.click(await screen.findByRole('button', { name: '按营业收入查看图表' }));
  await userEvent.click(screen.getByRole('combobox', { name: '分析结果指标' }));
  await userEvent.click(screen.getByText('营业成本', { selector: '.ant-select-item-option-content' }));
  await userEvent.click(screen.getByText('等价表格'));
  expect(
    within(screen.getByRole('table', { name: '分析等价表格' })).queryByText('9,007,199,254,740,993.01'),
  ).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '按营业收入查看图表' }));
  await waitFor(() =>
    expect(
      within(screen.getByRole('table', { name: '分析等价表格' })).getByText('9,007,199,254,740,993.01'),
    ).toBeInTheDocument(),
  );
});
it('drills a prior-month investment snapshot by pinned versions without excluding it with the analysis month', async () => {
  const snapshotDatasets: Dataset[] = [
    {
      id: 'investment_position',
      name: '投资持仓',
      module: 'investment',
      partitionFields: ['companyId', 'asOfDate'],
      fields: [{ key: 'investeeName', label: '被投企业', type: 'string' }],
    },
  ];
  server.use(
    http.post('*/api/analytics/investment/query', () =>
      HttpResponse.json({
        version: '持仓截止日版本',
        scope: { companyIds: ['C001'], periodFrom: '2025-12', periodTo: '2025-12', asOfDate: '2025-12-31' },
        readiness: { status: 'READY', reasons: [], groupsTruncated: false },
        metrics: [],
        series: [],
        breakdowns: [],
        table: [
          {
            metric: 'carryingValue',
            dimension: '合成企业',
            currency: 'CNY',
            unit: '元',
            value: '100.00',
            status: 'READY',
          },
        ],
        sourceVersions: [
          {
            dataset: 'investment_position',
            companyId: 'C001',
            partitionId: 'snapshot-p',
            versionId: 'november-snapshot',
            asOfDate: '2025-11-30',
          },
        ],
        ruleVersions: [],
      }),
    ),
  );
  function Snapshot() {
    const [drill, setDrill] = useState<unknown>();
    return (
      <>
        <AnalyticsWorkspace
          module="investment"
          datasets={snapshotDatasets}
          initialQuery={{ companyIds: ['C001'], periodFrom: '2025-12', periodTo: '2025-12' }}
          onDrilldown={(dataset, query) => setDrill({ dataset, query })}
        />
        <output aria-label="快照下钻范围">{JSON.stringify(drill)}</output>
      </>
    );
  }
  renderApp(<Snapshot />);
  expect(await screen.findByText('持仓截止日版本')).toBeInTheDocument();
  await userEvent.click(screen.getByText('等价表格'));
  await userEvent.click(
    within(screen.getByRole('table', { name: '分析等价表格' })).getByRole('button', { name: '查看来源明细' }),
  );
  expect(screen.getByLabelText('快照下钻范围')).toHaveTextContent('november-snapshot');
  expect(screen.getByLabelText('快照下钻范围')).not.toHaveTextContent('periodFrom');
  expect(screen.getByLabelText('快照下钻范围')).not.toHaveTextContent('periodTo');
});
it('opens a published snapshot without personal views and lets the user return to draft analysis', async () => {
  renderApp(<Harness releaseId="release-fixed" />);
  expect(await waitForAnalysisReady()).toBeInTheDocument();
  expect(screen.queryByRole('combobox', { name: '个人视图' })).not.toBeInTheDocument();
  expect(await screen.findByText('已发布快照 · release-fixed')).toBeInTheDocument();
  expect(screen.getByLabelText('分析开始期间')).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: '退出发布快照' }));
  expect(screen.getByLabelText('分析开始期间')).not.toBeDisabled();
  expect(screen.queryByText('已发布快照 · release-fixed')).not.toBeInTheDocument();
});
