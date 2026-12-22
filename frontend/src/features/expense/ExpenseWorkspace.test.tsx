import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { renderApp } from '../../test/render';
import { ExpensePanel } from './ExpensePanel';
import { ExpenseWorkspace } from './ExpenseWorkspace';
import type { ExpenseRequest } from './expenseTypes';
vi.mock('@ant-design/plots', () => ({ Bar: () => null, Column: () => null, DualAxes: () => null }));
const requests: ExpenseRequest[] = [];
const server = setupServer(
  http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' })),
  http.post('*/api/analytics/expense/workspace', async ({ request }) => {
    const q = (await request.json()) as ExpenseRequest;
    requests.push(q);
    return HttpResponse.json({
      scope: {
        ...q.scope,
        periodFrom: q.scope.periodFrom || '2025-01',
        periodTo: q.scope.periodTo || '2025-12',
      },
      metricScope: { ...q.scope, periodFrom: '2025-12', periodTo: '2025-12' },
      metrics: [
        {
          key: '管理费用',
          label: '管理费用',
          value: '25',
          share: '25.0000',
          unit: '元',
          currency: 'CNY',
          status: 'READY',
          reasons: [],
          sourceQuery: { ...q.scope, versionIds: ['card-v1'] },
        },
      ],
      rate: {
        key: 'expenseRatio',
        label: '费用率',
        value: null,
        status: 'PENDING',
        reasons: ['缺少收入'],
        comparisons: { 'previous-period': { status: 'READY', change: '2.25' } },
        unit: '%',
      },
      rateSeries:
        q.view === 'overview'
          ? [{ dimension: '2025-11', currency: 'CNY', sourceUnit: '元', value: '18.62' }]
          : [],
      rateCoverageNotice: '费用和营业收入数据覆盖不同',
      payroll: [
        {
          companyName: '测试组织',
          companyId: 'A',
          period: '2025-11',
          amount: '101',
          currency: 'CNY',
          unit: '元',
          headcount: '3',
          perPerson: '33.67',
        },
      ],
      notes: [],
      sections: [
        {
          id: q.view === 'composition' ? '管理费用' : 'x',
          title: q.view === 'composition' ? '管理费用月度构成' : '费用图表',
          dimension:
            q.view === 'overview'
              ? 'accountLevel1'
              : q.view === 'composition'
                ? 'expenseAccountLevel2'
                : 'departmentName',
          query: {
            ...q.scope,
            versionIds: ['expense-v1'],
            filters: [
              ...q.scope.filters,
              {
                field: 'accountLevel1',
                operator: q.view === 'composition' ? 'eq' : 'in',
                value:
                  q.view === 'composition' ? '管理费用' : ['销售费用', '研发费用', '管理费用', '财务费用'],
              },
            ],
          },
          rows: [],
          monthly:
            q.view === 'overview' || q.view === 'composition'
              ? (q.view === 'composition' ? ['职工薪酬', '差旅费'] : ['管理费用', '销售费用']).map(
                  (dimension, i) => ({
                    dimension,
                    period: '2025-11',
                    currency: 'CNY',
                    unit: '元',
                    value: i ? '75' : '25',
                    share: i ? '75' : '25',
                    status: 'READY',
                    count: 1,
                  }),
                )
              : [],
          totals: [],
          comparisonQueries: {},
          truncated: false,
        },
      ],
    });
  }),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterAll(() => server.close());
afterEach(() => {
  requests.length = 0;
  server.resetHandlers();
});
it('returns to the overview when the selected expense card is clicked again', async () => {
  renderApp(
    <ExpenseWorkspace
      navigation={null}
      onStateChange={vi.fn()}
      onDrilldown={vi.fn()}
      onExitSnapshot={vi.fn()}
    />,
  );
  const card = await screen.findByRole('button', { name: '查看管理费用构成' });
  expect(screen.getByText('2.25 个百分点')).toBeVisible();
  await userEvent.click(card);
  expect(card).toHaveAttribute('aria-pressed', 'true');
  await userEvent.click(card);
  expect(card).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByRole('region', { name: '费用图表' })).toBeVisible();
});
it('opens composition in the same panel and restores the category and export scope after drilldown', async () => {
  const props = { navigation: null, onStateChange: vi.fn(), onDrilldown: vi.fn(), onExitSnapshot: vi.fn() };
  const first = renderApp(<ExpenseWorkspace {...props} />);
  expect(screen.queryAllByRole('tab')).toHaveLength(0);
  expect(await screen.findByText('费用和营业收入数据覆盖不同')).toBeVisible();
  await userEvent.click(await screen.findByRole('button', { name: '查看管理费用构成' }));
  await screen.findByRole('img', { name: /管理费用.*柱状图/ });
  expect(screen.queryByText('金额与占比')).toBeNull();
  const firstItem = screen.getByRole('button', { name: '只看职工薪酬' });
  const nextItem = screen.getByRole('button', { name: '只看差旅费' });
  await userEvent.click(firstItem);
  expect(nextItem).toHaveAttribute('aria-pressed', 'false');
  await userEvent.click(firstItem);
  expect(nextItem).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('2025-11')).toBeVisible();
  expect(screen.getByText('25.00%')).toBeVisible();
  expect(screen.queryByText('75.00%')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: '查看明细' }));
  expect(props.onDrilldown.mock.calls[0][0]).toMatchObject({
    periodFrom: '2025-11',
    periodTo: '2025-11',
    filters: expect.arrayContaining([{ field: 'accountLevel1', operator: 'eq', value: '管理费用' }]),
  });
  props.onDrilldown.mockClear();
  await userEvent.click(screen.getByText('热力表'));
  await screen.findByRole('region', { name: '管理费用月度构成' });
  expect(screen.queryByRole('region', { name: '费用图表' })).toBeNull();
  expect(requests.at(-1)?.scope).toMatchObject({
    periodFrom: '2025-01',
    periodTo: '2025-12',
    versionIds: ['expense-v1'],
  });
  await userEvent.click(screen.getByRole('button', { name: '数据明细' }));
  const [query, snapshot] = props.onDrilldown.mock.calls[0];
  expect(query.filters).toContainEqual({ field: 'accountLevel1', operator: 'eq', value: '管理费用' });
  first.unmount();
  renderApp(<ExpenseWorkspace {...props} initialState={snapshot} />);
  await screen.findByRole('region', { name: '管理费用月度构成' });
  await userEvent.click(screen.getByRole('button', { name: '返回费用总览' }));
  expect(await screen.findByRole('region', { name: '费用图表' })).toBeVisible();
});
it('labels category cards with their own period and share and opens their pinned source', async () => {
  const onSource = vi.fn();
  renderApp(
    <ExpenseWorkspace
      navigation={null}
      onStateChange={() => {}}
      onDrilldown={onSource}
      onExitSnapshot={() => {}}
    />,
  );
  expect(await screen.findByText('占比 25.00%')).toBeVisible();
  expect(screen.getAllByText('2025年12月')).toHaveLength(2);
  await userEvent.click(screen.getByRole('button', { name: '管理费用查看来源' }));
  expect(onSource.mock.calls[0][0].versionIds).toEqual(['card-v1']);
});
it('applies and resets department filters, changes analysis page, and refreshes after import invalidation', async () => {
  const onSource = vi.fn();
  const { client } = renderApp(
    <ExpenseWorkspace
      navigation={null}
      onStateChange={() => {}}
      onDrilldown={onSource}
      onExitSnapshot={() => {}}
    />,
  );
  await screen.findByRole('region', { name: '费用图表' });
  await userEvent.type(screen.getByLabelText('费用部门'), '总部');
  await userEvent.click(screen.getByRole('button', { name: /查\s*询/ }));
  await waitFor(() =>
    expect(requests.at(-1)?.scope.filters).toContainEqual({
      field: 'departmentName',
      operator: 'contains',
      value: '总部',
    }),
  );
  await userEvent.click(screen.getByRole('button', { name: '数据明细' }));
  expect(onSource.mock.calls[0][0].versionIds).toEqual(['expense-v1']);
  expect(onSource.mock.calls[0][0].filters).toContainEqual({
    field: 'departmentName',
    operator: 'contains',
    value: '总部',
  });
  await userEvent.click(screen.getByRole('button', { name: /重\s*置/ }));
  expect(screen.getByLabelText('费用部门')).toHaveValue('');
  await chooseTopic('成本费用专项', '职工薪酬', '按月明细构成');
  await waitFor(() => expect(requests.at(-1)?.view).toBe('special'));
  const count = requests.length;
  await client.invalidateQueries({ queryKey: ['analytics', 'expense'] });
  await waitFor(() => expect(requests.length).toBeGreaterThan(count));
});
it('migrates old chart/period workspace state while retaining the financial query', async () => {
  renderApp(
    <ExpenseWorkspace
      navigation={null}
      onStateChange={() => {}}
      onDrilldown={() => {}}
      onExitSnapshot={() => {}}
      initialState={{
        applied: {
          companyIds: ['C001'],
          periodFrom: '2025-12',
          periodTo: '2025-12',
          filters: [],
          sort: [],
          page: 1,
          pageSize: 50,
          metricIds: ['expense'],
          dimension: 'period',
          comparison: 'none',
        },
        mode: 'chart',
        chartMode: 'trend',
        activeMetric: 'expense',
      }}
    />,
  );
  await screen.findByRole('region', { name: '费用图表' });
  expect(requests.at(-1)).toMatchObject({
    view: 'overview',
    dimension: 'expenseAccountLevel3',
    specialty: '职工薪酬',
    scope: { companyIds: ['C001'], periodFrom: '2025-12' },
  });
});
it('offers expense composition directly in the analysis menu', async () => {
  renderApp(
    <ExpenseWorkspace
      navigation={null}
      onStateChange={vi.fn()}
      onDrilldown={vi.fn()}
      onExitSnapshot={vi.fn()}
    />,
  );
  await chooseTopic('期间费用', '费用构成');
  expect(await screen.findByRole('img', { name: /四项期间费用月度构成柱状图/ })).toBeVisible();
  expect(screen.getByText('费用率（右轴）')).toBeVisible();
  await userEvent.click(screen.getByLabelText('显示占比'));
  expect(screen.getByText('费用率（右轴）')).toBeVisible();
  await userEvent.click(screen.getByLabelText('显示占比'));
  expect(screen.getByLabelText('显示占比')).toBeChecked();
  await userEvent.click(screen.getByText('热力表'));
  const summary = await screen.findByRole('table', { name: '四项期间费用月度构成' });
  expect(summary).toHaveTextContent('管理费用');
  expect(summary).toHaveTextContent('销售费用');
  expect(summary).toHaveTextContent('18.62%');
  await chooseTopic('期间费用', '费用构成', '管理费用');
  expect(await screen.findByRole('region', { name: '管理费用月度构成' })).toBeVisible();
  expect(await screen.findByRole('img', { name: /管理费用.*柱状图/ })).toBeVisible();
  await userEvent.click(screen.getByText('热力表'));
  expect(screen.getByRole('table', { name: /管理费用月度构成/ })).toBeVisible();
  await userEvent.click(screen.getByText('柱状图'));
  expect(await screen.findByRole('img', { name: /管理费用.*柱状图/ })).toBeVisible();
  expect(screen.getByLabelText('显示占比')).toBeChecked();
  await userEvent.click(screen.getByLabelText('显示占比'));
  expect(screen.getByLabelText('显示占比')).not.toBeChecked();
  await userEvent.click(screen.getByLabelText('显示占比'));
  await userEvent.click(screen.getByText('热力表'));
  expect(screen.getByRole('table', { name: /管理费用月度构成/ })).toHaveTextContent('25.00%');
  await userEvent.type(screen.getByLabelText('费用部门'), '总部');
  expect(screen.getByText('筛选已修改，点击查询生效')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: /查\s*询/ }));
  expect(screen.queryByText('筛选已修改，点击查询生效')).toBeNull();
  await waitFor(() =>
    expect(requests.at(-1)).toMatchObject({
      view: 'composition',
      scope: { filters: [{ field: 'departmentName', operator: 'contains', value: '总部' }] },
    }),
  );
  await chooseTopic('期间费用', '费用总览');
  expect(await screen.findByRole('region', { name: '费用图表' })).toBeVisible();
});
async function chooseTopic(...path: string[]) {
  await userEvent.click(await screen.findByRole('combobox', { name: '分析主题' }));
  for (const label of path)
    await userEvent.click(await screen.findByText(label, { selector: '.ant-cascader-menu-item-content' }));
}
it('routes nested expense topics to their dimensions and cost filters', async () => {
  renderApp(
    <ExpenseWorkspace
      navigation={null}
      onStateChange={vi.fn()}
      onDrilldown={vi.fn()}
      onExitSnapshot={vi.fn()}
    />,
  );
  await chooseTopic('成本费用专项', '职工薪酬', '按月部门分布');
  await waitFor(() =>
    expect(requests.at(-1)).toMatchObject({
      view: 'special',
      specialty: '职工薪酬',
      dimension: 'departmentName',
    }),
  );
  expect(await screen.findByLabelText('部门层级')).toBeVisible();
  await chooseTopic('成本费用专项', '职工薪酬', '人效专项');
  expect(await screen.findByText('33.67')).toBeVisible();
  await chooseTopic('成本费用专项', '折旧摊销', '游戏项目摊销');
  await waitFor(() =>
    expect(requests.at(-1)).toMatchObject({ specialty: '游戏项目摊销', dimension: 'projectName' }),
  );
  await chooseTopic('固定与变动', '固定费用月度构成');
  await waitFor(() =>
    expect(requests.at(-1)).toMatchObject({
      view: 'behavior',
      dimension: 'expenseAccountLevel2',
      scope: { filters: [{ field: 'costBehavior', value: '固定成本' }] },
    }),
  );
  await chooseTopic('固定与变动', '变动费用月度构成');
  await waitFor(() =>
    expect(requests.at(-1)?.scope.filters).toContainEqual({
      field: 'costBehavior',
      operator: 'eq',
      value: '变动成本',
    }),
  );
});
it('lets salary analysis group departments by level, retaining the level through drilldown', async () => {
  const onDrilldown = vi.fn();
  const props = { navigation: null, onStateChange: vi.fn(), onDrilldown, onExitSnapshot: vi.fn() };
  const first = renderApp(<ExpenseWorkspace {...props} />);
  await chooseTopic('成本费用专项', '职工薪酬', '按月明细构成');
  expect(await screen.findByText('职工薪酬 · 期间费用')).toBeVisible();
  await userEvent.click(await screen.findByLabelText('费用聚合维度'));
  await userEvent.click(await screen.findByText('部门', { selector: '.ant-select-item-option-content' }));
  await userEvent.click(await screen.findByLabelText('部门层级'));
  await userEvent.click(await screen.findByText('二级部门'));
  await waitFor(() => expect(requests.at(-1)?.dimension).toBe('departmentLevel2'));
  await userEvent.click(await screen.findByRole('button', { name: '数据明细' }));
  first.unmount();
  requests.length = 0;
  renderApp(<ExpenseWorkspace {...props} initialState={onDrilldown.mock.calls[0][1]} />);
  expect(await screen.findByText('二级部门')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: /重\s*置/ }));
  expect(screen.queryByLabelText('部门层级')).toBeNull();
});
it('restores panel controls after drilldown and clears local filters on reset', async () => {
  const onDrilldown = vi.fn();
  const props = { navigation: null, onStateChange: vi.fn(), onDrilldown, onExitSnapshot: vi.fn() };
  const first = renderApp(<ExpenseWorkspace {...props} />);
  await chooseTopic('固定与变动', '成本性态分布');
  await waitFor(() => {
    expect(requests).toContainEqual(expect.objectContaining({ view: 'behavior', dimension: 'costBehavior' }));
    expect(
      requests.some((q) => q.view === 'special' && q.scope.filters.some((f) => f.field === 'costBehavior')),
    ).toBe(false);
  });
  expect(screen.getByRole('combobox', { name: '费用金额排序' }).closest('.table-toolbar')).toBeTruthy();
  expect(screen.getByRole('checkbox', { name: '显示百分比' })).toBeChecked();
  expect(requests.at(-1)?.scope.filters).toContainEqual({
    field: 'costBehavior',
    operator: 'in',
    value: ['固定成本', '变动成本'],
  });
  await userEvent.click(await screen.findByText('月度构成'));
  await screen.findByText('全部性态 · 期间费用');
  expect(requests.at(-1)?.scope.filters).toEqual([]);
  expect(screen.queryByLabelText('费用图表对比期间')).toBeNull();
  await userEvent.click(screen.getByText('分组对比'));
  await userEvent.click(await screen.findByLabelText('费用图表成本性态'));
  await userEvent.click(await screen.findByText('混合成本'));
  await screen.findByText('混合成本 · 期间费用');
  await userEvent.click(screen.getByLabelText('费用图表对比期间'));
  await userEvent.click(await screen.findByText('上年同期'));
  await userEvent.click(screen.getByRole('checkbox', { name: '显示数字' }));
  await userEvent.click(screen.getByRole('button', { name: '数据明细' }));
  const [query, snapshot] = onDrilldown.mock.calls[0];
  const filter = { field: 'costBehavior', operator: 'eq', value: '混合成本' };
  expect(query.filters).toContainEqual(filter);
  expect(snapshot.applied.filters).toEqual([]);
  first.unmount();
  requests.length = 0;
  renderApp(<ExpenseWorkspace {...props} initialState={snapshot} />);
  await screen.findByRole('region', { name: '费用图表' });
  await waitFor(() => expect(requests.at(-1)?.scope.filters).toContainEqual(filter));
  expect(screen.getByText('上年同期')).toBeVisible();
  expect(screen.getByRole('checkbox', { name: '显示数字' })).toBeChecked();
  await userEvent.click(screen.getByRole('button', { name: /重\s*置/ }));
  await userEvent.click(await screen.findByRole('button', { name: '数据明细' }));
  expect(onDrilldown.mock.calls[1][0].filters).not.toContainEqual(filter);
});

