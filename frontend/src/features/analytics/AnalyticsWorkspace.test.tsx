import { useState } from 'react';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { renderApp } from '../../test/render';
import type { DataQuery, Dataset } from '../../api/types';
import { AnalyticsWorkspace } from './AnalyticsWorkspace';
const datasets: Dataset[] = [
  {
    id: 'revenue_cost',
    name: '收入成本明细',
    module: 'revenue',
    fields: [
      { key: 'period', label: '期间', type: 'period' },
      { key: 'projectName', label: '项目', type: 'string' },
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
    const applied =
      body.dimension === 'projectName' &&
      body.comparison === 'previous-period' &&
      body.periodFrom === '2025-12' &&
      !body.metricIds.includes('cost');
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
      series: [],
      breakdowns: [
        {
          metric: 'revenue',
          dimension: applied ? '项目甲' : '2025-12',
          currency: 'CNY',
          unit: '元',
          value: '9007199254740993.01',
          status: 'READY',
        },
      ],
      table: [
        {
          metric: 'revenue',
          dimension: applied ? '项目甲' : '2025-12',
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
it('applies metric, dimension and comparison together, keeps exact equivalent-table values and pins drilldown versions', async () => {
  renderApp(<Harness />);
  expect(await screen.findByText('分析版本一')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('分析开始期间'), { target: { value: '2025-12' } });
  await userEvent.click(screen.getByRole('combobox', { name: '分析维度' }));
  await userEvent.click(screen.getByText('项目', { selector: '.ant-select-item-option-content' }));
  await userEvent.click(screen.getByRole('combobox', { name: '比较基准' }));
  await userEvent.click(
    screen.getByText('环比 · 上一等长期间', { selector: '.ant-select-item-option-content' }),
  );
  await userEvent.click(screen.getByLabelText('营业成本'));
  expect(screen.getByText('分析版本一')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  expect(await screen.findByText('分析版本二')).toBeInTheDocument();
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
  expect(await screen.findByText('分析版本一')).toBeInTheDocument();
  await userEvent.click(screen.getByText('等价表格'));
  await userEvent.click(
    within(screen.getByRole('table', { name: '分析等价表格' })).getByRole('button', { name: '查看来源明细' }),
  );
  expect(screen.getByLabelText('下钻请求')).toHaveTextContent('"releaseId":"release-fixed"');
  expect(screen.getByLabelText('下钻请求')).not.toHaveTextContent('versionIds');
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
it('restores a published personal analysis view and lets the user return to draft analysis', async () => {
  const configuration = {
    query: {
      companyIds: ['C001'],
      periodFrom: '2025-12',
      periodTo: '2025-12',
      releaseId: 'release-from-view',
      filters: [],
      sort: [],
      page: 1,
      pageSize: 100,
    },
    metricIds: ['revenue'],
    dimension: 'projectName',
    comparison: 'none',
    widgetPreferences: { workspace: 'analytics', mode: 'table' },
  };
  const saved = { id: 'published-view', name: '发布收入视图', module: 'revenue', version: 1, configuration };
  server.use(
    http.get('*/api/views', () => HttpResponse.json({ items: [saved], total: 1, page: 1, pageSize: 50 })),
    http.get('*/api/views/published-view', () => HttpResponse.json(saved)),
  );
  renderApp(<Harness />);
  expect(await screen.findByText('分析版本一')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('combobox', { name: '个人视图' }));
  await userEvent.click(
    await screen.findByText('发布收入视图', { selector: '.ant-select-item-option-content' }),
  );
  expect(await screen.findByText('已发布快照 · release-from-view')).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: '等价表格' })).toBeChecked();
  expect(screen.getByLabelText('分析开始期间')).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: '退出发布快照' }));
  expect(screen.getByLabelText('分析开始期间')).not.toBeDisabled();
  expect(screen.queryByText('已发布快照 · release-from-view')).not.toBeInTheDocument();
});
