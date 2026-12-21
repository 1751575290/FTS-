import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { renderApp } from '../../test/render';
import { plots } from '../../test/plotHarness';
import { CostStructureAnnual } from './CostStructureAnnual';
import type { AnalyticsQuery, AnalyticsResult } from './analyticsTypes';

vi.mock('@ant-design/plots', async () => {
  const { PlotHarness } = await import('../../test/plotHarness');
  return { Line: PlotHarness, Pie: PlotHarness };
});
vi.mock('../datasets/ExportAction', () => ({
  ExportAction: ({ options, disabled }: any) => (
    <button disabled={disabled} onClick={() => exports.push(options)}>
      导出来源明细
    </button>
  ),
}));
const queries: AnalyticsQuery[] = [];
const exports: any[] = [];
const applied: AnalyticsQuery = {
  companyIds: ['C001'],
  filters: [{ field: 'mappedRegion', operator: 'eq', value: '韩国' }],
  sort: [],
  page: 1,
  pageSize: 100,
  metricIds: ['cost'],
  dimension: 'accountName',
  comparison: 'none',
  periodFrom: '2025-03',
  periodTo: '2025-12',
};
const source = { dataset: 'revenue_cost', companyId: 'C001', partitionId: 'p-2025', versionId: 'v-2025' };
const base: AnalyticsResult = {
  version: 'main',
  scope: { companyIds: ['C001'], periodFrom: '2025-03', periodTo: '2025-12' },
  readiness: { status: 'READY', reasons: [], groupsTruncated: false },
  metrics: [],
  series: [],
  table: [],
  breakdowns: [],
  sourceVersions: [source],
  ruleVersions: [
    { companyId: 'C001', ruleKey: 'cost-source', versionId: 'cost-1', version: 1 },
    { companyId: 'C001', ruleKey: 'revenue-classification', versionId: 'mapping-1', version: 1 },
  ],
};
function response(q: AnalyticsQuery): AnalyticsResult {
  const year = q.periodFrom!.slice(0, 4);
  const latest = year === '2025';
  const rows = [
    {
      name: '合成渠道成本',
      amount: latest ? '100.00' : '80.00',
      share: latest ? '50.00' : '40.00',
      prior: '80.00',
      change: '20.00',
      rate: '25.0000',
    },
    {
      name: '合成分成成本',
      amount: latest ? '100.00' : '120.00',
      share: latest ? '50.00' : '60.00',
      prior: '120.00',
      change: '-20.00',
      rate: '-16.6667',
    },
  ].map((row) => ({
    metric: 'cost',
    dimension: row.name,
    currency: 'CNY',
    unit: '元',
    sourceUnit: '元',
    status: 'READY',
    value: row.amount,
    share: row.share,
    shareStatus: 'READY',
    comparison:
      latest && !q.versionIds && !q.releaseId
        ? { status: 'READY', value: row.prior, change: row.change, changeRate: row.rate }
        : { status: 'PENDING' },
  }));
  return {
    ...base,
    version: year,
    scope: { companyIds: q.companyIds, periodFrom: q.periodFrom, periodTo: q.periodTo },
    breakdowns: rows,
    table: rows,
    sourceVersions: [{ ...source, partitionId: `p-${year}`, versionId: q.versionIds?.[0] || `v-${year}` }],
    comparisonSourceVersions:
      latest && !q.versionIds && !q.releaseId
        ? [{ ...source, partitionId: 'p-2024', versionId: 'v-2024' }]
        : [],
    comparisonScope: latest ? { periodFrom: '2024-01', periodTo: '2024-12' } : undefined,
  };
}
const server = setupServer(
  http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 't', headerName: 'X-CSRF-TOKEN' })),
  http.post('*/api/analytics/revenue/query', async ({ request }) => {
    const q = (await request.json()) as AnalyticsQuery;
    queries.push(q);
    return HttpResponse.json(response(q));
  }),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterAll(() => server.close());
