import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { App } from '../../app/App';
import { renderApp, testUser } from '../../test/render';

vi.mock('@ant-design/plots', async () => {
  const { PlotHarness } = await import('../../test/plotHarness');
  return { Bar: PlotHarness, Column: PlotHarness, Pie: PlotHarness };
});

const modules = [
  'revenue',
  'expense',
  'investment',
  'consolidation',
  'entities',
  'impairment',
  'tax',
  'risk',
];
const reviewer = { ...testUser, roles: ['REVIEWER'], modules: [...modules, 'releases'] };
const server = setupServer(
  http.get('*/api/announcements', () => HttpResponse.json({ items: [], unread: 0, total: 0 })),
  http.get('*/api/auth/me', () => HttpResponse.json(reviewer)),
  http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' })),
  http.get('*/api/datasets', () => HttpResponse.json([])),
  http.post('*/api/analytics/expense/workspace', async ({ request }) => {
    const { scope } = (await request.json()) as { scope: unknown };
    return HttpResponse.json({
      scope,
      metrics: [],
      rate: { key: 'expenseRatio', label: '费用率', value: null, status: 'PENDING', reasons: [], unit: '%' },
      rateSeries: [],
      sections: [],
      notes: [],
    });
  }),
  http.post('*/api/analytics/investment/workspace', async ({ request }) => {
    const { dataset, scope } = (await request.json()) as { dataset: string; scope: unknown };
    return HttpResponse.json({ dataset, query: scope, asOfDate: null, groups: [] });
  }),
  http.post('*/api/datasets/tax_observation/query', () =>
    HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 1 }),
  ),
  http.post('*/api/tax/tax_observation/query', () =>
    HttpResponse.json({
      items: [],
      chartRows: [],
      total: 0,
      page: 1,
      pageSize: 20,
      versionIds: [],
      chartTruncated: false,
    }),
  ),
  http.get('*/api/releases', () => HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 50 })),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

it.each([
  ['revenue', '收入、成本、毛利管理'],
  ['expense', '费用管理'],
  ['investment', '投资管理'],
  ['consolidation', '集团合并核心经营数据'],
  ['entities', '单体公司核心经营数据'],
  ['impairment', '资产减值'],
  ['tax', '税务管理'],
  ['risk', 'AI 风险分析与闭环管理'],
])(
  'removes the monthly action from the loaded %s module even with release access',
  async (module, title) => {
    renderApp(<App />, reviewer, `/${module}`);
    // Wait for the lazy route before checking actions that should be absent.
    await screen.findByRole('heading', { name: title }, { timeout: 10000 });
    expect(screen.queryByRole('button', { name: '月度核对与发布' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: '月度核对与发布' })).not.toBeInTheDocument();
  },
  15000,
);

it.each(['revenue', 'expense', 'investment', 'tax'])(
  'removes the monthly action from %s data details',
  async (module) => {
    renderApp(<App />, reviewer, `/${module}?tab=data`);
    expect(await screen.findByRole('tab', { name: '数据明细' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('button', { name: '月度核对与发布' })).not.toBeInTheDocument();
  },
);

it('preserves the existing release bookmark and snapshot support', async () => {
  renderApp(<App />, reviewer, '/releases');
  expect(await screen.findByRole('heading', { name: '月度发布' })).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: '发布公司' })).toBeInTheDocument();
});
