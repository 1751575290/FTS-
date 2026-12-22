import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { renderApp } from '../../test/render';
import { AnalyticsWorkspace } from './AnalyticsWorkspace';
import type { AnalyticsQuery } from './analyticsTypes';
import { plots } from '../../test/plotHarness';

vi.mock('@ant-design/plots', async () => {
  const { PlotHarness } = await import('../../test/plotHarness');
  return {
    Line: PlotHarness,
    Pie: PlotHarness,
    Bar: PlotHarness,
    Column: PlotHarness,
    DualAxes: PlotHarness,
  };
});

const queries: AnalyticsQuery[] = [];
const server = setupServer(
  http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' })),
  http.post('*/api/analytics/revenue/query', async ({ request }) => {
    const query = (await request.json()) as AnalyticsQuery;
    queries.push(query);
    const rows = query.metricIds.map((metric) => ({
      metric,
      dimension: query.dimension === 'none' ? '所选范围' : '合成游戏',
      currency: 'CNY',
      unit: metric === 'grossMargin' ? '%' : '元',
      sourceUnit: '元',
      status: 'READY',
      value: metric === 'grossProfit' ? '-20.00' : metric === 'grossMargin' ? '-20.00' : '100.00',
      share: '100.00',
      shareStatus: 'READY',
      comparison:
        query.comparison === 'none'
          ? { status: 'NOT_REQUESTED' }
          : {
              status: 'READY',
              value: '10.00',
              change: query.comparison === 'previous-year' ? '-30.00' : '-5.00',
              changeRate: '-300.00',
            },
    }));
    return HttpResponse.json({
      version: 'synthetic-card-analysis',
      scope: query,
      readiness: { status: 'READY', reasons: [], groupsTruncated: false },
      metrics: rows.map((row) => ({
        ...row,
        key: row.metric,
        groups: [],
        reasons: [],
        definition: '合成测试口径',
        sourceDatasets: ['revenue_cost'],
      })),
      series: rows,
      table: rows,
      breakdowns: rows,
      lossProjectsStatus: 'READY',
      lossProjects: rows.filter((row) => row.metric === 'grossProfit'),
      sourceVersions: [{ dataset: 'revenue_cost', companyId: 'C001', partitionId: 'p', versionId: 'fixed' }],
      ruleVersions: [],
    });
  }),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  server.resetHandlers();
  queries.length = 0;
  plots.clear();
});
afterAll(() => server.close());
function open(onDrilldown = () => {}) {
  return renderApp(
    <AnalyticsWorkspace
      module="revenue"
      onDrilldown={onDrilldown}
      initialQuery={{ companyIds: ['C001'], periodFrom: '2025-01', periodTo: '2025-12' }}
      datasets={[
        {
          id: 'revenue_cost',
          module: 'revenue',
          name: '收入成本',
          fields: [
            'period',
            'projectName',
            'mappedRegion',
            'counterpartyName',
            'operationMode',
            'channelMode',
            'accountName',
          ].map((key) => ({ key, label: key, type: 'string' })),
        },
      ]}
    />,
  );
}
it('sorts combined groups by each metric without changing the chart selection', async () => {
  open();
  await userEvent.click(await screen.findByRole('button', { name: '按毛利查看图表' }));
  await userEvent.click(screen.getByRole('button', { name: '按毛利查看图表' }));
  for (const [key, label] of [
    ['cost', '营业成本'],
    ['grossProfit', '毛利'],
    ['grossMargin', '毛利率'],
    ['revenue', '营业收入'],
  ]) {
    await userEvent.click(screen.getByRole('combobox', { name: '排序依据' }));
    await userEvent.click(screen.getByText(label, { selector: '.ant-select-item-option-content' }));
    await waitFor(() =>
      expect(
        JSON.parse(sessionStorage.getItem('fts:analysis:user-test:revenue:draft')!).applied,
      ).toMatchObject({
        dimensionSortMetric: key,
        dimensionSort: 'value',
        dimension: 'projectName',
      }),
    );
    expect(queries).toContainEqual(
      expect.objectContaining({ dimensionSortMetric: key, dimension: 'projectName' }),
    );
  }
});
it.each(['basis-clear', 'direction-clear', 'basis-repeat', 'direction-repeat'])(
  'cancels sorting through %s and preserves cancellation through cards, apply and reopening',
  async (entry) => {
    const first = open();
    await userEvent.click(await screen.findByRole('button', { name: '按毛利查看图表' }));
    await waitFor(() => expect(queries.at(-1)?.dimension).toBe('projectName'));
    expect(screen.getByRole('combobox', { name: '金额排序' }).closest('.table-toolbar')).toBeTruthy();
    await userEvent.click(screen.getByRole('combobox', { name: '金额排序' }));
    await userEvent.click(screen.getByText('金额从小到大', { selector: '.ant-select-item-option-content' }));
    await waitFor(() => expect(queries.at(-1)?.dimensionOrder).toBe('asc'));
    if (entry.endsWith('clear')) {
      await userEvent.click(screen.getByLabelText(entry === 'basis-clear' ? '取消排序依据' : '取消排序方向'));
    } else {
      await userEvent.click(
        screen.getByRole('combobox', { name: entry === 'basis-repeat' ? '排序依据' : '金额排序' }),
      );
      await userEvent.click(
        screen.getByText(entry === 'basis-repeat' ? '本期金额' : '金额从小到大', {
          selector: '.ant-select-item-option-content',
        }),
      );
    }
    await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
    await waitFor(() => expect(queries.at(-1)?.dimensionSort).toBe('none'));
    expect(queries.at(-1)?.dimensionOrder).toBeUndefined();
    expect(screen.getByRole('combobox', { name: '金额排序' })).toBeDisabled();
    for (const card of ['毛利率', '营业收入', '营业成本']) {
      await userEvent.click(screen.getByRole('button', { name: `按${card}查看图表` }));
      await waitFor(() => expect(queries.at(-1)?.dimensionSort).toBe('none'));
    }
    // Cancelling the active card goes back to overview and must not reinstall ranking.
    await userEvent.click(screen.getByRole('button', { name: '按营业成本查看图表' }));
    await userEvent.click(screen.getByRole('button', { name: '按毛利查看图表' }));
    await userEvent.click(screen.getByRole('button', { name: '上年同期' }));
    await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
    const stored = () => JSON.parse(sessionStorage.getItem('fts:analysis:user-test:revenue:draft')!).applied;
    await waitFor(() => expect(stored()).toMatchObject({ dimensionSort: 'none', comparison: 'none' }));
    first.unmount();
    const drill = vi.fn();
    open(drill);
    await waitFor(() => expect(queries.at(-1)?.dimensionSort).toBe('none'));
    expect(queries.at(-1)?.dimensionOrder).toBeUndefined();
    expect(screen.getByRole('combobox', { name: '金额排序' })).toBeDisabled();
    await userEvent.click(screen.getByRole('radio', { name: '等价表格' }).closest('label')!);
    const table = await screen.findByRole('table', { name: '分析等价表格' });
    await userEvent.click(within(table).getByRole('button', { name: '查看来源明细' }));
    expect(drill.mock.calls.at(-1)?.[1]).toMatchObject({
      companyIds: ['C001'],
      periodFrom: '2025-01',
      periodTo: '2025-12',
      versionIds: ['fixed'],
    });
    expect(drill.mock.calls.at(-1)?.[2].applied.dimensionSort).toBe('none');
    await userEvent.click(screen.getByRole('combobox', { name: '排序依据' }));
    await userEvent.click(screen.getByText('名称', { selector: '.ant-select-item-option-content' }));
    await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
    await waitFor(() =>
      expect(queries.at(-1)).toMatchObject({ dimensionSort: 'dimension', dimensionOrder: 'desc' }),
    );
  },
);
it.each(['毛利', '毛利率', '营业收入', '营业成本'])(
  'supports %s sorting by prior-year changes and keeps period and dimension',
  async (label) => {
    open();
    await userEvent.click(await screen.findByRole('button', { name: `按${label}查看图表` }));
    await waitFor(() => expect(queries.at(-1)?.comparison).toBe('previous-year'));
    if (queries.at(-1)?.dimension !== 'projectName') {
      await userEvent.click(screen.getByRole('combobox', { name: '聚合维度' }));
      await userEvent.click(
        screen.getByText('游戏项目（合并地区）', { selector: '.ant-select-item-option-content' }),
      );
    }
    await userEvent.click(screen.getByRole('combobox', { name: '排序依据' }));
    await userEvent.click(
      screen.getByText(label === '毛利率' ? '同比变动（百分点）' : '同比变动额', {
        selector: '.ant-select-item-option-content',
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
    await waitFor(() =>
      expect(queries.at(-1)).toMatchObject({
        dimension: 'projectName',
        dimensionSort: 'change',
        comparison: 'previous-year',
        dimensionSortMetric: {
          毛利: 'grossProfit',
          毛利率: 'grossMargin',
          营业收入: 'revenue',
          营业成本: 'cost',
        }[label],
        periodFrom: '2025-01',
        periodTo: '2025-12',
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: `按${label}查看图表` }));
    await waitFor(() =>
      expect(queries.at(-1)).toMatchObject({
        comparison: 'none',
        dimensionSort: 'value',
        dimensionSortMetric: 'revenue',
        dimensionOrder: 'desc',
      }),
    );
  },
);
it('clears the aggregation dimension, retains it across cards and reopening, and permits grouping again', async () => {
  const view = open();
  await waitFor(() => expect(queries.at(-1)?.dimension).toBe('period'));
  await userEvent.click(screen.getByLabelText('取消聚合维度'));
  expect(screen.getByRole('button', { name: '应用分析条件' })).toBeEnabled();
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  await waitFor(() =>
    expect(queries.at(-1)).toMatchObject({
      dimension: 'none',
      companyIds: ['C001'],
      periodFrom: '2025-01',
      periodTo: '2025-12',
    }),
  );
  await userEvent.click(screen.getByRole('button', { name: '按毛利查看图表' }));
  await waitFor(() =>
    expect(queries.at(-1)).toMatchObject({ dimension: 'none', comparison: 'previous-year' }),
  );
  view.unmount();
  const drill = vi.fn();
  open(drill);
  await waitFor(() => expect(queries.at(-1)?.dimension).toBe('none'));
  await userEvent.click(screen.getByRole('combobox', { name: '聚合维度' }));
  await userEvent.click(
    screen.getByText('游戏项目（合并地区）', { selector: '.ant-select-item-option-content' }),
  );
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  await waitFor(() => expect(queries.at(-1)?.dimension).toBe('projectName'));
  await userEvent.click(screen.getByRole('combobox', { name: '聚合维度' }));
  await userEvent.click(
    screen.getByText('游戏项目（合并地区）', { selector: '.ant-select-item-option-content' }),
  );
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  // This query is cached; verify the applied result rather than requiring another HTTP call.
  await userEvent.click(screen.getByRole('radio', { name: '等价表格' }).closest('label')!);
  const table = await screen.findByRole('table', { name: '分析等价表格' });
  expect(await within(table).findByText('所选范围')).toBeInTheDocument();
  await userEvent.click(within(table).getByRole('button', { name: '查看来源明细' }));
  expect(drill.mock.calls.at(-1)?.[1]).toMatchObject({
    companyIds: ['C001'],
    periodFrom: '2025-01',
    periodTo: '2025-12',
    versionIds: ['fixed'],
    filters: [],
  });
  expect(JSON.parse(sessionStorage.getItem('fts:analysis:user-test:revenue:draft')!).applied.dimension).toBe(
    'none',
  );
});
it.each(['营业收入', '营业成本'])(
  'aggregates and sorts the %s card by the requested business dimensions',
  async (metric) => {
    open();
    await userEvent.click(await screen.findByRole('button', { name: `按${metric}查看图表` }));
    await userEvent.click(screen.getByRole('combobox', { name: '聚合维度' }));
    for (const label of ['客户', '游戏项目（合并地区）', '游戏项目（分地区）', '区域'])
      expect(screen.getByText(label, { selector: '.ant-select-item-option-content' })).toBeInTheDocument();
    expect(
      screen.getByText(metric === '营业收入' ? '运营渠道' : '成本结构（会计科目）', {
        selector: '.ant-select-item-option-content',
      }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByText('游戏项目（分地区）', { selector: '.ant-select-item-option-content' }),
    );
    await userEvent.click(screen.getByRole('combobox', { name: '金额排序' }));
    await userEvent.click(screen.getByText('金额从小到大', { selector: '.ant-select-item-option-content' }));
    await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
    await waitFor(() =>
      expect(queries.at(-1)).toMatchObject({
        dimension: 'projectRegion',
        dimensionOrder: 'asc',
        companyIds: ['C001'],
        periodFrom: '2025-01',
        periodTo: '2025-12',
      }),
    );
    expect(screen.queryByText('数据与规则依据')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: '聚合维度' }));
    await userEvent.click(
      screen.getByText(metric === '营业收入' ? '运营渠道' : '成本结构（会计科目）', {
        selector: '.ant-select-item-option-content',
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
    await waitFor(() =>
      expect(queries.filter((query) => query.metricIds.length === 4).at(-1)).toMatchObject({
        dimension: metric === '营业收入' ? 'operationMode' : 'accountName',
        comparison: 'previous-year',
      }),
    );
  },
);
it.each(['session', 'restored', 'dropdown'])(
  'loads the annual project comparison through the %s entry',
  async (entry) => {
    const previous = {
      applied: {
        companyIds: ['C001'],
        periodFrom: '2025-01',
        periodTo: '2025-12',
        metricIds: ['revenue', 'cost', 'grossProfit', 'grossMargin'],
        filters: [],
        sort: [],
        page: 1,
        pageSize: 100,
        dimension: 'projectName',
        comparison: 'previous-period',
      },
      activeMetric: 'grossProfit',
      mode: 'chart',
      chartMode: 'breakdown',
    };
    if (entry === 'session')
      sessionStorage.setItem('fts:analysis:user-test:revenue:draft', JSON.stringify(previous));
    if (entry === 'restored')
      renderApp(
        <AnalyticsWorkspace
          module="revenue"
          initialState={previous}
          onDrilldown={() => {}}
          datasets={[
            {
              id: 'revenue_cost',
              name: '收入成本',
              module: 'revenue',
              fields: [{ key: 'projectName', label: '项目', type: 'string' }],
            },
          ]}
        />,
      );
    else open();
    await screen.findByRole('button', { name: '按毛利查看图表' });
    if (entry === 'dropdown') {
      await userEvent.click(screen.getByRole('combobox', { name: '分析结果指标' }));
      await userEvent.click(screen.getByText('毛利', { selector: '.ant-select-item-option-content' }));
    }
    await waitFor(() =>
      expect(queries.at(-1)).toMatchObject({
        dimension: 'projectName',
        comparison: 'previous-year',
      }),
    );
    expect(screen.queryByRole('button', { name: '上月同期' })).toBeNull();
  },
);
it('offers inline loss thresholds and retains annual margin change visuals from the profit card', async () => {
  open();
  await userEvent.click(await screen.findByRole('button', { name: '按毛利查看图表' }));
  await waitFor(() =>
    expect(queries.at(-1)).toMatchObject({ dimension: 'projectName', comparison: 'previous-year' }),
  );
  expect(await screen.findByRole('spinbutton', { name: '亏损阈值（元）' })).toHaveValue('1000.00');
  expect(screen.queryByRole('region', { name: '亏损项目分析' })).toBeNull();
  expect(await screen.findByRole('region', { name: '项目毛利变动分析' })).toBeInTheDocument();
  expect(
    within(screen.getByRole('region', { name: '项目毛利变动分析' })).getByRole('img', {
      name: /毛利率同比变动/,
    }),
  ).toBeInTheDocument();
  expect(screen.queryByText('数据与规则依据')).not.toBeInTheDocument();
});
it('returns from the profit dropdown selection to all metrics', async () => {
  open();
  await screen.findByRole('button', { name: '按毛利查看图表' });
  await userEvent.click(screen.getByRole('combobox', { name: '分析结果指标' }));
  await userEvent.click(screen.getByText('毛利', { selector: '.ant-select-item-option-content' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: '按毛利查看图表' })).toHaveAttribute('aria-pressed', 'true'),
  );
  await userEvent.click(screen.getByRole('combobox', { name: '分析结果指标' }));
  await userEvent.click(screen.getByText('全部指标', { selector: '.ant-select-item-option-content' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: '按毛利查看图表' })).toHaveAttribute('aria-pressed', 'false'),
  );
});
