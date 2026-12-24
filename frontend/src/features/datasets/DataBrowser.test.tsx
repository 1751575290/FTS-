import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { DataBrowser } from './DataBrowser';
import { renderApp } from '../../test/render';
import { clearCsrf } from '../../api/client';
import type { DataQuery } from '../../api/types';
const server = setupServer(
  http.get('*/api/imports', () => HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 50 })),
  http.get('http://localhost:3000/api/auth/csrf', () =>
    HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' }),
  ),
  http.get('http://localhost:3000/api/views', () =>
    HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 50 }),
  ),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  server.resetHandlers();
  clearCsrf();
});
afterAll(() => server.close());
it('uses the module title consistently on the expense detail tab', async () => {
  server.use(
    http.post('*/api/datasets/expense/query', () =>
      HttpResponse.json({
        items: [],
        total: 0,
        page: 1,
        pageSize: 50,
        columns: [],
        totals: {},
        version: 'fingerprint',
        versionIds: [],
      }),
    ),
  );
  renderApp(<DataBrowser datasetId="expense" module="expense" title="费用明细" fields={[]} />);
  expect(await screen.findByRole('heading', { name: '费用管理' })).toBeInTheDocument();
});

it.each([{ versionIds: ['displayed-version'] }, { versionIds: [] }])(
  'pins the displayed version selection (%j) when exporting live rows',
  async ({ versionIds }) => {
    let exported: unknown;
    server.use(
      http.post('*/api/datasets/expense/query', () =>
        HttpResponse.json({
          items: [],
          total: 0,
          page: 1,
          pageSize: 50,
          columns: [],
          totals: {},
          version: 'fingerprint',
          versionIds,
        }),
      ),
      http.post('*/api/exports', async ({ request }) => {
        exported = await request.json();
        return HttpResponse.json({ id: 'pinned', status: 'READY' });
      }),
      http.get('*/api/exports/pinned', () =>
        HttpResponse.json({ id: 'pinned', status: 'READY', dataset: 'expense', totalRows: 0 }),
      ),
    );
    renderApp(
      <DataBrowser
        datasetId="expense"
        fields={[]}
        initialQuery={{ companyIds: ['A'], periodFrom: '2025-12' }}
      />,
    );
    const submit = screen.getByRole('button', { name: /导出明细/ });
    await waitFor(() => expect(submit).toBeEnabled());
    await userEvent.click(submit);
    await waitFor(() =>
      expect(exported).toMatchObject({
        dataset: 'expense',
        query: { companyIds: ['A'], periodFrom: '2025-12', versionIds },
      }),
    );
  },
);

