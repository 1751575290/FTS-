import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { renderApp, testUser } from '../../test/render';
import { useLocation, useNavigate } from 'react-router-dom';
import { FinancialModule } from './FinancialModule';
import type { DataQuery } from '../../api/types';
import type { AnalyticsQuery } from './analyticsTypes';
const fields = [{ key: 'projectName', label: '项目名称', type: 'string' }];
const server = setupServer(
  http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' })),
  http.get('*/api/templates', () => HttpResponse.json([])),
  http.get('*/api/datasets', () =>
    HttpResponse.json([{ id: 'revenue_cost', name: '收入成本明细', module: 'revenue', fields }]),
  ),
  http.post('*/api/analytics/revenue/query', async ({ request }) => {
    const query = (await request.json()) as object;
    const row = {
      metric: 'revenue',
      dimension: '合成项目',
      currency: 'CNY',
      unit: '元',
      value: '123.45',
      status: 'READY',
    };
    return HttpResponse.json({
      version: '合成分析版本',
      scope: { ...query, companyIds: ['C001'] },
      readiness: { status: 'READY', reasons: [], groupsTruncated: false },
      metrics: [],
      series: [],
      breakdowns: [row],
      table: [row],
      sourceVersions: [
        { dataset: 'revenue_cost', companyId: 'C001', partitionId: 'p', versionId: 'fixed-version' },
      ],
      ruleVersions: [],
    });
  }),
  http.post('*/api/datasets/revenue_cost/query', async ({ request }) => {
    const query = (await request.json()) as { versionIds?: string[]; filters: { value: string }[] };
    if (query.versionIds?.[0] !== 'fixed-version' || query.filters[0]?.value !== '合成项目')
      return HttpResponse.json({ title: '下钻范围未固定' }, { status: 422 });
    return HttpResponse.json({
      items: [
        { id: 'row', batchId: 'batch', row: 2, sheet: '数据', values: { projectName: '固定版本明细' } },
      ],
      total: 1,
      page: 1,
      pageSize: 50,
      columns: fields,
      totals: {},
      version: 'fixed-version',
      readiness: { status: 'READY' },
    });
  }),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
const importTemplates = [
  {
    id: 'revenue-approved-7',
    module: 'revenue',
    dataset: 'revenue_cost',
    name: '收入成本新模板',
    version: 7,
    status: 'ACTIVE',
  },
  {
    id: 'expense-approved-4',
    module: 'expense',
    dataset: 'expense',
    name: '费用新模板',
    version: 4,
    status: 'ACTIVE',
  },
  {
    id: 'fund-approved-3',
    module: 'investment',
    dataset: 'fund_position',
    name: '基金持仓模板',
    version: 3,
    status: 'ACTIVE',
  },
  {
    id: 'position-approved-5',
    module: 'investment',
    dataset: 'investment_position',
    name: '投资持仓模板',
    version: 5,
    status: 'ACTIVE',
  },
  {
    id: 'fund-disabled-1',
    module: 'investment',
    dataset: 'fund_position',
    name: '停用基金模板',
    version: 1,
    status: 'DISABLED',
  },
];
function ImportEntryHarness({ module }: { module: string }) {
  const location = useLocation();
  return (
    <>
      <FinancialModule module={module} />
      <output aria-label="当前导入路径">
        {location.pathname}
        {location.search}
      </output>
    </>
  );
}
function useImportCatalog() {
  server.use(
    http.get('*/api/templates', () => HttpResponse.json(importTemplates)),
    http.get('*/api/datasets', () =>
      HttpResponse.json([
        { id: 'revenue_cost', name: '收入成本明细', module: 'revenue', fields },
        { id: 'expense', name: '费用明细', module: 'expense', fields },
        { id: 'investment_position', name: '投资持仓明细', module: 'investment', fields },
        { id: 'fund_position', name: '基金持仓明细', module: 'investment', fields },
      ]),
    ),
    http.post('*/api/analytics/:module/query', async ({ request }) =>
      HttpResponse.json({
        version: '模块导入测试',
        scope: await request.json(),
        readiness: { status: 'READY', reasons: [], groupsTruncated: false },
        metrics: [],
        series: [],
        breakdowns: [],
        table: [],
        sourceVersions: [],
        ruleVersions: [],
      }),
    ),
    http.post('*/api/datasets/:dataset/query', () =>
      HttpResponse.json({
        items: [],
        total: 0,
        page: 1,
        pageSize: 50,
        columns: fields,
        totals: {},
        version: '模块明细测试',
        readiness: { status: 'READY' },
      }),
    ),
  );
}
it.each([
  { module: 'revenue', templateId: 'revenue-approved-7' },
  { module: 'expense', templateId: 'expense-approved-4' },
])(
  'offers the authorized active $module template from both analysis and detail tabs',
  async ({ module, templateId }) => {
    useImportCatalog();
    renderApp(<ImportEntryHarness module={module} />);
    await userEvent.click(await screen.findByRole('button', { name: '导入数据' }));
    expect(screen.getByLabelText('当前导入路径')).toHaveTextContent(
      `/imports/new?module=${module}&templateId=${templateId}`,
    );
    await userEvent.click(screen.getByRole('tab', { name: '数据明细' }));
    await userEvent.click(await screen.findByRole('button', { name: '导入数据' }));
    expect(screen.getByLabelText('当前导入路径')).toHaveTextContent(
      `/imports/new?module=${module}&templateId=${templateId}`,
    );
  },
);
it('uses the selected investment dataset and makes analysis imports choose an active template explicitly', async () => {
  useImportCatalog();
  renderApp(<ImportEntryHarness module="investment" />);
  await userEvent.click(await screen.findByRole('button', { name: '导入数据' }));
  expect(await screen.findByRole('menuitem', { name: '基金持仓模板 · v3' })).toBeInTheDocument();
  expect(screen.queryByRole('menuitem', { name: /停用基金/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('menuitem', { name: /费用新模板/ })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('menuitem', { name: '基金持仓模板 · v3' }));
  expect(screen.getByLabelText('当前导入路径')).toHaveTextContent(
    '/imports/new?module=investment&templateId=fund-approved-3',
  );
  await userEvent.click(screen.getByRole('tab', { name: '数据明细' }));
  await userEvent.click(await screen.findByRole('button', { name: '导入数据' }));
  expect(screen.getByLabelText('当前导入路径')).toHaveTextContent(
    '/imports/new?module=investment&templateId=position-approved-5',
  );
  await userEvent.click(screen.getByRole('tab', { name: '数据明细' }));
  await userEvent.click(screen.getByRole('combobox', { name: '数据集' }));
  await userEvent.click(
    await screen.findByText('基金持仓明细', { selector: '.ant-select-item-option-content' }),
  );
  await userEvent.click(await screen.findByRole('button', { name: '导入数据' }));
  expect(screen.getByLabelText('当前导入路径')).toHaveTextContent(
    '/imports/new?module=investment&templateId=fund-approved-3',
  );
});
it.each([
  { ...testUser, roles: ['VIEWER'] },
  { ...testUser, modules: ['revenue'] },
])('hides module import actions without both write and imports permissions: %j', async (user) => {
  useImportCatalog();
  renderApp(<FinancialModule module="revenue" />, user);
  await screen.findByText('模块导入测试');
  expect(screen.queryByRole('link', { name: '导入数据' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '导入数据' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('tab', { name: '数据明细' }));
  expect(screen.queryByRole('link', { name: '导入数据' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '导入数据' })).not.toBeInTheDocument();
});
it('opens active dataset details from import without reusing persisted release, version or filter scope', async () => {
  useImportCatalog();
  const oldFilters = {
    companyIds: ['C001'],
    periodFrom: '2025-01',
    periodTo: '2025-01',
    currency: 'USD',
    search: '旧项目',
    searchField: 'projectName',
  };
  sessionStorage.setItem(
    'fts:rows:user-test:expense',
    JSON.stringify({
      draft: oldFilters,
      applied: oldFilters,
      page: 8,
      pageSize: 100,
      sort: [{ field: 'projectName', direction: 'desc' }],
      columns: ['projectName'],
      releaseId: 'old-release',
      versionIds: ['old-version'],
      linkedFilters: [{ field: 'projectName', operator: 'eq', value: '旧范围' }],
    }),
  );
  server.use(
    http.post('*/api/datasets/expense/query', async ({ request }) => {
      const query = await request.json();
      if (
        JSON.stringify(query) !==
        JSON.stringify({ companyIds: [], filters: [], sort: [], page: 1, pageSize: 50 })
      )
        return HttpResponse.json({ title: '导入回跳保留了旧范围' }, { status: 422 });
      return HttpResponse.json({
        items: [
          {
            id: 'active-row',
            batchId: 'new-batch',
            row: 2,
            sheet: '费用',
            values: { projectName: '当前生效逐条明细' },
          },
        ],
        total: 1,
        page: 1,
        pageSize: 50,
        columns: fields,
        totals: {},
        version: 'current-active',
        readiness: { status: 'READY' },
      });
    }),
  );
  function ActiveReturnHarness() {
    const navigate = useNavigate();
    return (
      <>
        <button onClick={() => navigate('/expense?tab=data&dataset=expense&scope=active')}>
          查看已生效明细
        </button>
        <FinancialModule module="expense" />
      </>
    );
  }
  renderApp(<ActiveReturnHarness />);
  await screen.findByText('模块导入测试');
  await userEvent.click(screen.getByRole('button', { name: '查看已生效明细' }));
  expect(await screen.findByText('当前生效逐条明细')).toBeInTheDocument();
  expect(screen.queryByText(/已发布快照|已固定源数据版本/)).not.toBeInTheDocument();
});
it('navigates to the exact pinned dataset and restores original analysis filters and table mode on return', async () => {
  renderApp(<FinancialModule module="revenue" />);
  expect(await screen.findByText('合成分析版本')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('分析开始期间'), { target: { value: '2025-11' } });
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  await userEvent.click(screen.getByText('等价表格'));
  await userEvent.click(
    within(screen.getByRole('table', { name: '分析等价表格' })).getByRole('button', { name: '查看来源明细' }),
  );
  expect(await screen.findByText('固定版本明细')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '返回原分析' }));
  expect(await screen.findByLabelText('分析开始期间')).toHaveValue('2025-11');
  expect(screen.getByRole('radio', { name: '等价表格' })).toBeChecked();
});
it('clears the release URL when leaving a published analysis snapshot', async () => {
  function LinkHarness() {
    const navigate = useNavigate();
    const location = useLocation();
    return (
      <>
        <button onClick={() => navigate('/revenue?releaseId=release-test&companyId=C001&period=2025-12')}>
          载入固定快照
        </button>
        <FinancialModule module="revenue" />
        <output aria-label="当前查询链接">{location.search}</output>
      </>
    );
  }
  renderApp(<LinkHarness />);
  expect(await screen.findByText('合成分析版本')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '载入固定快照' }));
  expect(await screen.findByText('已发布快照 · release-test')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '退出发布快照' }));
  expect(screen.getByLabelText('当前查询链接')).not.toHaveTextContent('releaseId');
});
it.each([
  { releaseId: 'R2', navigation: 'drill' },
  { releaseId: undefined, navigation: 'drill' },
  { releaseId: undefined, navigation: 'tabs' },
])(
  'returns to the complete restored $releaseId analysis through $navigation from an older release URL',
  async ({ releaseId, navigation }) => {
    const applied: AnalyticsQuery = {
      companyIds: ['C001'],
      periodFrom: '2025-11',
      periodTo: '2025-11',
      currency: 'USD',
      ...(releaseId && { releaseId, versionIds: ['fixed-version'] }),
      filters: [{ field: 'projectName', operator: 'eq', value: '合成项目' }],
      sort: [],
      page: 1,
      pageSize: 100,
      metricIds: ['cost'],
      dimension: 'projectName',
      comparison: 'previous-year',
    };
    const { metricIds, dimension, comparison, ...query } = applied;
    const saved = {
      id: 'restored-analysis',
      name: '恢复完整范围',
      module: 'revenue',
      version: 1,
      configuration: {
        query,
        metricIds,
        dimension,
        comparison,
        widgetPreferences: { workspace: 'analytics', mode: 'table', chartMode: 'trend' },
      },
    };
    let sourceQuery: DataQuery | undefined;
    const analysisQueries: AnalyticsQuery[] = [];
    server.use(
      http.get('*/api/views', () => HttpResponse.json({ items: [saved], total: 1, page: 1, pageSize: 50 })),
      http.get('*/api/views/restored-analysis', () => HttpResponse.json(saved)),
      http.post('*/api/analytics/revenue/query', async ({ request }) => {
        const requestQuery = (await request.json()) as AnalyticsQuery;
        analysisQueries.push(requestQuery);
        const row = {
          metric: 'cost',
          dimension: '2025-11',
          currency: 'USD',
          unit: '元',
          value: '10.50',
          status: 'READY',
        };
        return HttpResponse.json({
          version: '恢复范围分析',
          scope: requestQuery,
          readiness: { status: 'READY', reasons: [], groupsTruncated: false },
          metrics: [],
          series: [row],
          table: [row],
          breakdowns: [row],
          sourceVersions: [
            { dataset: 'revenue_cost', companyId: 'C001', partitionId: 'p', versionId: 'fixed-version' },
          ],
          ruleVersions: [],
        });
      }),
      http.post('*/api/datasets/revenue_cost/query', async ({ request }) => {
        sourceQuery = (await request.json()) as DataQuery;
        return HttpResponse.json({
          items: [
            {
              id: 'restored-row',
              batchId: 'batch',
              sheet: '收入',
              row: 2,
              values: { projectName: '返回回归明细' },
            },
          ],
          total: 1,
          page: 1,
          pageSize: 50,
          columns: fields,
          totals: {},
          version: '返回回归明细',
          readiness: { status: 'READY' },
        });
      }),
    );
    function Harness() {
      const navigate = useNavigate();
      const location = useLocation();
      return (
        <>
          <button onClick={() => navigate('/revenue?releaseId=R1&companyId=C001&period=2025-12')}>
            载入旧快照
          </button>
          <FinancialModule module="revenue" />
          <output aria-label="当前查询链接">{location.search}</output>
        </>
      );
    }
    const { client } = renderApp(<Harness />);
    await screen.findByText('恢复范围分析');
    await userEvent.click(screen.getByRole('button', { name: '载入旧快照' }));
    await screen.findByText('已发布快照 · R1');
    await userEvent.click(screen.getByRole('combobox', { name: '个人视图' }));
    await userEvent.click(
      await screen.findByText('恢复完整范围', { selector: '.ant-select-item-option-content' }),
    );
    await waitFor(() => expect(analysisQueries.at(-1)).toEqual(applied));
    expect(screen.getByRole('radio', { name: '等价表格' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '期间趋势' })).toBeChecked();
    if (navigation === 'drill')
      await userEvent.click(
        within(screen.getByRole('table', { name: '分析等价表格' })).getByRole('button', {
          name: '查看来源明细',
        }),
      );
    else await userEvent.click(screen.getByRole('tab', { name: '数据明细' }));
    await screen.findByText('返回回归明细');
    if (navigation === 'drill') expect(sourceQuery?.releaseId).toBe(releaseId);
    client.removeQueries({ queryKey: ['analytics'] });
    await userEvent.click(
      navigation === 'drill'
        ? screen.getByRole('button', { name: '返回原分析' })
        : screen.getByRole('tab', { name: '分析工作台' }),
    );
    await screen.findByText('恢复范围分析');
    expect(await screen.findByLabelText('分析开始期间')).toHaveValue('2025-11');
    expect(screen.getByLabelText('分析结束期间')).toHaveValue('2025-11');
    expect(screen.getByRole('checkbox', { name: '营业成本' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: '营业收入' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: '等价表格' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '期间趋势' })).toBeChecked();
    await waitFor(() => expect(analysisQueries.at(-1)).toEqual(applied));
    // A released subset must remain pinned, just as an active source drill is pinned.
    if (navigation === 'drill') expect(sourceQuery?.versionIds).toEqual(['fixed-version']);
    const returnedParams = new URLSearchParams(screen.getByLabelText('当前查询链接').textContent!);
    expect(returnedParams.get('releaseId')).toBe(releaseId || null);
    if (releaseId) expect(screen.getByText(`已发布快照 · ${releaseId}`)).toBeInTheDocument();
    else expect(screen.queryByText(/已发布快照 ·/)).not.toBeInTheDocument();
    if (!releaseId) {
      fireEvent.change(screen.getByLabelText('分析开始期间'), { target: { value: '2025-09' } });
      fireEvent.change(screen.getByLabelText('分析结束期间'), { target: { value: '2025-09' } });
      await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
      const latest = { ...applied, periodFrom: '2025-09', periodTo: '2025-09' };
      await waitFor(() => expect(analysisQueries.at(-1)).toEqual(latest));
      await userEvent.click(screen.getByText('维度构成'));
      await userEvent.click(screen.getByRole('tab', { name: '数据明细' }));
      await screen.findByText('返回回归明细');
      client.removeQueries({ queryKey: ['analytics'] });
      await userEvent.click(screen.getByRole('tab', { name: '分析工作台' }));
      await screen.findByText('恢复范围分析');
      expect(screen.getByLabelText('分析开始期间')).toHaveValue('2025-09');
      expect(screen.getByLabelText('分析结束期间')).toHaveValue('2025-09');
      expect(screen.getByRole('radio', { name: '等价表格' })).toBeChecked();
      expect(screen.getByRole('radio', { name: '维度构成' })).toBeChecked();
      await waitFor(() => expect(analysisQueries.at(-1)).toEqual(latest));
      expect(screen.queryByText(/已发布快照 ·/)).not.toBeInTheDocument();
    }
  },
);
