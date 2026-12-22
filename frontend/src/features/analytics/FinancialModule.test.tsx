import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { renderApp, testUser, setDateField, waitForAnalysisReady } from '../../test/render';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AppShell } from '../../app/AppShell';
import { FinancialModule } from './FinancialModule';
import type { DataQuery } from '../../api/types';
import type { AnalyticsQuery } from './analyticsTypes';
const fields = [{ key: 'projectName', label: '项目名称', type: 'string' }];
const server = setupServer(
  http.get('*/api/announcements', () => HttpResponse.json({ items: [], unread: 0, total: 0 })),
  http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' })),
  http.get('*/api/templates', () => HttpResponse.json([])),
  http.get('*/api/imports', () => HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 50 })),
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
it('returns from another workspace to the latest applied analysis instead of an older drill snapshot', async () => {
  const snapshot = {
    applied: {
      companyIds: ['C001'],
      periodFrom: '2025-01',
      periodTo: '2025-12',
      filters: [],
      sort: [],
      page: 1,
      pageSize: 100,
      metricIds: ['revenue'],
      dimension: 'projectName',
      comparison: 'none',
    },
    mode: 'table',
    chartMode: 'breakdown',
  };
  renderApp(
    <Routes>
      <Route
        path="/"
        element={
          <Navigate
            to="/revenue"
            state={{ analysis: { module: 'revenue', userId: testUser.id, snapshot } }}
          />
        }
      />
      <Route element={<AppShell />}>
        <Route path="/revenue" element={<FinancialModule module="revenue" />} />
        <Route path="/tax" element={<p>其他工作区</p>} />
      </Route>
    </Routes>,
    { ...testUser, modules: [...testUser.modules, 'tax'] },
  );
  await waitForAnalysisReady();
  await setDateField('分析开始期间', '2025-11');
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  await userEvent.click(
    within(screen.getByRole('navigation', { name: '主导航' })).getByRole('link', { name: '税务管理' }),
  );
  await userEvent.click(
    within(screen.getByRole('navigation', { name: '主导航' })).getByRole('link', {
      name: '收入、成本、毛利',
    }),
  );
  expect(await screen.findByLabelText('分析开始期间')).toHaveValue('2025-11');
});
it('keeps edited detail filters and pinned versions when returning through the sidebar', async () => {
  const query = {
    companyIds: ['C001'],
    periodFrom: '2025-01',
    periodTo: '2025-12',
    filters: [{ field: 'projectName', operator: 'eq', value: '合成项目' }],
    sort: [],
    page: 1,
    pageSize: 50,
    versionIds: ['fixed-version'],
  };
  const url = `/revenue?tab=data&dataset=revenue_cost&query=${encodeURIComponent(JSON.stringify(query))}`;
  renderApp(
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/revenue" element={<FinancialModule module="revenue" />} />
        <Route path="/tax" element={<p>其他工作区</p>} />
      </Route>
    </Routes>,
    { ...testUser, modules: [...testUser.modules, 'tax'] },
    url,
  );
  await screen.findByText('固定版本明细');
  await setDateField('开始期间', '2025-11');
  await userEvent.click(screen.getByRole('button', { name: '查询' }));
  await userEvent.click(
    within(screen.getByRole('navigation', { name: '主导航' })).getByRole('link', { name: '税务管理' }),
  );
  await userEvent.click(
    within(screen.getByRole('navigation', { name: '主导航' })).getByRole('link', {
      name: '收入、成本、毛利',
    }),
  );
  expect(await screen.findByLabelText('开始期间')).toHaveValue('2025-11');
  expect(await screen.findByText('固定版本明细')).toBeInTheDocument();
  expect(screen.getByText('分析下钻 · 已固定源数据版本')).toBeInTheDocument();
});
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
    http.post('*/api/analytics/investment/workspace', () =>
      HttpResponse.json({ groups: [], dataset: 'investment_position', query: { versionIds: [] } }),
    ),
    http.get('*/api/templates', () => HttpResponse.json(importTemplates)),
    http.get('*/api/templates/:id', ({ params }) =>
      HttpResponse.json(importTemplates.find((template) => template.id === params.id)),
    ),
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
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('combobox', { name: '数据模板' })).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        `${importTemplates.find((template) => template.id === templateId)!.name} · v${importTemplates.find((template) => template.id === templateId)!.version}`,
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('当前导入路径')).not.toHaveTextContent('/imports');
    await userEvent.click(within(dialog).getByRole('button', { name: '关闭导入导出' }));
    await userEvent.click(screen.getByRole('tab', { name: '数据明细' }));
    await userEvent.click(await screen.findByRole('button', { name: '导入数据' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByLabelText('当前导入路径')).toHaveTextContent('tab=data');
  },
);
it('exports the displayed analysis source scope in place, excluding unapplied filter edits', async () => {
  let exported: unknown;
  server.use(
    http.post('*/api/exports', async ({ request }) => {
      exported = await request.json();
      return HttpResponse.json({ id: 'analysis-export', status: 'QUEUED' }, { status: 202 });
    }),
    http.get('*/api/exports/analysis-export', () =>
      HttpResponse.json({
        id: 'analysis-export',
        dataset: 'revenue_cost',
        status: 'READY',
        totalRows: 1,
        progress: 100,
        canDownload: true,
      }),
    ),
  );
  renderApp(<ImportEntryHarness module="revenue" />);
  await waitForAnalysisReady();
  await setDateField('分析开始期间', '2026-12');
  await userEvent.click(
    within(screen.getByRole('region', { name: '分析结果' })).getByRole('button', { name: '导出来源明细' }),
  );
  expect(await screen.findByRole('link', { name: '下载导出文件' })).toHaveAttribute(
    'href',
    '/api/exports/analysis-export/download',
  );
  expect(exported).toEqual({
    dataset: 'revenue_cost',
    query: {
      companyIds: ['C001'],
      versionIds: ['fixed-version'],
      filters: [],
      sort: [],
      page: 1,
      pageSize: 50,
    },
  });
  expect(screen.getByLabelText('当前导入路径')).not.toHaveTextContent('/exports');
});
it('switches investment boards, toggles percentages and drills into the exact project snapshot', async () => {
  useImportCatalog();
  const project = {
    company: 'C001',
    id: 'code1',
    label: '合成项目',
    value: '12',
    cumulative: '100',
    share: '100',
  };
  const point = { account: '合成科目', label: '股权', value: '12', share: '100' };
  server.use(
    http.post('*/api/analytics/investment/workspace', () =>
      HttpResponse.json({
        asOfDate: '2025-12-31',
        dataset: 'investment_position',
        query: { companyIds: [], versionIds: ['fixed'], filters: [], sort: [], page: 1, pageSize: 50 },
        groups: [
          {
            currency: 'CNY',
            unit: '元',
            dates: ['2025-12-31'],
            count: 1,
            total: '12',
            missing: 0,
            projects: [project],
            assets: [point],
            accounts: [{ ...point, label: '合成科目' }],
            profits: [],
            losses: [],
          },
        ],
      }),
    ),
  );
  renderApp(<ImportEntryHarness module="investment" />);
  expect(await screen.findByRole('img', { name: '投资资产构成' })).toBeVisible();
  await userEvent.click(screen.getByText('百分比'));
  await userEvent.click(screen.getByRole('button', { name: /项目集中度/ }));
  expect(await screen.findByRole('img', { name: '项目集中度' })).toBeVisible();
  expect(screen.getByText('合成项目')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: '查看来源' }));
  const search = screen.getByLabelText('当前导入路径').textContent!.split('?')[1];
  expect(JSON.parse(new URLSearchParams(search).get('query')!)).toMatchObject({
    versionIds: ['fixed'],
    filters: [
      { field: 'unit', value: '元' },
      { field: 'investeeId', value: 'code1' },
      { field: 'companyId', value: 'C001' },
    ],
  });
  expect(await screen.findByRole('combobox', { name: '数据集' })).toBeVisible();
});
it('uses the selected investment dataset and makes analysis imports choose an active template explicitly', async () => {
  useImportCatalog();
  renderApp(<ImportEntryHarness module="investment" />);
  await userEvent.click(await screen.findByRole('button', { name: '导入数据' }));
  expect(await screen.findByRole('menuitem', { name: '基金持仓模板 · v3' })).toBeInTheDocument();
  expect(screen.queryByRole('menuitem', { name: /停用基金/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('menuitem', { name: /费用新模板/ })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('menuitem', { name: '基金持仓模板 · v3' }));
  let dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText('基金持仓模板 · v3')).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole('button', { name: '关闭导入导出' }));
  await userEvent.click(screen.getByRole('tab', { name: '数据明细' }));
  await userEvent.click(await screen.findByRole('button', { name: '导入数据' }));
  dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText('投资持仓模板 · v5')).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole('button', { name: '关闭导入导出' }));
  await userEvent.click(screen.getByRole('tab', { name: '数据明细' }));
  await userEvent.click(screen.getByRole('combobox', { name: '数据集' }));
  await userEvent.click(
    await screen.findByText('基金持仓明细', { selector: '.ant-select-item-option-content' }),
  );
  await userEvent.click(await screen.findByRole('button', { name: '导入数据' }));
  dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText('基金持仓模板 · v3')).toBeInTheDocument();
  expect(screen.getByLabelText('当前导入路径')).not.toHaveTextContent('/imports');
});
it.each([
  { ...testUser, roles: ['VIEWER'] },
  { ...testUser, modules: ['revenue'] },
])('hides module import actions without both write and imports permissions: %j', async (user) => {
  useImportCatalog();
  renderApp(<FinancialModule module="revenue" />, user);
  await waitForAnalysisReady();
  expect(screen.queryByRole('link', { name: '导入数据' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '导入数据' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('tab', { name: '数据明细' }));
  expect(screen.queryByRole('link', { name: '导入数据' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '导入数据' })).not.toBeInTheDocument();
});
it('opens active dataset details from import without reusing persisted release, version or filter scope', async () => {
  useImportCatalog();
  server.use(
    http.post('*/api/analytics/expense/workspace', () =>
      HttpResponse.json({
        scope: { companyIds: [], filters: [], sort: [], page: 1, pageSize: 50 },
        metrics: [],
        sections: [],
        rateSeries: [],
        notes: [],
        rate: {
          key: 'expenseRatio',
          label: '费用率',
          value: null,
          unit: '%',
          status: 'PENDING',
          reasons: ['缺少可比收入'],
        },
      }),
    ),
  );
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
  await screen.findByLabelText('费用指标卡');
  await userEvent.click(screen.getByRole('button', { name: '查看已生效明细' }));
  expect(await screen.findByText('当前生效逐条明细')).toBeInTheDocument();
  expect(screen.queryByText(/已发布快照|已固定源数据版本/)).not.toBeInTheDocument();
});
it('navigates to the exact pinned dataset and restores original analysis filters and table mode on return', async () => {
  renderApp(<FinancialModule module="revenue" />);
  expect(await waitForAnalysisReady()).toBeInTheDocument();
  await setDateField('分析开始期间', '2025-11');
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
  expect(await waitForAnalysisReady()).toBeInTheDocument();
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
    let sourceQuery: DataQuery | undefined;
    const analysisQueries: AnalyticsQuery[] = [];
    server.use(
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
          metrics: requestQuery.metricIds.map((key) => ({
            key,
            value: '10.50',
            currency: 'USD',
            unit: key === 'grossMargin' ? '%' : '元',
            status: 'READY',
            groups: [],
            reasons: [],
            sourceDatasets: [],
            definition: '合成口径',
          })),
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
          <button
            onClick={() =>
              navigate('/revenue', {
                state: {
                  analysis: {
                    module: 'revenue',
                    userId: testUser.id,
                    snapshot: { applied, mode: 'table', chartMode: 'trend' },
                  },
                },
              })
            }
          >
            恢复完整范围
          </button>
          <FinancialModule module="revenue" />
          <output aria-label="当前查询链接">{location.search}</output>
        </>
      );
    }
    const { client } = renderApp(<Harness />);
    await waitForAnalysisReady();
    await userEvent.click(screen.getByRole('button', { name: '载入旧快照' }));
    await screen.findByText('已发布快照 · R1');
    await userEvent.click(screen.getByRole('button', { name: '恢复完整范围' }));
    const unified = {
      ...applied,
      metricIds: ['revenue', 'cost', 'grossProfit', 'grossMargin'],
      dimensionSort: 'value',
      dimensionSortMetric: 'cost',
    };
    await waitFor(() => expect(analysisQueries.at(-1)).toEqual(unified));
    expect(screen.getByRole('radio', { name: '等价表格' })).toBeChecked();
    expect(screen.queryByRole('radio', { name: '期间趋势' })).not.toBeInTheDocument();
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
        : screen.getByRole('tab', { name: '仪表盘' }),
    );
    await waitForAnalysisReady();
    expect(await screen.findByLabelText('分析开始期间')).toHaveValue('2025-11');
    expect(screen.getByLabelText('分析结束期间')).toHaveValue('2025-11');
    expect(screen.getByRole('button', { name: '按营业成本查看图表' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: '按营业收入查看图表' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByRole('radio', { name: '等价表格' })).toBeChecked();
    expect(screen.queryByRole('radio', { name: '期间趋势' })).not.toBeInTheDocument();
    await waitFor(() => expect(analysisQueries.at(-1)).toEqual(unified));
    // A released subset must remain pinned, just as an active source drill is pinned.
    if (navigation === 'drill') expect(sourceQuery?.versionIds).toEqual(['fixed-version']);
    const returnedParams = new URLSearchParams(screen.getByLabelText('当前查询链接').textContent!);
    expect(returnedParams.get('releaseId')).toBe(releaseId || null);
    if (releaseId) expect(screen.getByText(`已发布快照 · ${releaseId}`)).toBeInTheDocument();
    else expect(screen.queryByText(/已发布快照 ·/)).not.toBeInTheDocument();
    if (!releaseId) {
      await setDateField('分析开始期间', '2025-09');
      await setDateField('分析结束期间', '2025-09');
      await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
      const latest = {
        ...unified,
        periodFrom: '2025-09',
        periodTo: '2025-09',
        comparison: 'previous-year',
        periodMode: 'selected',
      };
      await waitFor(() => expect(analysisQueries.at(-1)).toEqual(latest));
      await userEvent.click(screen.getByRole('tab', { name: '数据明细' }));
      await screen.findByText('返回回归明细');
      client.removeQueries({ queryKey: ['analytics'] });
      await userEvent.click(screen.getByRole('tab', { name: '仪表盘' }));
      await waitForAnalysisReady();
      expect(screen.getByLabelText('分析开始期间')).toHaveValue('2025-09');
      expect(screen.getByLabelText('分析结束期间')).toHaveValue('2025-09');
      expect(screen.getByRole('radio', { name: '等价表格' })).toBeChecked();
      expect(screen.queryByRole('radio', { name: '维度构成' })).not.toBeInTheDocument();
      await waitFor(() => expect(analysisQueries.at(-1)).toEqual(latest));
      expect(screen.queryByText(/已发布快照 ·/)).not.toBeInTheDocument();
    }
  },
);

it('opens expense ratio denominator as classified revenue and returns to the expense analysis', async () => {
  const requested: DataQuery[] = [];
  server.use(
    http.get('*/api/datasets', () =>
      HttpResponse.json([
        { id: 'revenue_cost', name: '收入成本明细', module: 'revenue', fields },
        {
          id: 'expense',
          name: '费用明细',
          module: 'expense',
          fields: [{ key: 'period', label: '期间', type: 'period' }],
        },
      ]),
    ),
    http.post('*/api/analytics/expense/workspace', () =>
      HttpResponse.json({
        scope: { companyIds: ['C001'], periodFrom: '2026-12', periodTo: '2026-12' },
        metrics: [],
        sections: [],
        rateSeries: [],
        rate: {
          key: 'expenseRatio',
          label: '费用率',
          value: '10',
          unit: '%',
          currency: 'CNY',
          groups: [],
          status: 'READY',
          reasons: [],
          sourceDatasets: ['expense', 'revenue_cost'],
          comparison: { status: 'NOT_REQUESTED' },
        },
        denominatorQuery: {
          companyIds: ['C001'],
          periodFrom: '2026-12',
          periodTo: '2026-12',
          filters: [],
          sort: [],
          page: 1,
          pageSize: 50,
          versionIds: ['v'],
          revenueSource: { metric: 'revenue', ruleVersionIds: ['rule'] },
        },
      }),
    ),
    http.post('*/api/datasets/revenue_cost/query', async ({ request }) => {
      requested.push((await request.json()) as DataQuery);
      return HttpResponse.json({
        items: [],
        page: 1,
        pageSize: 50,
        total: 0,
        columns: fields,
        totals: {},
        version: 'v',
        readiness: { status: 'NO_DATA' },
      });
    }),
    http.post('*/api/datasets/expense/query', () =>
      HttpResponse.json({
        items: [],
        page: 1,
        pageSize: 50,
        total: 0,
        columns: [],
        totals: {},
        version: 'none',
        readiness: { status: 'NO_DATA' },
      }),
    ),
  );
  renderApp(
    <Routes>
      <Route path="/expense" element={<FinancialModule module="expense" />} />
      <Route path="/revenue" element={<FinancialModule module="revenue" />} />
    </Routes>,
    testUser,
    '/expense',
  );
  await userEvent.click(await screen.findByRole('button', { name: '收入成本明细来源' }, { timeout: 5000 }));
  await waitFor(() =>
    expect(requested[0]).toMatchObject({
      versionIds: ['v'],
      revenueSource: { metric: 'revenue', ruleVersionIds: ['rule'] },
    }),
  );
  await userEvent.click(await screen.findByRole('button', { name: '返回原分析' }));
  expect(await screen.findByRole('button', { name: '收入成本明细来源' })).toBeInTheDocument();
});