it('keeps source rules and renders signed gross contributions alongside unmodified row amounts', async () => {
  const revenueSource = { metric: 'grossProfit', ruleVersionIds: ['classification', 'cost-source'] };
  let applied: unknown;
  const fields = [{ key: 'amount', label: '报表金额', type: 'decimal' }];
  server.use(
    http.post('*/api/datasets/revenue_cost/query', async ({ request }) => {
      applied = await request.json();
      return HttpResponse.json({
        items: [
          {
            id: 'c',
            batchId: 'b',
            sheet: '数据',
            row: 4,
            values: { amount: '180', sourceKind: '营业成本', metricContribution: '-180' },
          },
        ],
        total: 3,
        page: 1,
        pageSize: 50,
        columns: fields,
        totals: { metricContribution: '120', revenue: '300', cost: '180', grossMargin: '40' },
        totalsByCurrency: [
          {
            kind: 'REPORTING',
            currency: 'CNY',
            unit: '元',
            totals: { metricContribution: '120', revenue: '300', cost: '180', grossMargin: '40' },
          },
        ],
        versionIds: ['data'],
        version: 'fingerprint',
      });
    }),
  );
  const query = { companyIds: ['A'], versionIds: ['data'], revenueSource };
  renderApp(<DataBrowser datasetId="revenue_cost" module="revenue" fields={fields} initialQuery={query} />);
  await screen.findByText('180.00');
  expect(applied).toMatchObject(query);
  expect(screen.getByText('-180.00')).toBeInTheDocument();
  expect(screen.getByText('营业成本')).toBeInTheDocument();
  expect(screen.getByRole('columnheader', { name: '毛利贡献' })).toBeInTheDocument();
  expect(screen.getByText('120.00')).toBeInTheDocument();
  expect(screen.getByText('毛利率 40.00%')).toBeInTheDocument();
});
it('opens investment projects in same-page tabs, distinguishes missing reports from zero and preserves detail scope', async () => {
  const queries: DataQuery[] = [];
  const fields = [
    { key: 'investeeName', label: '被投企业', type: 'string' },
    { key: 'carryingValue', label: '账面价值', type: 'decimal' },
    { key: 'financial1Revenue', label: '第一期间营业收入', type: 'decimal' },
  ];
  server.use(
    http.post('*/api/datasets/investment_position/query', async ({ request }) => {
      queries.push((await request.json()) as DataQuery);
      return HttpResponse.json({
        items: ['甲', '乙'].map((name, i) => ({
          id: `project-${i}`,
          batchId: 'b',
          sheet: '数据',
          row: i + 2,
          values: { investeeName: `合成项目${name}`, carryingValue: '10.01' },
        })),
        total: 2,
        page: 1,
        pageSize: 50,
        columns: fields,
        totals: {},
        version: 'pinned',
        readiness: { status: 'READY' },
      });
    }),
    http.get('*/api/datasets/investment_position/rows/:id/lineage', ({ params }) =>
      HttpResponse.json({
        batchId: 'b',
        normalizedValues: {
          investeeName: params.id === 'project-0' ? '合成项目甲' : '合成项目乙',
          carryingValue: '9007199254740993.01',
          financial1Revenue: params.id === 'project-0' ? null : '0',
        },
      }),
    ),
  );
  renderApp(
    <DataBrowser
      datasetId="investment_position"
      module="investment"
      fields={fields}
      initialQuery={{ companyIds: ['C001'], versionIds: ['fixed-source'] }}
    />,
  );
  await screen.findByText('合成项目甲');
  await userEvent.click(screen.getAllByRole('button', { name: '项目详情' })[0]);
  const panel = await screen.findByRole('region', { name: '投资项目详情' });
  expect(await within(panel).findByText('未提供')).toBeInTheDocument();
  expect(within(panel).getByText('9,007,199,254,740,993.01')).toBeInTheDocument();
  await userEvent.click(screen.getAllByRole('button', { name: '项目详情' })[1]);
  expect(await within(panel).findByText('0.00')).toBeInTheDocument();
  expect(within(panel).getAllByRole('tab')).toHaveLength(2);
  await userEvent.click(within(panel).getByRole('tab', { name: /合成项目甲/ }));
  expect(await within(panel).findByText('未提供')).toBeInTheDocument();
  expect(queries).toHaveLength(1);
  expect(queries[0]).toMatchObject({ companyIds: ['C001'], versionIds: ['fixed-source'] });
});

