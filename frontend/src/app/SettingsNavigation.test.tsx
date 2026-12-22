import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { ConfigProvider } from 'antd';
import userEvent from '@testing-library/user-event';
import { useLocation, useNavigate } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { User } from '../api/types';
import { renderApp, testUser } from '../test/render';
import { App } from './App';

const admin = { ...testUser, roles: ['ADMIN'], modules: [...testUser.modules, 'admin'] };
const emptyPage = { items: [], total: 0, page: 1, pageSize: 50 };
const server = setupServer(
  http.get('*/api/announcements', () => HttpResponse.json({ items: [], unread: 0, total: 0 })),
  http.get('*/api/auth/me', () => HttpResponse.json(admin)),
  http.get('*/api/templates', () => HttpResponse.json([])),
  http.get('*/api/master/companies', () => HttpResponse.json(emptyPage)),
  http.get('*/api/master/departments', () => HttpResponse.json(emptyPage)),
  http.get('*/api/admin/users', () => HttpResponse.json(emptyPage)),
  http.get('*/api/audit-events', () => HttpResponse.json(emptyPage)),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
function NavigationState() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output aria-label="当前路由">
        {location.pathname}
        {location.search}
      </output>
      <button onClick={() => navigate(-1)}>返回上一页</button>
    </>
  );
}
function renderSettings(path = '/settings', user: User = admin) {
  server.use(http.get('*/api/auth/me', () => HttpResponse.json(user)));
  return renderApp(
    <ConfigProvider theme={{ token: { motion: false } }}>
      <App />
      <NavigationState />
    </ConfigProvider>,
    user,
    path,
  );
}

it('expands and collapses settings in the sidebar without navigation and opens its child pages with browser history', async () => {
  renderSettings();
  const nav = within(await screen.findByRole('navigation', { name: '主导航' }));
  await screen.findByRole('heading', { name: '标准模板库' });
  const settings = nav.getByRole('menuitem', { name: /系统设置/ });
  expect(settings).toHaveAttribute('aria-expanded', 'true');
  for (const label of ['标准模板库', '09 公共字段与规则', '用户与权限', '操作审计'])
    expect(nav.getByRole('link', { name: label })).toBeInTheDocument();
  expect(screen.queryByRole('tab', { name: '数据管理' })).not.toBeInTheDocument();
  expect(screen.queryByRole('tab', { name: '系统' })).not.toBeInTheDocument();
  await userEvent.click(settings);
  expect(settings).toHaveAttribute('aria-expanded', 'false');
  expect(nav.queryByRole('link', { name: '标准模板库' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('当前路由')).toHaveTextContent('/templates');
  expect(screen.getByRole('heading', { name: '标准模板库' })).toBeInTheDocument();
  settings.focus();
  fireEvent.keyDown(settings, { key: 'Enter', code: 'Enter', which: 13, keyCode: 13 });
  expect(settings).toHaveAttribute('aria-expanded', 'true');
  await userEvent.click(nav.getByRole('link', { name: '09 公共字段与规则' }));
  await screen.findByRole('textbox', { name: '编码 / 名称' });
  expect(screen.getByLabelText('当前路由')).toHaveTextContent('/master');
  await userEvent.click(nav.getByRole('link', { name: '用户与权限' }));
  await screen.findByRole('button', { name: '新增用户' });
  await userEvent.click(nav.getByRole('link', { name: '操作审计' }));
  await screen.findByRole('button', { name: '查询审计' });
  expect(screen.getByLabelText('当前路由')).toHaveTextContent('/audit');
  expect(nav.getByRole('link', { name: '操作审计' })).toHaveAttribute('aria-current', 'page');
  await userEvent.click(screen.getByRole('button', { name: '返回上一页' }));
  expect(screen.getByLabelText('当前路由')).toHaveTextContent('/admin');
  expect(nav.getByRole('link', { name: '用户与权限' })).toHaveAttribute('aria-current', 'page');
});

it('automatically expands settings for a bookmarked master subtype and preserves its query', async () => {
  renderSettings('/master/departments?from=bookmark');
  await screen.findByRole('textbox', { name: '编码 / 名称' });
  const nav = within(screen.getByRole('navigation', { name: '主导航' }));
  expect(nav.getByRole('menuitem', { name: /系统设置/ })).toHaveAttribute('aria-expanded', 'true');
  expect(nav.getByRole('link', { name: '09 公共字段与规则' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByLabelText('当前路由')).toHaveTextContent('/master/departments?from=bookmark');
  const header = within(screen.getByRole('banner', { name: '工作台顶部' }));
  expect(header.getByText('系统设置')).toBeInTheDocument();
  expect(header.getByText('09 公共字段与规则')).toBeInTheDocument();
});

it('opens data management under settings and keeps its sidebar and breadcrumb selection', async () => {
  server.use(
    http.get('*/api/datasets', () => HttpResponse.json([])),
    http.get('*/api/data-versions', () => HttpResponse.json(emptyPage)),
  );
  renderSettings('/data-management');
  await screen.findByRole('heading', { name: '数据管理' });
  const nav = within(screen.getByRole('navigation', { name: '主导航' }));
  expect(nav.getByRole('menuitem', { name: /系统设置/ })).toHaveAttribute('aria-expanded', 'true');
  expect(nav.getByRole('link', { name: '数据管理' })).toHaveAttribute('aria-current', 'page');
  expect(
    within(screen.getByRole('banner', { name: '工作台顶部' })).getByText('数据管理'),
  ).toBeInTheDocument();
});

it('opens audit for a scoped reviewer without exposing user management or data-management permissions', async () => {
  renderSettings('/settings', { ...testUser, roles: ['REVIEWER'], modules: ['expense'] });
  await screen.findByRole('button', { name: '查询审计' });
  const nav = within(screen.getByRole('navigation', { name: '主导航' }));
  expect(nav.getByRole('link', { name: '操作审计' })).toHaveAttribute('aria-current', 'page');
  expect(nav.getByRole('menuitem', { name: /09 公共字段与规则/ })).toHaveAttribute('aria-disabled', 'true');
  expect(screen.queryByRole('link', { name: '用户与权限' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '新增用户' })).not.toBeInTheDocument();
});

it('rejects direct settings access when module grants do not confer any settings capability', async () => {
  renderSettings('/settings', { ...testUser, roles: ['VIEWER'], modules: ['admin', 'expense'] });
  expect(await screen.findByText('未取得系统设置访问权限')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: '系统设置' })).not.toBeInTheDocument();
  expect(screen.getByRole('menuitem', { name: /系统设置/ })).toHaveAttribute('aria-disabled', 'true');
  expect(screen.queryByRole('button', { name: '新增用户' })).not.toBeInTheDocument();
});

it('keeps direct user-management URLs protected after grouping them under settings', async () => {
  renderSettings('/admin', { ...testUser, roles: ['REVIEWER'], modules: ['admin', 'expense'] });
  expect(await screen.findByText('当前角色或授权范围不允许访问')).toBeInTheDocument();
  expect(screen.getByRole('menuitem', { name: /系统设置/ })).toHaveAttribute('aria-expanded', 'true');
  expect(screen.queryByRole('button', { name: '新增用户' })).not.toBeInTheDocument();
});
