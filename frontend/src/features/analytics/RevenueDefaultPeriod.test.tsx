import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { renderApp, setDateField, waitForAnalysisReady } from '../../test/render';
import { AnalyticsWorkspace } from './AnalyticsWorkspace';

const queries: Record<string, unknown>[] = [];
const source = (month: string) => ({
  dataset: 'revenue_cost',
  companyId: 'C001',
  partitionId: month,
  versionId: month,
});
const server = setupServer(
  http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' })),
  http.post('*/api/analytics/revenue/query', async ({ request }) => {
    const query = (await request.json()) as Record<string, unknown>;
    queries.push(query);
    const latest = query.periodMode === 'latest-year' && !query.periodFrom && !query.periodTo;
    const scope = {
      companyIds: ['C001'],
      periodFrom: query.periodFrom || '2025-01',
      periodTo: query.periodTo || '2025-12',
    };
    const rows = ['2025-01', '2025-11', '2025-12'].flatMap((dimension) =>
      ['revenue', 'cost', 'grossProfit', 'grossMargin'].map((metric) => ({
        metric,
        dimension,
        value: metric === 'grossMargin' ? '80.00' : '100.00',
        currency: 'CNY',
        unit: metric === 'grossMargin' ? '%' : '元',
        sourceUnit: '元',
        status: 'READY',
      })),
    );
    return HttpResponse.json({
      version: 'annual',
      comparisonNotice:
        !latest && query.comparison === 'previous-year' ? '缺少 2024-01～2024-12 基期数据' : undefined,
      cardProjects: {
        status: 'READY',
        rows: [
          {
            metric: 'revenue',
            dimension: '合成项目',
            value: '150',
            currency: 'CNY',
            unit: '元',
            status: 'READY',
            share: '100',
            profit: null,
            costPresent: false,
          },
          {
            metric: 'revenue',
            dimension: '项目乙',
            dimensionKey: '["A0001"]',
            projectGroup: 'A0001',
            dimensionFilters: [{ field: 'projectGroup', operator: 'eq', value: 'A0001' }],
            value: '10',
            currency: 'CNY',
            unit: '元',
            status: 'READY',
            share: '5',
            profit: '3.10',
            costPresent: true,
          },
        ],
      },
      scope,
      metricScope: latest ? { ...scope, periodFrom: '2025-12' } : scope,
      readiness: { status: 'READY', reasons: [], groupsTruncated: false },
      metrics: ['revenue', 'cost', 'grossProfit', 'grossMargin'].map((key) => ({
        key,
        label: key,
        value: latest ? '150.00' : '450.00',
        currency: 'CNY',
        unit: '元',
        status: 'READY',
        groups: [],
        reasons: [],
        definition: '合成数据',
        sourceDatasets: ['revenue_cost'],
        comparison: { status: 'NOT_REQUESTED' },
        comparisons: {
          'previous-year': { status: 'PENDING', reason: '缺少 2024-12 基期数据' },
          'previous-period': { status: 'READY', changeRate: '50.00', change: '10.00' },
        },
      })),
      series: rows,
      table: rows,
      breakdowns: rows,
      sourceVersions: [source('2025-01'), source('2025-11'), source('2025-12')],
      metricSourceVersions: latest
        ? [source('2025-12')]
        : [source('2025-01'), source('2025-11'), source('2025-12')],
      ruleVersions: [{ ruleKey: 'revenue-classification', versionId: 'chart' }],
      metricRuleVersions: [
        { ruleKey: 'revenue-classification', versionId: 'card' },
        { ruleKey: 'cost-source', versionId: 'cost-rule' },
        { ruleKey: 'monthly-requirements', versionId: 'other' },
      ],
    });
  }),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  server.resetHandlers();
  queries.length = 0;
});
afterAll(() => server.close());
const datasets = [
  {
    id: 'revenue_cost',
    module: 'revenue',
    name: '收入成本',
    fields: [
      { key: 'projectName', label: '项目', type: 'string' },
      { key: 'period', label: '会计期间', type: 'period' },
    ],
  },
];