it('drops the previous specialty chart dates when selecting a new topic', async () => {
  const onStateChange = vi.fn();
  renderApp(
    <ExpenseWorkspace
      navigation={null}
      onStateChange={onStateChange}
      onDrilldown={vi.fn()}
      onExitSnapshot={vi.fn()}
      initialState={{
        applied: {
          companyIds: [],
          periodFrom: '2025-01',
          periodTo: '2025-12',
          filters: [],
          sort: [],
          page: 1,
          pageSize: 50,
          metricIds: ['expense'],
          dimension: 'departmentName',
          comparison: 'none',
        },
        mode: 'special',
        chartMode: 'expense',
        activeMetric: '职工薪酬',
        expensePanels: { special: { period: ['2025-01', '2025-03'], monthly: true } },
      }}
    />,
  );
  await chooseTopic('成本费用专项', '外包服务费', '按月供应商分布');
  await waitFor(() => expect(requests.at(-1)?.specialty).toBe('外包服务费'));
  expect(onStateChange.mock.lastCall?.[0].expensePanels.special.period).toBeUndefined();
  expect(onStateChange.mock.lastCall?.[0].applied.periodTo).toBe('2025-12');
  await userEvent.click(screen.getByRole('button', { name: /重\s*置/ }));
  await waitFor(() => expect(onStateChange.mock.lastCall?.[0].mode).toBe('overview'));
  expect(screen.queryByLabelText('费用聚合维度')).toBeNull();
  expect(onStateChange.mock.lastCall?.[0].expensePanels).toEqual({});
});

