import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { renderApp, waitForAnalysisReady } from '../../test/render';
import { clickPlot, plots } from '../../test/plotHarness';
import { AnalyticsWorkspace } from './AnalyticsWorkspace';
import type { AnalyticsQuery } from './analyticsTypes';

vi.mock('@ant-design/plots', async () => {
  const { PlotHarness } = await import('../../test/plotHarness');
  const plot = (kind: string) => (props: React.ComponentProps<typeof PlotHarness>) => (
    <div data-testid={kind}>
      <PlotHarness {...props} />
    </div>
  );
  return { DualAxes: plot('combination'), Line: plot('line'), Bar: plot('bar'), Column: plot('column') };
});
const server = setupServer(
  http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' })),
  http.post('*/api/analytics/revenue/query', async ({ request }) => {
    const query = (await request.json()) as AnalyticsQuery;
    const values: Record<string, string> = {
      revenue: '100.00',
      cost: '60.00',
      grossProfit: '40.00',
      grossMargin: '40.00',
    };
    const rows = (dimension: string) =>
      query.metricIds.map((metric) => ({
        metric,
        dimension,
        currency: 'CNY',
        unit: metric === 'grossMargin' ? '%' : '元',
        sourceUnit: '元',
        value: values[metric],
        status: 'READY',
        comparison:
          query.comparison === 'previous-year'
            ? { status: 'READY', value: '20.00', change: '20.00', changeRate: '100.00' }
            : undefined,
      }));
    return HttpResponse.json({
      version: '自动图形合成数据',
      scope: { ...query, companyIds: ['C001'] },
      readiness: { status: 'READY', reasons: [], groupsTruncated: false },
      metrics: query.metricIds.map((key) => ({
        key,
        label: key,
        value: values[key],
        currency: 'CNY',
        unit: key === 'grossMargin' ? '%' : '元',
        status: 'READY',
        definition: '合成测试',
        groups: [],
        reasons: [],
        sourceDatasets: ['revenue_cost'],
        comparison: { status: 'NOT_REQUESTED' },
      })),
      series: rows('2025-12'),
      breakdowns: rows('合成游戏甲'),
      table: rows('合成游戏甲'),
      sourceVersions: [{ dataset: 'revenue_cost', companyId: 'C001', partitionId: 'p', versionId: 'fixed' }],
      comparisonSourceVersions: [
        { dataset: 'revenue_cost', companyId: 'C001', partitionId: 'prior', versionId: 'previous' },
      ],
      comparisonScope: { periodFrom: '2024-12', periodTo: '2024-12' },
      ruleVersions: [],
    });
  }),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
beforeEach(() => vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000));
afterEach(() => {
  server.resetHandlers();
  vi.restoreAllMocks();
  plots.clear();
});
afterAll(() => server.close());

it('uses horizontal bars for revenue, cost and gross profit, retaining monthly and categorical drilldown', async () => {
  const drill = vi.fn();
  renderApp(
    <AnalyticsWorkspace
      module="revenue"
      onDrilldown={drill}
      datasets={[
        {
          id: 'revenue_cost',
          name: '收入成本',
          module: 'revenue',
          fields: [
            { key: 'period', label: '会计期间', type: 'period' },
            { key: 'projectName', label: '游戏项目（合并地区）', type: 'string' },
          ],
        },
      ]}
    />,
  );
  expect(await screen.findByTestId('combination')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('combobox', { name: '分析结果指标' }));
  await userEvent.click(screen.getByText('营业成本', { selector: '.ant-select-item-option-content' }));
  expect(await screen.findByTestId('bar')).toBeInTheDocument();
  const costPlot = plots.get(screen.getByRole('img', { name: /^营业成本 ·/ }))!;
  expect(costPlot.config.data.map((point: { series: string }) => point.series)).toEqual(['本期', '上年同期']);
  act(() => clickPlot(screen.getByRole('img', { name: /^营业成本 ·/ }), 1));
  expect(drill.mock.calls.at(-1)?.[1]).toMatchObject({ periodFrom: '2024-12', versionIds: ['previous'] });
  act(() => clickPlot(screen.getByRole('img', { name: /^营业成本 ·/ }), 0));
  expect(drill.mock.calls.at(-1)?.[1].filters).toContainEqual({
    field: 'period',
    operator: 'eq',
    value: '2025-12',
  });
  await userEvent.click(screen.getByRole('button', { name: '上年同期' }));
  await waitForAnalysisReady();
  const currentOnly = plots.get(screen.getByRole('img', { name: /^营业成本 ·/ }))!;
  expect(currentOnly.config.data.map((point: { series: string }) => point.series)).toEqual(['本期']);
  await userEvent.click(screen.getByRole('button', { name: /重\s*置/ }));
  expect(await screen.findByTestId('combination')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '按营业收入查看图表' }));
  expect(await screen.findByTestId('bar')).toBeInTheDocument();
  act(() => clickPlot(screen.getByRole('img', { name: /^营业收入 ·/ }), 0));
  expect(drill.mock.calls.at(-1)?.[1].filters).toContainEqual({
    field: 'period',
    operator: 'eq',
    value: '2025-12',
  });
  await userEvent.click(screen.getByRole('combobox', { name: '聚合维度' }));
  await userEvent.click(
    screen.getByText('游戏项目（合并地区）', { selector: '.ant-select-item-option-content' }),
  );
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  await waitForAnalysisReady();
  expect(await screen.findByTestId('bar')).toBeInTheDocument();
  act(() => clickPlot(screen.getByRole('img', { name: /^营业收入 ·/ }), 0));
  expect(drill.mock.calls.at(-1)?.[1]).toMatchObject({
    versionIds: ['fixed'],
    filters: [{ field: 'projectName', operator: 'eq', value: '合成游戏甲' }],
  });
  await userEvent.click(screen.getByRole('button', { name: '按营业收入查看图表' }));
  expect(await screen.findByTestId('combination')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '按毛利查看图表' }));
  await waitForAnalysisReady();
  await userEvent.click(screen.getByRole('combobox', { name: '聚合维度' }));
  await userEvent.click(screen.getByText('会计期间', { selector: '.ant-select-item-option-content' }));
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  await waitForAnalysisReady();
  expect(screen.getByTestId('bar')).toBeInTheDocument();
  act(() => clickPlot(screen.getByRole('img', { name: /^毛利 ·/ }), 0));
  expect(drill.mock.calls.at(-1)?.[1]).toMatchObject({
    versionIds: ['fixed'],
    filters: [{ field: 'period', operator: 'eq', value: '2025-12' }],
  });
  await userEvent.click(screen.getByRole('button', { name: '按毛利查看图表' }));
  expect(await screen.findByTestId('combination')).toBeInTheDocument();
});