it.each([{ versionIds: [] }, { releaseId: 'R1', versionIds: ['pinned-subset'] }])(
  'restores saved version constraints without widening row or export requests: %j',
  async (scope) => {
    const query = { companyIds: ['C001'], filters: [], sort: [], page: 1, pageSize: 50, ...scope };
    const saved = {
      id: 'scope-view',
      name: '固定范围视图',
      module: 'expense',
      version: 1,
      configuration: { dataset: 'expense', query, columns: [] },
    };
    const queries: DataQuery[] = [];
    let exported: unknown;
    server.use(
      http.get('*/api/views', () => HttpResponse.json({ items: [saved], total: 1, page: 1, pageSize: 50 })),
      http.get('*/api/views/scope-view', () => HttpResponse.json(saved)),
      http.post('*/api/datasets/expense/query', async ({ request }) => {
        queries.push((await request.json()) as DataQuery);
        return HttpResponse.json({
          items: [],
          total: 0,
          page: 1,
          pageSize: 50,
          columns: [],
          totals: {},
          version: 'scope',
          readiness: { status: 'READY' },
        });
      }),
      http.post('*/api/exports', async ({ request }) => {
        exported = await request.json();
        return HttpResponse.json({ id: 'scope-export', status: 'READY' });
      }),
      http.get('*/api/exports/scope-export', () =>
        HttpResponse.json({
          id: 'scope-export',
          dataset: 'expense',
          status: 'READY',
          totalRows: 0,
          progress: 100,
          canDownload: false,
        }),
      ),
    );
    renderApp(<DataBrowser datasetId="expense" module="expense" fields={[]} />);
    await waitFor(() => expect(queries).toHaveLength(1));
    await userEvent.click(screen.getByRole('combobox', { name: '个人视图' }));
    await userEvent.click(
      await screen.findByText('固定范围视图', { selector: '.ant-select-item-option-content' }),
    );
    await waitFor(() => expect(queries.at(-1)).toEqual(query));
    await userEvent.click(screen.getByRole('button', { name: /导出明细/ }));
    await waitFor(() => expect(exported).toEqual({ dataset: 'expense', query }));
  },
);
it('waits for Query, keeps the latest server result, and opens actual row lineage', async () => {
  server.use(
    http.post('http://localhost:3000/api/datasets/expense/query', async ({ request }) => {
      const body = (await request.json()) as { filters: { value: string }[] };
      const term = body.filters[0]?.value || '原始';
      if (term === '旧请求') await delay(250);
      return HttpResponse.json({
        items: [
          {
            id: term,
            batchId: 'batch-test',
            sheet: '费用',
            row: 2,
            values: { accountName: term, amount: '9007199254740993.01' },
          },
        ],
        total: 1,
        page: 1,
        pageSize: 50,
        columns: [
          { key: 'accountName', label: '科目名称', type: 'string' },
          { key: 'amount', label: '金额', type: 'decimal' },
        ],
        totals: { amount: '9007199254740993.01' },
        version: 'v1',
        readiness: { status: 'READY' },
      });
    }),
    http.get('http://localhost:3000/api/datasets/expense/rows/%E6%96%B0%E8%AF%B7%E6%B1%82/lineage', () =>
      HttpResponse.json({
        batchId: 'batch-test',
        filename: 'synthetic.xlsx',
        sheet: '费用',
        row: 2,
        originalValues: { amount: '0001.20' },
        normalizedValues: { amount: '1.20' },
        rules: ['rule-v1'],
        cellEvidence: { D2: { type: 'FORMULA', formula: 'SUM(B2:C2)', cachedValue: '1.20', column: 4 } },
      }),
    ),
  );
  renderApp(
    <DataBrowser
      datasetId="expense"
      title="费用明细"
      fields={[
        { key: 'accountName', label: '科目名称', type: 'string' },
        { key: 'amount', label: '金额', type: 'decimal' },
      ]}
    />,
  );
  const user = userEvent.setup();
  expect(await screen.findByText('原始')).toBeInTheDocument();
  await user.type(screen.getByLabelText('关键词'), '旧请求');
  expect(screen.getByText('原始')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '查询' }));
  await user.clear(screen.getByLabelText('关键词'));
  await user.type(screen.getByLabelText('关键词'), '新请求');
  await user.click(screen.getByRole('button', { name: '查询' }));
  expect(await screen.findByText('新请求', { selector: 'td' })).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText('旧请求', { selector: 'td' })).not.toBeInTheDocument());
  expect(screen.getAllByText('9,007,199,254,740,993.01').length).toBeGreaterThan(0);
  await user.click(screen.getByRole('button', { name: '查看来源' }));
  expect(await screen.findByText('synthetic.xlsx')).toBeInTheDocument();
  expect(screen.getByText('0001.20')).toBeInTheDocument();
  expect(screen.getByText('1.20')).toBeInTheDocument();
  expect(screen.getByText(/SUM\(B2:C2\)/)).toBeInTheDocument();
});
it('keeps reporting and original currencies in distinct server total groups', async () => {
  server.use(
    http.post('http://localhost:3000/api/datasets/expense/query', () =>
      HttpResponse.json({
        items: [],
        total: 0,
        page: 1,
        pageSize: 50,
        columns: [{ key: 'amount', label: '报表金额', type: 'decimal' }],
        totals: { amount: null },
        totalsByCurrency: [
          { currency: 'CNY', unit: '元', kind: 'REPORTING', totals: { amount: '100.10' } },
          { currency: 'USD', unit: '元', kind: 'REPORTING', totals: { amount: '200.20' } },
          { currency: 'HKD', unit: '元', kind: 'ORIGINAL', totals: { originalAmount: '300.30' } },
        ],
        version: 'v1',
        readiness: { status: 'MIXED_CURRENCY', message: '不同报表币种分别展示' },
      }),
    ),
  );
  renderApp(
    <DataBrowser datasetId="expense" fields={[{ key: 'amount', label: '报表金额', type: 'decimal' }]} />,
  );
  await userEvent.click(await screen.findByRole('button', { name: '筛选合计' }));
  expect(await screen.findByText('CNY · 元 · 报表金额')).toBeInTheDocument();
  expect(screen.getByText('USD · 元 · 报表金额')).toBeInTheDocument();
  expect(screen.getByText('HKD · 元 · 原币金额')).toBeInTheDocument();
  expect(screen.getByText('100.10')).toBeInTheDocument();
  expect(screen.getByText('200.20')).toBeInTheDocument();
  expect(screen.queryByText('300.30', { selector: '.metric-value' })).not.toBeInTheDocument();
});
it('shows individual records with continuous row numbers across server pages', async () => {
  const requests: DataQuery[] = [];
  server.use(
    http.post('*/api/datasets/expense/query', async ({ request }) => {
      const query = (await request.json()) as DataQuery;
      requests.push(query);
      const start = query.page === 2 ? 51 : 1;
      return HttpResponse.json({
        items: Array.from({ length: query.page === 2 ? 2 : 50 }, (_, index) => ({
          id: `record-${start + index}`,
          batchId: 'batch-52',
          sheet: '费用',
          row: start + index + 1,
          values: { accountName: `逐条记录-${start + index}`, amount: '12.34' },
        })),
        total: 52,
        page: query.page,
        pageSize: 50,
        columns: [
          { key: 'accountName', label: '科目名称', type: 'string' },
          { key: 'amount', label: '金额', type: 'decimal' },
        ],
        totals: { amount: '641.68' },
        totalsByCurrency: [{ currency: 'CNY', unit: '元', kind: 'REPORTING', totals: { amount: '641.68' } }],
        version: 'v1',
        readiness: { status: 'READY' },
      });
    }),
  );
  renderApp(
    <DataBrowser datasetId="expense" fields={[{ key: 'accountName', label: '科目名称', type: 'string' }]} />,
  );
  const firstRow = await screen.findByRole('row', { name: /逐条记录-1\s/ });
  expect(within(firstRow).getByRole('cell', { name: '1' })).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: '查看来源' })).toHaveLength(50);
  expect(screen.queryByText('CNY · 元 · 报表金额')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Next Page' }));
  const nextRow = await screen.findByRole('row', { name: /逐条记录-51\s/ });
  expect(within(nextRow).getByRole('cell', { name: '51' })).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: '查看来源' })).toHaveLength(2);
  expect(requests.at(-1)).toMatchObject({ page: 2, pageSize: 50 });
  expect(screen.queryByText('逐条记录-1')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '筛选合计' }));
  const totals = await screen.findByRole('dialog');
  expect(within(totals).getByText('完整筛选范围合计')).toBeInTheDocument();
  expect(within(totals).getByText('641.68')).toBeInTheDocument();
});
it('offers a deliberate reload after token recovery without reporting a company permission denial', async () => {
  let rotated = false;
  server.use(
    http.get('http://localhost:3000/api/auth/csrf', () =>
      HttpResponse.json({ token: rotated ? 'fresh-token' : 'old-token', headerName: 'X-CSRF-TOKEN' }),
    ),
    http.get('http://localhost:3000/api/auth/me', () => HttpResponse.json({ id: 'user-test' })),
    http.post('http://localhost:3000/api/datasets/expense/query', ({ request }) => {
      if (rotated && request.headers.get('X-CSRF-TOKEN') !== 'fresh-token')
        return HttpResponse.json(
          { status: 403, code: 'CSRF_INVALID', title: '安全令牌已过期' },
          { status: 403 },
        );
      return HttpResponse.json({
        items: [
          {
            id: 'row-test',
            batchId: 'batch-test',
            sheet: '数据',
            row: 2,
            values: { accountName: rotated ? '令牌恢复后的记录' : '原令牌记录' },
          },
        ],
        total: 1,
        page: 1,
        pageSize: 50,
        columns: [{ key: 'accountName', label: '科目名称', type: 'string' }],
        totals: {},
        version: 'v1',
        readiness: { status: 'READY' },
      });
    }),
  );
  renderApp(
    <DataBrowser datasetId="expense" fields={[{ key: 'accountName', label: '科目名称', type: 'string' }]} />,
  );
  await screen.findByText('原令牌记录');
  rotated = true;
  await userEvent.click(screen.getByRole('button', { name: /刷新数据/ }));
  await screen.findByText('安全令牌已过期');
  expect(screen.queryByText('当前账号无权访问此范围')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '重新加载' }));
  expect(await screen.findByText('令牌恢复后的记录')).toBeInTheDocument();
});