it('breaks a single month into category columns and drills into the matching account scope', async () => {
  const scope = {
    periodFrom: '2025-11',
    periodTo: '2025-11',
    filters: [],
    sort: [],
    companyIds: ['A'],
    page: 1,
    pageSize: 50,
  };
  const drill = vi.fn();
  const panel = (compositionBars: boolean, category = '四项期间费用') => (
    <ExpensePanel
      category={category}
      controls={{ composition: true, compositionBars }}
      request={{ scope, view: 'overview', dimension: 'accountLevel1', specialty: '', order: 'none' }}
      section={{
        id: 'x',
        title: '费用',
        dimension: 'accountLevel1',
        query: scope,
        rows: [],
        monthly: [],
        totals: [],
        comparisonQueries: {},
        truncated: false,
      }}
      onControls={vi.fn()}
      onOverview={vi.fn()}
      onSource={drill}
      rateSeries={[]}
    />
  );
  const mounted = renderApp(panel(false));
  expect(await screen.findByRole('columnheader', { name: '管理费用' })).toBeVisible();
  expect(screen.getByRole('columnheader', { name: '二级科目' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: /管理费用.*差旅费.*75.00 元/ }));
  expect(drill).toHaveBeenCalledWith(
    expect.objectContaining({
      companyIds: ['A'],
      periodFrom: '2025-11',
      filters: expect.arrayContaining([
        expect.objectContaining({ field: 'accountLevel1', value: '管理费用' }),
        expect.objectContaining({ field: 'expenseAccountLevel2', value: '差旅费' }),
      ]),
    }),
  );
  mounted.unmount();
  const summary = renderApp(panel(true));
  expect(await screen.findByRole('img', { name: /二级科目.*构成图/ })).toBeVisible();
  expect(screen.getByText('构成图')).toBeVisible();
  expect(screen.queryByText('柱状图')).toBeNull();
  summary.unmount();
  renderApp(panel(true, '管理费用'));
  expect(await screen.findByRole('img', { name: /管理费用.*构成图/ })).toBeVisible();
  expect(screen.getByRole('cell', { name: '差旅费' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: /差旅费.*75.00 元.*75.00%/ }));
  expect(drill).toHaveBeenCalledTimes(2);
});

it('queries project amounts for single month intangible amortization', async () => {
  const scope = {
    companyIds: ['A'],
    filters: [],
    sort: [],
    page: 1,
    pageSize: 50,
    periodFrom: '2025-11',
    periodTo: '2025-11',
  };
  renderApp(
    <ExpensePanel
      controls={{ monthly: true }}
      request={{
        scope,
        view: 'special',
        dimension: 'expenseAccountLevel3',
        specialty: '无形资产摊销费',
        order: 'none',
      }}
      section={{
        id: 'special',
        title: '无形资产摊销费',
        dimension: 'expenseAccountLevel3',
        query: scope,
        rows: [],
        monthly: [],
        totals: [],
        comparisonQueries: {},
        truncated: false,
      }}
      onControls={vi.fn()}
      onOverview={vi.fn()}
      onSource={vi.fn()}
      rateSeries={[]}
    />,
  );
  await waitFor(() =>
    expect(requests.at(-1)).toMatchObject({
      specialty: '游戏项目摊销',
      dimension: 'projectName',
      scope: { periodFrom: '2025-11', periodTo: '2025-11' },
    }),
  );
});
