import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation, useNavigate } from 'react-router-dom';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import { App } from '../../app/App';
import { renderApp, setDateField, testUser } from '../../test/render';

vi.mock('@ant-design/plots', async () => {
  const { PlotHarness } = await import('../../test/plotHarness');
  return { Bar: PlotHarness, Column: PlotHarness, Pie: PlotHarness };
});
const openGuide = () => userEvent.click(screen.getByText('取数说明、字段口径与接入方式'));

const user = { ...testUser, roles: ['VIEWER'], modules: ['tax'] };
const server = setupServer(
  http.get('*/api/announcements', () => HttpResponse.json({ items: [], unread: 0, total: 0 })),
  http.get('*/api/auth/me', () => HttpResponse.json(user)),
  http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' })),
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
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterAll(() => server.close());

it('retains actual scope through breadcrumbs and keeps the demo month separate', async () => {
  renderApp(<App />, user, '/tax?tab=data&dataMode=actual');
  await screen.findByText('当前范围暂无已导入税务数据', {}, { timeout: 10000 });
  await userEvent.click(screen.getByRole('combobox', { name: '税务公司范围' }));
  await userEvent.click(await screen.findByRole('option', { name: 'C001' }));
  await userEvent.keyboard('{Escape}');
  await setDateField('税务报告期间', '2026-02');
  const breadcrumbs = within(screen.getByRole('navigation', { name: '当前位置' }));
  await userEvent.click(breadcrumbs.getByRole('link', { name: '税务管理' }));
  expect(screen.getByRole('radio', { name: '已导入数据' })).toBeChecked();
  expect(screen.getByRole('tab', { name: '数据明细' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByLabelText('税务报告期间')).toHaveValue('2026-02');
  await userEvent.click(screen.getByRole('radio', { name: '演示数据' }).closest('label')!);
  expect(screen.getByLabelText('税务报告期间')).toHaveValue('2025-12');
  await userEvent.click(screen.getByRole('radio', { name: '已导入数据' }).closest('label')!);
  expect(screen.getByLabelText('税务报告期间')).toHaveValue('2026-02');
  expect(screen.getAllByText('C001').length).toBeGreaterThan(0);
}, 15000);

it('shows searchable tax field structures without manufacturing financial results', async () => {
  renderApp(<App />, user, '/tax?tab=data&report=advertising');
  await screen.findByRole('heading', { name: '税务管理' });
  await openGuide();
  const table = await screen.findByRole('table', { name: '税务指标结构' });
  expect(within(table).getByText('营业收入')).toBeInTheDocument();
  await userEvent.type(screen.getByRole('searchbox', { name: '查询税务指标' }), '结转{Enter}');
  expect(within(table).queryByText('营业收入')).not.toBeInTheDocument();
  expect(within(table).getAllByText(/结转/).length).toBeGreaterThan(0);
  expect(screen.getByRole('tab', { name: '税负监控' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.queryByText(/表2、表3、表4的对应关系待确认/)).not.toBeInTheDocument();
});

it('requires a company for single-company mode and labels the populated demo timeline', async () => {
  renderApp(<App />, user, '/tax?dataMode=demo');
  await screen.findByRole('heading', { name: '税务管理' });
  await userEvent.click(screen.getByRole('radio', { name: '公司单体' }).closest('label')!);
  expect(screen.getByRole('combobox', { name: '税务公司范围' })).toBeInTheDocument();
  expect(screen.getByText('请选择一家公司')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('radio', { name: '公司汇总' }).closest('label')!);
  await userEvent.click(screen.getByRole('tab', { name: '事项时间线' }));
  expect((await screen.findAllByText('资料补齐')).length).toBeGreaterThan(0);
  expect(screen.getByText('演示数据 · 非真实财务结果')).toBeInTheDocument();
  expect(screen.queryByText('暂无风险')).not.toBeInTheDocument();
});

function NavigationState() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output aria-label="当前路由">{location.search}</output>
      <button onClick={() => navigate(-1)}>返回上一页</button>
    </>
  );
}

it('opens payment analysis first and preserves scope and history across business sections', async () => {
  renderApp(
    <>
      <App />
      <NavigationState />
    </>,
    user,
    '/tax?tab=data&from=bookmark',
  );
  expect(await screen.findByRole('tab', { name: '缴税分析' })).toHaveAttribute('aria-selected', 'true');
  await openGuide();
  await userEvent.click(screen.getByRole('radio', { name: '公司单体' }).closest('label')!);
  await userEvent.click(screen.getByRole('combobox', { name: '税务公司范围' }));
  await userEvent.click(await screen.findByRole('option', { name: '演示公司甲' }));
  await setDateField('税务报告期间', '2025-12');
  await userEvent.click(screen.getByRole('tab', { name: '发票额度监控' }));
  expect(
    within(screen.getByRole('table', { name: '税务指标结构' })).getByText('已用额度'),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('当前路由')).toHaveTextContent('from=bookmark');
  await userEvent.click(screen.getByRole('tab', { name: '税务风险' }));
  expect(
    within(screen.getByRole('table', { name: '税务指标结构' })).getByText('风险事项数量'),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('税务报告期间')).toHaveValue('2025-12');
  expect(screen.getByRole('radio', { name: '公司单体' })).toBeChecked();
  expect(screen.getAllByText('演示公司甲').length).toBeGreaterThan(0);
  await userEvent.click(screen.getByRole('button', { name: '返回上一页' }));
  expect(screen.getByRole('tab', { name: '发票额度监控' })).toHaveAttribute('aria-selected', 'true');
  expect(
    within(screen.getByRole('table', { name: '税务指标结构' })).getByText('已用额度'),
  ).toBeInTheDocument();
});

it('switches payment topics without stale metric searches hiding the new structure', async () => {
  renderApp(<App />, user, '/tax?tab=data');
  await screen.findByRole('heading', { name: '税务管理' });
  await openGuide();
  const table = await screen.findByRole('table', { name: '税务指标结构' });
  await userEvent.type(screen.getByRole('searchbox', { name: '查询税务指标' }), '流入{Enter}');
  expect(within(table).getByText('税金流入')).toBeInTheDocument();
  expect(within(table).queryByText('税金流出')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('combobox', { name: '税务分析专题' }));
  await userEvent.click(await screen.findByRole('option', { name: '分税种' }));
  const selectedTable = screen.getByRole('table', { name: '税务指标结构' });
  expect(within(selectedTable).getByText('数字服务税')).toBeInTheDocument();
  expect(within(selectedTable).getByText('企业所得税')).toBeInTheDocument();
  expect(screen.getByRole('searchbox', { name: '查询税务指标' })).toHaveValue('');
  expect(screen.queryByText('暂无风险')).not.toBeInTheDocument();
});

it('resolves mismatched deep links within their business section and retains the loss source', async () => {
  renderApp(<App />, user, '/tax?tab=data&section=burden&report=payments');
  expect(await screen.findByRole('tab', { name: '税负监控' })).toHaveAttribute('aria-selected', 'true');
  await openGuide();
  expect(
    within(screen.getByRole('table', { name: '税务指标结构' })).getByText('研发人员占比'),
  ).toBeInTheDocument();
  await userEvent.click(screen.getByRole('combobox', { name: '税务分析专题' }));
  await userEvent.click(await screen.findByRole('option', { name: '累计可用亏损监控' }));
  expect(
    within(screen.getByRole('table', { name: '税务指标结构' })).getByText('可使用亏损合计'),
  ).toBeInTheDocument();
  expect(screen.getByText(/04.可弥补亏损/)).toBeInTheDocument();
});