afterEach(() => {
  server.resetHandlers();
  queries.length = 0;
  exports.length = 0;
  plots.clear();
});
it('compares calendar-year cost composition using server amounts and rates while preserving company and field filters', async () => {
  renderApp(<CostStructureAnnual data={base} applied={applied} onSource={vi.fn()} />);
  await screen.findByRole('table', { name: '年度成本结构明细' });
  expect(queries.map((q) => q.periodFrom).sort()).toEqual(['2023-01', '2024-01', '2025-01']);
  for (const q of queries)
    expect(q).toMatchObject({
      companyIds: ['C001'],
      filters: applied.filters,
      metricIds: ['cost'],
      dimension: 'accountName',
      comparison: 'previous-year',
      periodTo: `${q.periodFrom!.slice(0, 4)}-12`,
    });
  const table = screen.getByRole('table', { name: '年度成本结构明细' });
  expect(within(table).getByText('25.00%')).toBeInTheDocument();
  expect(within(table).getByText('-16.67%')).toBeInTheDocument();
  expect(within(table).getByText('80.00')).toBeInTheDocument();
});
it('links annual trend hover to the composition and exports/drills that year with immutable source versions', async () => {
  const drill = vi.fn();
  renderApp(<CostStructureAnnual data={base} applied={applied} onSource={drill} />);
  const line = await screen.findByRole('img', { name: /成本结构年度趋势/ });
  const plot = plots.get(line)!;
  const oldPoint = plot.config.data.find((p: any) => p.year === 2024)!;
  act(() =>
    plot.handlers
      .get('tooltip:show')
      ?.forEach((handler) => handler({ data: { data: { x: oldPoint.year } } })),
  );
  expect(await screen.findByRole('heading', { name: '2024年成本构成' })).toBeInTheDocument();
  const table = screen.getByRole('table', { name: '年度成本结构明细' });
  await userEvent.click(within(table).getAllByRole('button', { name: '查看本年明细' })[0]);
  expect(drill.mock.calls.at(-1)?.[0]).toMatchObject({
    periodFrom: '2024-01',
    periodTo: '2024-12',
    versionIds: ['v-2024'],
    revenueSource: { metric: 'cost', ruleVersionIds: ['cost-1', 'mapping-1'] },
    companyIds: ['C001'],
    filters: expect.arrayContaining([
      ...applied.filters,
      { field: 'accountName', operator: 'eq', value: '合成渠道成本' },
    ]),
  });
  await userEvent.click(
    within(screen.getByRole('region', { name: '年度成本构成' })).getByRole('button', {
      name: '导出来源明细',
    }),
  );
  expect(exports.at(-1)?.[0].query).toMatchObject({
    periodFrom: '2024-01',
    periodTo: '2024-12',
    versionIds: ['v-2024'],
    revenueSource: { metric: 'cost', ruleVersionIds: ['cost-1', 'mapping-1'] },
    filters: applied.filters,
  });
  await userEvent.click(
    within(screen.getByRole('region', { name: '年度成本趋势' })).getByRole('button', {
      name: '导出来源明细',
    }),
  );
  expect(exports.at(-1)?.[0].query.versionIds).toEqual(['v-2024', 'v-2025']);
  expect(exports.at(-1)?.[0].query.revenueSource).toEqual({
    metric: 'cost',
    ruleVersionIds: ['cost-1', 'mapping-1'],
  });
});
it('retains explicit pinned versions and does not invent a comparison', async () => {
  renderApp(
    <CostStructureAnnual data={base} applied={{ ...applied, versionIds: ['fixed'] }} onSource={vi.fn()} />,
  );
  await screen.findByRole('table', { name: '年度成本结构明细' });
  expect(queries).toHaveLength(3);
  expect(queries.every((q) => q.versionIds?.[0] === 'fixed')).toBe(true);
  expect(
    screen.getByText('固定快照保留原版本范围；尚未指定可比年度时，变动额和变动比例显示待确认。'),
  ).toBeInTheDocument();
  expect(screen.queryByText('25.00%')).not.toBeInTheDocument();
});
it('shows missing baseline and zero-denominator states without drawing invented percentages', async () => {
  server.use(
    http.post('*/api/analytics/revenue/query', async ({ request }) => {
      const r = response((await request.json()) as AnalyticsQuery);
      r.table[0].comparison = { status: 'PENDING' };
      r.table[1].comparison = { status: 'READY', value: '0.00', change: '100.00', changeRate: null };
      return HttpResponse.json(r);
    }),
  );
  renderApp(<CostStructureAnnual data={base} applied={applied} onSource={vi.fn()} />);
  await screen.findByRole('table', { name: '年度成本结构明细' });
  expect(screen.getAllByText('缺少上年同期数据').length).toBeGreaterThan(0);
  expect(screen.getByText('基期为零，比例未定义')).toBeInTheDocument();
});

