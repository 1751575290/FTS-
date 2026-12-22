import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfigProvider } from 'antd';
import { useLocation } from 'react-router-dom';
import { setupServer } from 'msw/node';
import { http, HttpResponse } from 'msw';
import { AppShell } from './AppShell';
import { App } from './App';
import { renderApp, testUser } from '../test/render';

vi.mock('@ant-design/plots', async () => {
  const { PlotHarness } = await import('../test/plotHarness');
  return { Bar: PlotHarness, Column: PlotHarness, Pie: PlotHarness };
});

const user = { ...testUser, roles: ['VIEWER'], modules: ['tax'] };
const server = setupServer(
  http.get('*/api/announcements', () => HttpResponse.json({ items: [], unread: 0, total: 0 })),
  http.get('*/api/auth/me', () => HttpResponse.json(user)),
  http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' })),
  http.post('*/api/datasets/tax_observation/query', () => HttpResponse.json({ items: [] })),
  http.post('*/api/tax/tax_observation/query', () =>
    HttpResponse.json({ items: [], total: 0, chartRows: [], versionIds: [] }),
  ),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterAll(() => server.close());

it('keeps tax only in the financial workspace and preserves the remaining topic entries', async () => {
  renderApp(
    <ConfigProvider theme={{ token: { motion: false } }}>
      <AppShell />
    </ConfigProvider>,
    {
      ...testUser,
      roles: ['ADMIN'],
      modules: [...testUser.modules, 'consolidation', 'entities', 'impairment', 'tax', 'risk', 'releases'],
    },
  );
  const nav = within(screen.getByRole('navigation', { name: '主导航' }));
  expect(
    nav
      .getAllByRole('link')
      .slice(0, 4)
      .map((link) => link.getAttribute('href')),
  ).toEqual(['/revenue', '/expense', '/investment', '/tax']);
  const financialGroup = within(nav.getByText('财务工作区').closest('li')!);
  expect(financialGroup.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
    '/revenue',
    '/expense',
    '/investment',
    '/tax',
  ]);
  const topicGroup = within(nav.getByText('专题工作区').closest('li')!);
  expect(
    topicGroup
      .getAllByRole('link')
      .map((link) => [link.textContent?.replace('Demo', '').trim(), link.getAttribute('href')]),
  ).toEqual([
    ['合并经营', '/consolidation'],
    ['主体经营', '/entities'],
    ['减值测算', '/impairment'],
    ['AI 风险预警', '/risk'],
  ]);
  expect(nav.queryByText('月度协作')).not.toBeInTheDocument();
  expect(nav.queryByRole('link', { name: '月度发布' })).not.toBeInTheDocument();
  expect(nav.getByRole('link', { name: /收入.*成本.*毛利/ })).toBeInTheDocument();
  expect(nav.queryByRole('link', { name: /09.*公共字段与规则/ })).not.toBeInTheDocument();
  await userEvent.click(nav.getByRole('menuitem', { name: /系统设置/ }));
  expect(nav.getByRole('link', { name: /09.*公共字段与规则/ })).toHaveAttribute('href', '/master');
  expect(screen.getAllByRole('button', { name: '导入导出' })).toHaveLength(1);
});

it('opens the authorized tax workspace for a tax-only account', async () => {
  renderApp(<App />, user);
  // This is the first navigation that loads the lazy tax workspace chunk.
  expect(await screen.findByRole('heading', { name: '税务管理' }, { timeout: 10000 })).toBeInTheDocument();
  expect(screen.queryByText('尚未分配业务模块')).not.toBeInTheDocument();
}, 15000);

function NavigationLocation() {
  return <output aria-label="导航路径">{useLocation().pathname}</output>;
}
it('keeps financial tax navigation active and keyboard accessible without a duplicate topic entry', async () => {
  renderApp(
    <>
      <App />
      <NavigationLocation />
    </>,
    user,
    '/tax',
  );
  await screen.findByRole('heading', { name: '税务管理' });
  const nav = within(screen.getByRole('navigation', { name: '主导航' }));
  const topics = within(nav.getByText('专题工作区').closest('li')!);
  expect(topics.getByRole('menuitem', { name: /合并经营/ })).toHaveAttribute('aria-disabled', 'true');
  expect(topics.queryByText('税务管理')).not.toBeInTheDocument();
  const financial = within(nav.getByText('财务工作区').closest('li')!);
  await userEvent.click(financial.getByRole('link', { name: '税务管理' }));
  expect(screen.getByLabelText('导航路径')).toHaveTextContent('/tax');
  expect(await screen.findByRole('heading', { name: '税务管理' })).toBeInTheDocument();
  expect(financial.getByRole('link', { name: '税务管理' })).toHaveAttribute('aria-current', 'page');
  expect(nav.getAllByRole('link', { name: '税务管理' })).toHaveLength(1);
  fireEvent.keyDown(financial.getByRole('menuitem', { name: /税务管理/ }), {
    key: 'Enter',
    code: 'Enter',
    keyCode: 13,
    which: 13,
  });
  expect(screen.getByLabelText('导航路径')).toHaveTextContent('/tax');
  expect(screen.getByRole('heading', { name: '税务管理' })).toBeInTheDocument();
});