it('defaults to latest-month cards and yearly chart, then synchronizes on apply and restores on reset', async () => {
  const drill = vi.fn();
  renderApp(<AnalyticsWorkspace module="revenue" datasets={datasets} onDrilldown={drill} />);
  await waitForAnalysisReady();
  expect(queries[0]).toMatchObject({ periodMode: 'latest-year' });
  const card = () => screen.getByRole('button', { name: '按营业收入查看图表' });
  expect(within(card()).getByText('150.00')).toBeInTheDocument();
  expect(within(card()).getByText('+50.00%')).toBeInTheDocument();
  expect(within(card()).getByText('+10.00 元')).toBeInTheDocument();
  expect(within(card()).getByText('缺少 2024-12 基期数据')).toBeInTheDocument();
  const expectTitles = (period: string) => {
    for (const name of ['营业收入', '营业成本', '毛利', '毛利率']) {
      const button = screen.getByRole('button', { name: `按${name}查看图表` });
      expect(within(button).getByText(name)).toBeVisible();
      expect(within(button).getByText(period)).toBeVisible();
    }
  };
  expectTitles('2025年12月');
  expect(screen.getByRole('heading', { name: /2025年度收入／成本与毛利率/ })).toBeInTheDocument();
  await userEvent.click(
    within(card().closest('.revenue-metric-card')!).getByRole('button', { name: '收入成本来源' }),
  );
  expect(drill.mock.calls.at(-1)?.[1]).toMatchObject({
    periodFrom: '2025-12',
    periodTo: '2025-12',
    versionIds: ['2025-12'],
    revenueSource: { metric: 'revenue', ruleVersionIds: ['card', 'cost-rule'] },
  });
  await userEvent.click(card());
  expect(within(card()).getByText('150.00')).toBeInTheDocument();
  await setDateField('分析开始期间', '2025-01');
  await setDateField('分析结束期间', '2025-12');
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  await waitFor(() => expect(within(card()).getByText('450.00')).toBeInTheDocument());
  expectTitles('2025年度');
  expect(within(card()).queryByText('环比')).toBeNull();
  expect(screen.queryByRole('button', { name: '上月同期' })).toBeNull();
  expect(screen.getByRole('button', { name: '上年同期' })).toBeVisible();
  expect(screen.getByText(/缺少 2024-01～2024-12 基期数据，本次仅展示本期数据/)).toBeVisible();
  expect(queries.at(-1)).toMatchObject({
    periodMode: 'selected',
    periodFrom: '2025-01',
    periodTo: '2025-12',
  });
  await userEvent.click(
    within(card().closest('.revenue-metric-card')!).getByRole('button', { name: '收入成本来源' }),
  );
  expect(drill.mock.calls.at(-1)?.[1]).toMatchObject({
    periodFrom: '2025-01',
    versionIds: ['2025-01', '2025-11', '2025-12'],
  });
  await userEvent.click(screen.getByRole('button', { name: /重\s*置/ }));
  await waitFor(() => expect(within(card()).getByText('150.00')).toBeInTheDocument());
  expectTitles('2025年12月');
  expect(screen.getByRole('heading', { name: /2025年度收入／成本与毛利率/ })).toBeInTheDocument();
});

it('keeps an explicit selected range on reopen rather than reverting to a latest-month card', async () => {
  sessionStorage.setItem(
    'fts:analysis:user-test:revenue:draft',
    JSON.stringify({
      applied: {
        companyIds: [],
        filters: [],
        sort: [],
        page: 1,
        pageSize: 100,
        metricIds: ['revenue', 'cost', 'grossProfit', 'grossMargin'],
        dimension: 'period',
        comparison: 'none',
        periodFrom: '2025-01',
        periodTo: '2025-12',
        periodMode: 'selected',
      },
      mode: 'chart',
      chartMode: 'trend',
      activeMetric: 'all',
    }),
  );
  renderApp(<AnalyticsWorkspace module="revenue" datasets={datasets} onDrilldown={() => {}} />);
  await waitForAnalysisReady();
  expect(queries[0]).toMatchObject({ periodMode: 'selected', periodFrom: '2025-01', periodTo: '2025-12' });
  expect(
    within(screen.getByRole('button', { name: '按营业收入查看图表' })).getByText('450.00'),
  ).toBeInTheDocument();
});

it('drills from project contribution into only the month and rules shown on cards', async () => {
  const drill = vi.fn();
  renderApp(<AnalyticsWorkspace module="revenue" datasets={datasets} onDrilldown={drill} />);
  await waitForAnalysisReady();
  const panel = within(screen.getByRole('region', { name: '项目收入贡献' }));
  expect(panel.getByText('未列成本')).toBeInTheDocument();
  await userEvent.click(panel.getByRole('button', { name: '合成项目收入来源' }));
  expect(drill.mock.calls.at(-1)?.[1]).toMatchObject({
    versionIds: ['2025-12'],
    periodFrom: '2025-12',
    periodTo: '2025-12',
    revenueSource: { metric: 'revenue', ruleVersionIds: ['card', 'cost-rule'] },
    filters: [{ field: 'projectName', operator: 'eq', value: '合成项目' }],
  });
  await userEvent.click(panel.getByRole('button', { name: '项目乙（A0001）毛利来源' }));
  expect(drill.mock.calls.at(-1)?.[1]).toMatchObject({
    revenueSource: { metric: 'grossProfit' },
    filters: [{ field: 'projectGroup', operator: 'eq', value: 'A0001' }],
  });
});