it('keeps prior-year-only cost categories visible and drills their actual prior source without treating missing current data as zero', async () => {
  server.use(
    http.post('*/api/analytics/revenue/query', async ({ request }) => {
      const q = (await request.json()) as AnalyticsQuery;
      const r = response(q);
      if (q.periodFrom === '2024-01') {
        const old = { ...r.table[0], dimension: '合成历史独有成本', value: '35.00' };
        r.table.push(old);
        r.breakdowns = [...r.table];
      }
      return HttpResponse.json(r);
    }),
  );
  const drill = vi.fn();
  renderApp(<CostStructureAnnual data={base} applied={applied} onSource={drill} />);
  const cell = await screen.findByText('合成历史独有成本', { selector: 'td' });
  const row = within(cell.closest('tr')!);
  expect(row.getByText('35.00')).toBeInTheDocument();
  expect(row.queryByText('0.00')).not.toBeInTheDocument();
  expect(row.getByRole('button', { name: '查看本年明细' })).toBeDisabled();
  await userEvent.click(row.getByRole('button', { name: '查看上年明细' }));
  expect(drill.mock.calls.at(-1)?.[0]).toMatchObject({
    periodFrom: '2024-01',
    periodTo: '2024-12',
    versionIds: ['v-2024'],
    revenueSource: { metric: 'cost', ruleVersionIds: ['cost-1', 'mapping-1'] },
  });
});
it('blocks inconsistent rule versions even when fact versions have not changed', async () => {
  server.use(
    http.post('*/api/analytics/revenue/query', async ({ request }) => {
      const q = (await request.json()) as AnalyticsQuery;
      const r = response(q);
      r.ruleVersions = [
        {
          companyId: 'C001',
          ruleKey: 'cost',
          versionId: q.periodFrom === '2025-01' ? 'new-rule' : 'old-rule',
          version: 1,
        },
      ];
      return HttpResponse.json(r);
    }),
  );
  renderApp(<CostStructureAnnual data={base} applied={applied} onSource={vi.fn()} />);
  expect(await screen.findByText('年度数据或规则版本发生变化，请刷新后比较')).toBeInTheDocument();
  expect(screen.queryByRole('table', { name: '年度成本结构明细' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '导出来源明细' })).not.toBeInTheDocument();
});
it('retains the release scope in annual source drilldown and combined exports', async () => {
  const drill = vi.fn();
  renderApp(
    <CostStructureAnnual data={base} applied={{ ...applied, releaseId: 'released' }} onSource={drill} />,
  );
  const table = await screen.findByRole('table', { name: '年度成本结构明细' });
  await userEvent.click(within(table).getAllByRole('button', { name: '查看本年明细' })[0]);
  expect(drill.mock.calls.at(-1)?.[0]).toMatchObject({ releaseId: 'released', versionIds: ['v-2025'] });
  await userEvent.click(
    within(screen.getByRole('region', { name: '年度成本趋势' })).getByRole('button', {
      name: '导出来源明细',
    }),
  );
  expect(exports.at(-1)?.[0].query).toMatchObject({
    releaseId: 'released',
    versionIds: ['v-2024', 'v-2025'],
  });
});

it('does not label a category absent from a truncated current result as missing, and permits source verification', async () => {
  server.use(
    http.post('*/api/analytics/revenue/query', async ({ request }) => {
      const q = (await request.json()) as AnalyticsQuery;
      const r = response(q);
      if (q.periodFrom === '2024-01')
        r.table.push({ ...r.table[0], dimension: '合成截断科目', value: '35.00' });
      if (q.periodFrom === '2025-01') r.readiness = { ...r.readiness, groupsTruncated: true };
      return HttpResponse.json(r);
    }),
  );
  const drill = vi.fn();
  renderApp(<CostStructureAnnual data={base} applied={applied} onSource={drill} />);
  const cell = await screen.findByText('合成截断科目', { selector: 'td' });
  const row = within(cell.closest('tr')!);
  expect(row.getByText('本年数据不完整，无法判断是否有记录')).toBeInTheDocument();
  expect(row.queryByText('本年无记录')).not.toBeInTheDocument();
  await userEvent.click(row.getByRole('button', { name: '查看本年明细' }));
  expect(drill.mock.calls.at(-1)?.[0]).toMatchObject({
    versionIds: ['v-2025'],
    filters: expect.arrayContaining([{ field: 'accountName', operator: 'eq', value: '合成截断科目' }]),
  });
});
it('warns when the extra preceding year needed for category matching is truncated', async () => {
  server.use(
    http.post('*/api/analytics/revenue/query', async ({ request }) => {
      const q = (await request.json()) as AnalyticsQuery;
      const r = response(q);
      if (q.periodFrom === '2023-01') r.readiness = { ...r.readiness, groupsTruncated: true };
      return HttpResponse.json(r);
    }),
  );
  renderApp(<CostStructureAnnual data={base} applied={applied} onSource={vi.fn()} />);
  expect(
    await screen.findByText('当前或比较年度科目分组已截断，对比可能不完整；可导出完整明细核对。'),
  ).toBeInTheDocument();
});
