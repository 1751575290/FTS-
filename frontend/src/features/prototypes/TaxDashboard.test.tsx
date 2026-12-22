import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import { TaxWorkspace } from './TaxWorkspace';
import type { DataQuery } from '../../api/types';
import { TaxCharts } from './TaxCharts';
import { taxReports } from './taxReports';
import { useNavigate } from 'react-router-dom';
import { moduleDetailDestination } from '../imports/moduleImportNavigation';
import { renderApp, testUser } from '../../test/render';
import { plots, clickPlot } from '../../test/plotHarness';
vi.mock('@ant-design/plots', async () => {
  const { PlotHarness } = await import('../../test/plotHarness');
  return { Bar: PlotHarness, Column: PlotHarness, Pie: PlotHarness };
});
const user = { ...testUser, roles: ['VIEWER'], modules: ['tax'] };
let requests: unknown[] = [];
const server = setupServer(
  http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' })),
  http.post('*/api/tax/tax_observation/query', async ({ request }) => {
    requests.push(await request.json());
    return HttpResponse.json({
      items: [],
      chartRows: [],
      total: 0,
      page: 1,
      pageSize: 20,
      versionIds: [],
      chartTruncated: false,
    });
  }),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterAll(() => server.close());
afterEach(() => server.resetHandlers());

it('renders the four tax dashboards with explicitly synthetic charts and clickable source details', async () => {
  renderApp(<TaxWorkspace />, user, '/tax?dataMode=demo');
  expect(await screen.findByText('演示数据 · 非真实财务结果')).toBeInTheDocument();
  for (const section of ['缴税分析', '发票额度监控', '税负监控', '税务风险']) {
    await userEvent.click(screen.getByRole('tab', { name: section }));
    await waitFor(() => expect(plots.size).toBeGreaterThan(0));
    const chart = [...plots.keys()][0];
    expect(plots.get(chart)!.config.data.length).toBeGreaterThan(0);
    clickPlot(chart, 0);
    expect(within(await screen.findByRole('dialog')).getByText('演示来源明细')).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  }
}, 15000);

it('filters and exports one tax chart with its pinned source scope without changing the detail table', async () => {
  const rows = ['inflow', 'outflow', 'accrued'].map((metric, i) => ({
    id: metric,
    batchId: 'b',
    sheet: '数据',
    row: i + 2,
    values: {
      companyId: 'C001',
      companyName: '合成公司',
      period: '2025-12',
      report: 'payments',
      metric,
      category: '合成地区',
      value: String(100 + i),
      unit: '元',
      currency: 'CNY',
      sourcePeriod: '2025-12',
      basis: '合成口径',
    },
  }));
  const localQueries: DataQuery[] = [];
  let exported: unknown;
  server.use(
    http.post('*/api/tax/tax_observation/query', async ({ request }) => {
      const q = (await request.json()) as DataQuery;
      localQueries.push(q);
      const metric = q.filters.find((f) => f.field === 'metric' && f.operator === 'eq')?.value;
      const selected = [
        ...(metric ? rows.filter((row) => row.values.metric === metric) : rows),
        { ...rows[1], id: 'missing-value', values: { ...rows[1].values, value: null, category: '待补数' } },
      ];
      return HttpResponse.json({
        items: selected,
        chartRows: selected,
        total: selected.length,
        page: 1,
        pageSize: 20,
        chartTruncated: false,
        versionIds: ['tax-fixed'],
      });
    }),
    http.post('*/api/exports', async ({ request }) => {
      exported = await request.json();
      return HttpResponse.json({ id: 'panel-job', status: 'FAILED', error: '合成测试任务' });
    }),
    http.get('*/api/exports/panel-job', () =>
      HttpResponse.json({ id: 'panel-job', status: 'FAILED', error: '合成测试任务' }),
    ),
  );
  renderApp(<TaxWorkspace />, { ...testUser, modules: ['tax'] }, '/tax?dataMode=actual');
  const chart = await screen.findByRole('region', { name: '流入 / 流出 · 对比' });
  const table = screen.getByRole('table', { name: '税务数据明细' });
  await userEvent.click(within(chart).getByRole('combobox', { name: '图表指标' }));
  await userEvent.click(screen.getByText('税金流出', { selector: '.ant-select-item-option-content' }));
  await waitFor(() =>
    expect(localQueries.at(-1)).toMatchObject({
      versionIds: ['tax-fixed'],
      filters: expect.arrayContaining([
        { field: 'metric', operator: 'eq', value: 'outflow' },
        { field: 'basis', operator: 'eq', value: '合成口径' },
      ]),
    }),
  );
  expect(within(table).getByText('100.00')).toBeInTheDocument();
  await waitFor(() => expect(within(chart).getByRole('button', { name: '导出当前图表来源' })).toBeEnabled());
  expect(
    [...plots.values()].flatMap((plot) => plot.config.data).some((datum) => datum.label?.includes('待补数')),
  ).toBe(false);
  await userEvent.click(within(chart).getByRole('button', { name: '导出当前图表来源' }));
  await waitFor(() =>
    expect(exported).toMatchObject({
      dataset: 'tax_observation',
      query: {
        versionIds: ['tax-fixed'],
        filters: expect.arrayContaining([{ field: 'metric', operator: 'eq', value: 'outflow' }]),
      },
    }),
  );
});

it('opens the tax template from its page and uploads inside the combined transfer dialog', async () => {
  const template = {
    id: 'tax_case-v1',
    name: '税务事项与里程碑',
    module: 'tax',
    dataset: 'tax_case',
    version: 1,
    status: 'ACTIVE',
    fields: [],
    partitionFields: ['companyId', 'period'],
  };
  let uploaded = '';
  server.use(
    http.get('*/api/templates', () => HttpResponse.json([template])),
    http.get('*/api/templates/tax_case-v1', () => HttpResponse.json(template)),
    http.get('*/api/imports/tax-batch', () =>
      HttpResponse.json({
        id: 'tax-batch',
        filename: 'tax.xlsx',
        templateId: 'tax_case-v1',
        templateVersion: 1,
        module: 'tax',
        dataset: 'tax_case',
        status: 'QUEUED',
        stage: 'QUEUED',
        progress: 0,
        totalRows: 0,
        validRows: 0,
        errorRows: 0,
        warningRows: 0,
        partitions: [],
      }),
    ),
    http.post('*/api/imports', async ({ request }) => {
      const body = await request.formData();
      uploaded = String(body.get('templateId'));
      return HttpResponse.json({ id: 'tax-batch', status: 'QUEUED' }, { status: 202 });
    }),
  );
  renderApp(<TaxWorkspace />, { ...testUser, modules: ['tax', 'imports'] }, '/tax?dataMode=demo');
  await waitFor(() => expect(screen.getByRole('button', { name: '导入数据' })).toBeEnabled());
  await userEvent.click(screen.getByRole('button', { name: '导入数据' }));
  const dialog = within(await screen.findByRole('dialog'));
  const file = await dialog.findByLabelText('选择 Excel 文件');
  await waitFor(() => expect(file).not.toBeDisabled());
  await userEvent.upload(
    file,
    new File(['synthetic'], 'tax.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  );
  await userEvent.click(dialog.getByRole('button', { name: '上传并导入' }));
  expect(await dialog.findByText('tax.xlsx')).toBeInTheDocument();
  expect(dialog.getByText('排队中')).toBeInTheDocument();
  expect(uploaded).toBe('tax_case-v1');
}, 15000);

it('uses separate company/month filters and never falls back to demo for empty actual data', async () => {
  requests = [];
  renderApp(<TaxWorkspace />, user, '/tax?dataMode=demo');
  await userEvent.click(screen.getByText('已导入数据'));
  expect(await screen.findByText('当前范围暂无已导入税务数据')).toBeInTheDocument();
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.at(-1)).toMatchObject({
    companyIds: [],
    filters: [{ field: 'report', operator: 'eq', value: 'payments' }],
  });
  expect(requests.at(-1)).not.toHaveProperty('periodFrom');
  expect(requests.at(-1)).not.toHaveProperty('periodTo');
  expect(screen.getByLabelText('税务报告期间')).toHaveValue('');
  expect(screen.queryByText('演示数据 · 非真实财务结果')).not.toBeInTheDocument();
  expect(screen.queryAllByRole('img', { name: /税务图表/ })).toHaveLength(0);
});

it.each([
  { dataset: 'tax_case', pin: { releaseId: 'released-month' } },
  { dataset: 'tax_observation', pin: { versionIds: ['checked-version'] } },
])(
  'opens legacy $dataset links at their fixed month and versions without a report filter',
  async ({ dataset, pin }) => {
    const query = {
      companyIds: ['C001'],
      periodFrom: '2026-04',
      periodTo: '2026-04',
      filters: [],
      sort: [],
      page: 1,
      pageSize: 50,
      ...pin,
    };
    const params = new URLSearchParams({ tab: 'data', dataset, query: JSON.stringify(query) });
    const seen: DataQuery[] = [];
    server.use(
      http.post(`*/api/tax/${dataset}/query`, async ({ request }) => {
        seen.push((await request.json()) as DataQuery);
        return HttpResponse.json({
          items: [],
          chartRows: [],
          total: 0,
          page: 1,
          pageSize: 50,
          versionIds: ['checked-version'],
          chartTruncated: false,
        });
      }),
    );
    renderApp(<TaxWorkspace />, user, `/tax?${params}`);
    expect(await screen.findByText('当前范围暂无已导入税务数据')).toBeInTheDocument();
    expect(seen).toEqual([expect.objectContaining(query)]);
    expect(screen.queryByText('演示数据 · 非真实财务结果')).not.toBeInTheDocument();
    expect(screen.getByText(/2026-04/)).toBeInTheDocument();
  },
);

it('does not widen an invalid tax snapshot to demo or all current data', async () => {
  requests = [];
  renderApp(<TaxWorkspace />, user, '/tax?dataset=tax_observation&tab=data&query=%7B');
  expect(await screen.findByText(/核对链接无效/)).toBeInTheDocument();
  expect(screen.queryByText('演示数据 · 非真实财务结果')).not.toBeInTheDocument();
  expect(requests).toHaveLength(0);
});

it('shows searchable demo records and real milestones instead of an empty placeholder', async () => {
  renderApp(<TaxWorkspace />, user, '/tax?section=risk&tab=timeline');
  expect((await screen.findAllByText('资料补齐')).length).toBeGreaterThan(0);
  expect(screen.getAllByText('演示税务组').length).toBeGreaterThan(0);
  await userEvent.type(screen.getByRole('searchbox', { name: '查询税务数据' }), '研发{Enter}');
  expect(screen.queryByText('发票资料核对')).not.toBeInTheDocument();
  expect(screen.getAllByText('研发优惠资料复核').length).toBeGreaterThan(0);
});

it.each(taxReports.map((report) => report.key))('provides populated chart series for %s', async (report) => {
  renderApp(<TaxWorkspace />, user, `/tax?report=${report}`);
  await waitFor(() => expect(plots.size).toBeGreaterThan(0));
  for (const plot of plots.values()) expect(plot.config.data.length).toBeGreaterThan(0);
  if (report === 'payments') {
    const data = [...plots.values()][0].config.data;
    expect(data.some((row: { value: number }) => row.value === -320)).toBe(true);
    expect(data.some((row: { exact: string }) => row.exact.includes('320.00'))).toBe(true);
  }
});

it.each([
  ['payments', 'inflow', '%', ''],
  ['research', 'expenseRatio', '元', 'CNY'],
  ['risk-overview', 'riskCount', '人', ''],
  ['payments', 'unknown', '万元', 'CNY'],
])('does not plot a mismatched unit or unknown metric for %s/%s', (key, metric, unit, currency) => {
  const row = {
    id: 'source-1',
    batchId: 'batch-1',
    sheet: '数据',
    row: 2,
    values: {
      companyId: 'C001',
      report: key,
      metric,
      category: '合成来源',
      unit,
      currency,
      value: '100',
      sourcePeriod: '2025',
      basis: '原表值',
    },
  };
  renderApp(
    <TaxCharts rows={[row]} report={taxReports.find((report) => report.key === key)!} onSelect={() => {}} />,
  );
  expect(screen.getByText(/请先查看明细/)).toBeInTheDocument();
  expect(plots.size).toBe(0);
});

it('does not build proportions from unconfirmed source units', () => {
  const row = {
    id: 'source-1',
    batchId: 'batch-1',
    sheet: '数据',
    row: 2,
    values: {
      companyId: 'C001',
      report: 'regions',
      metric: 'domestic',
      category: '江苏',
      unit: '未确认',
      value: '200',
      sourcePeriod: '2025',
      basis: '原表值',
    },
  };
  renderApp(
    <TaxCharts
      rows={[row]}
      report={taxReports.find((item) => item.key === 'regions')!}
      onSelect={() => {}}
    />,
  );
  expect(screen.getByText('源值单位或币种尚未确认，请先查看明细，确认后再绘图')).toBeInTheDocument();
  expect(plots.size).toBe(0);
});

it('keeps single-company scope when switching back from demo to actual data', async () => {
  requests = [];
  renderApp(<TaxWorkspace />, { ...user, companyIds: ['C001', 'C002'] }, '/tax?dataMode=actual');
  await screen.findByText('当前范围暂无已导入税务数据');
  await userEvent.click(screen.getByRole('combobox', { name: '税务公司范围' }));
  await userEvent.click(await screen.findByRole('option', { name: 'C001' }));
  await userEvent.click(await screen.findByRole('option', { name: 'C002' }));
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(requests.at(-1)).toMatchObject({ companyIds: ['C001', 'C002'] }));
  await userEvent.click(screen.getByRole('radio', { name: '演示数据' }).closest('label')!);
  await userEvent.click(screen.getByRole('radio', { name: '公司单体' }).closest('label')!);
  await userEvent.click(screen.getByRole('radio', { name: '已导入数据' }).closest('label')!);
  await userEvent.click(screen.getByRole('button', { name: '刷新税务数据' }));
  await waitFor(() => expect(requests.at(-1)).toMatchObject({ companyIds: ['C001'] }));
});

it('drops another topic search and source drawer on browser history navigation', async () => {
  function Back() {
    const navigate = useNavigate();
    return <button onClick={() => navigate(-1)}>后退专题</button>;
  }
  renderApp(
    <>
      <TaxWorkspace />
      <Back />
    </>,
    user,
    '/tax?dataMode=demo',
  );
  await userEvent.click(screen.getByRole('combobox', { name: '税务分析专题' }));
  await userEvent.click(await screen.findByRole('option', { name: '分地区' }));
  await userEvent.type(screen.getByRole('searchbox', { name: '查询税务数据' }), '江苏{Enter}');
  await userEvent.click(screen.getByRole('button', { name: '查看来源' }));
  expect(await screen.findByRole('dialog')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Close' }));
  await userEvent.click(screen.getByRole('button', { name: '后退专题' }));
  expect(screen.getByRole('searchbox', { name: '查询税务数据' })).toHaveValue('');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('table', { name: '税务数据明细' })).toBeInTheDocument();
});

it.each(['tax_observation', 'tax_case'])(
  'opens all activated %s records after an import without retaining the old period or company filter',
  async (dataset) => {
    let requestBody: any;
    const row = {
      id: 'actual-1',
      batchId: 'batch-new',
      sheet: '数据',
      row: 2,
      values: {
        companyId: 'C001',
        period: '2026-02',
        report: 'invoice',
        metric: 'used',
        category: '实际来源分类',
        value: '42.10',
        unit: '万元',
        currency: 'CNY',
        sourcePeriod: '2026-02',
        description: '已导入事项',
        caseId: 'CASE-1',
        status: '待处理',
      },
    };
    server.use(
      http.post(`*/api/tax/${dataset}/query`, async ({ request }) => {
        requestBody = await request.json();
        return HttpResponse.json({
          items: [row],
          chartRows: [row],
          total: 1,
          page: 1,
          pageSize: 20,
          versionIds: ['v-new'],
          chartTruncated: false,
        });
      }),
    );
    function Jump() {
      const navigate = useNavigate();
      return (
        <button
          onClick={() =>
            navigate(
              `${moduleDetailDestination('tax', dataset, 'batch-new')!.path}&view=${crypto.randomUUID()}`,
            )
          }
        >
          查看生效税务数据
        </button>
      );
    }
    renderApp(
      <>
        <TaxWorkspace />
        <Jump />
      </>,
      user,
      '/tax?dataMode=demo',
    );
    await userEvent.click(screen.getByRole('radio', { name: '公司单体' }).closest('label')!);
    await userEvent.click(screen.getByRole('button', { name: '查看生效税务数据' }));
    const table = await screen.findByRole('table', { name: '税务数据明细' });
    expect(within(table).getAllByText('2026-02').length).toBeGreaterThan(0);
    expect(requestBody).toMatchObject({ companyIds: [], filters: [] });
    expect(requestBody.periodFrom).toBeUndefined();
    expect(requestBody.periodTo).toBeUndefined();
    expect(screen.getByRole('radio', { name: '已导入数据' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '公司汇总' })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: '公司单体' }).closest('label')!);
    await userEvent.click(screen.getByRole('button', { name: '查看生效税务数据' }));
    expect(screen.getByRole('radio', { name: '公司汇总' })).toBeChecked();
    expect(screen.getByLabelText('税务报告期间')).toHaveValue('');
  },
);
it('switches between scoped totals and company columns', async () => {
  server.use(
    http.post('*/api/tax/tax_observation/query', () =>
      HttpResponse.json({
        items: [],
        chartRows: [],
        total: 201,
        page: 1,
        pageSize: 20,
        versionIds: [],
        chartTruncated: true,
        summary: [
          {
            period: '2026-03',
            report: 'payments',
            metric: 'outflow',
            category: '测试',
            sourcePeriod: '2026-02',
            basis: '实缴',
            currency: 'CNY',
            unit: '元',
            companies: 2,
            value: '314.16',
            status: '已汇总',
          },
        ],
      }),
    ),
  );
  renderApp(<TaxWorkspace />, user, '/tax?dataMode=actual');
  expect(await screen.findByText('314.16')).toBeInTheDocument();
  await userEvent.click(screen.getByText('公司分列'));
  expect(screen.queryByText('314.16')).not.toBeInTheDocument();
});
it('starts on latest authorized actual month', async () => {
  server.use(
    http.post('*/api/datasets/tax_observation/query', () =>
      HttpResponse.json({ items: [{ values: { period: '2026-03' } }] }),
    ),
  );
  renderApp(<TaxWorkspace />, user, '/tax');
  expect(await screen.findByDisplayValue('2026-03')).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: '已导入数据' })).toBeChecked();
});
