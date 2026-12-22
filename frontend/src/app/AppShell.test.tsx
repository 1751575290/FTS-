import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { renderApp, testUser } from '../test/render';
import { AppShell } from './AppShell';
import { App } from './App';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
const batch = {
  id: 'history-batch',
  filename: '合成导入.xlsx',
  templateId: 'expense-v1',
  templateVersion: 1,
  module: 'expense',
  dataset: 'expense',
  status: 'APPLIED',
  createdAt: '2026-12-18T00:00:00Z',
  partitions: [],
  totalRows: 1,
  canApply: false,
};
const template = {
  id: 'expense-v1',
  name: '费用模板',
  version: 1,
  module: 'expense',
  dataset: 'expense',
  status: 'ACTIVE',
  fields: [],
};
const exportJob = {
  id: 'history-export',
  filename: '合成导出.xlsx',
  dataset: 'expense',
  status: 'READY',
  createdAt: '2026-12-18T00:00:00Z',
  totalRows: 1,
  canDownload: true,
};
const server = setupServer(
  http.get('*/api/announcements', () => HttpResponse.json({ items: [], unread: 0, total: 0 })),
  http.get('*/api/auth/me', () => HttpResponse.json(testUser)),
  http.get('*/api/datasets', () => HttpResponse.json([])),
  http.get('*/api/exports', () => HttpResponse.json({ items: [exportJob], total: 1, page: 1, pageSize: 50 })),
  http.get('*/api/exports/history-export', () => HttpResponse.json(exportJob)),
  http.get('*/api/imports', () => HttpResponse.json({ items: [batch], total: 1, page: 1, pageSize: 50 })),
  http.get('*/api/imports/history-batch', () => HttpResponse.json(batch)),
  http.get('*/api/imports/history-batch/preview', () =>
    HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 50 }),
  ),
  http.get('*/api/imports/history-batch/issues', () =>
    HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 50 }),
  ),
  http.get('*/api/templates', () => HttpResponse.json([template])),
  http.get('*/api/templates/expense-v1', () => HttpResponse.json(template)),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
it('opens the release inbox before transfers and reads an update', async () => {
  let read = false;
  server.use(
    http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' })),
    http.get('*/api/announcements', () =>
      HttpResponse.json({
        unread: read ? 0 : 1,
        total: 1,
        items: [{ id: 1, version: 'v1', body: '新增项目排序', publishedAt: '2026-01-01T08:00:00Z', read }],
      }),
    ),
    http.post('*/api/announcements/1/read', () => {
      read = true;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  renderApp(
    <Routes>
      <Route path="/" element={<AppShell />} />
    </Routes>,
  );
  const button = await screen.findByRole('button', { name: '站内信，1 条未读' });
  expect(
    button.compareDocumentPosition(screen.getByRole('button', { name: '导入导出' })) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  await userEvent.click(button);
  expect(await screen.findByText('新增项目排序')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: '标为已读' }));
  expect(await screen.findByText('全部已读')).toBeVisible();
});
it('uses one header entry and one dialog for imports, exports and their details without losing the current feature or drafts', async () => {
  function Location() {
    return <output aria-label="记录路径">{useLocation().pathname}</output>;
  }
  renderApp(
    <>
      <Routes>
        <Route path="/" element={<AppShell />}>
          <Route path="expense" element={<input aria-label="页面筛选草稿" />} />
        </Route>
      </Routes>
      <Location />
    </>,
  );
  const header = within(screen.getByRole('banner'));
  await userEvent.click(screen.getByRole('link', { name: /费用管理/ }));
  await userEvent.type(screen.getByLabelText('页面筛选草稿'), '未应用的筛选');
  expect(header.queryByRole('button', { name: '导出记录' })).not.toBeInTheDocument();
  expect(header.queryByRole('button', { name: '导入记录' })).not.toBeInTheDocument();
  await userEvent.click(header.getByRole('button', { name: '导入导出' }));
  const window = await screen.findByRole('dialog');
  const dialog = within(window);
  await dialog.findByText('合成导出.xlsx');
  await userEvent.click(dialog.getByRole('button', { name: '查看任务' }));
  expect(await dialog.findByRole('link', { name: '下载导出文件' })).toHaveAttribute(
    'href',
    '/api/exports/history-export/download',
  );
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  await userEvent.click(dialog.getByRole('button', { name: '返回导出记录' }));
  await dialog.findByText('合成导出.xlsx');
  await userEvent.click(dialog.getByRole('radio', { name: '导入' }).closest('label')!);
  await dialog.findByText('合成导入.xlsx');
  await userEvent.type(dialog.getByRole('textbox', { name: '模板编码' }), '待查询模板');
  await userEvent.click(dialog.getByRole('button', { name: '查看详情' }));
  await dialog.findByRole('button', { name: '查看已生效明细' });
  await userEvent.click(dialog.getByRole('button', { name: '上传修订版本' }));
  await dialog.findByText('修订批次：history-batch');
  await userEvent.click(dialog.getByRole('radio', { name: '导出' }).closest('label')!);
  expect(dialog.getByRole('button', { name: '查看任务' })).toBeInTheDocument();
  await userEvent.click(dialog.getByRole('radio', { name: '导入' }).closest('label')!);
  expect(dialog.getByText('修订批次：history-batch')).toBeInTheDocument();
  expect(screen.getByRole('dialog')).toBe(window);
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  await userEvent.click(dialog.getByRole('button', { name: '返回导入记录' }));
  expect(dialog.getByRole('textbox', { name: '模板编码' })).toHaveValue('待查询模板');
  await userEvent.click(dialog.getByRole('button', { name: '关闭导入导出' }));
  expect(screen.getByLabelText('记录路径')).toHaveTextContent('/expense');
  expect(screen.getByLabelText('页面筛选草稿')).toHaveValue('未应用的筛选');
  expect(
    within(screen.getByRole('navigation', { name: '主导航' })).queryByRole('link', {
      name: /导入中心|导出中心|导入记录|导出记录/,
    }),
  ).not.toBeInTheDocument();
});
it('retains the unified entry but disables imports and never reads import records without permission', async () => {
  let importReads = 0;
  server.use(
    http.get('*/api/imports', () => {
      importReads++;
      return HttpResponse.json({ items: [], total: 0 });
    }),
  );
  renderApp(<AppShell />, { ...testUser, roles: ['VIEWER'], modules: ['expense'] });
  await userEvent.click(screen.getByRole('button', { name: '导入导出' }));
  const dialog = within(await screen.findByRole('dialog'));
  await dialog.findByText('合成导出.xlsx');
  expect(dialog.getByRole('radio', { name: '导入' })).toBeDisabled();
  expect(dialog.getByRole('radio', { name: '导出' })).toBeChecked();
  expect(importReads).toBe(0);
});
it('opens templates and new imports inside the history dialog without navigating', async () => {
  function Location() {
    return <output aria-label="当前模块">{useLocation().pathname}</output>;
  }
  renderApp(
    <>
      <AppShell />
      <Location />
    </>,
  );
  await userEvent.click(screen.getByRole('button', { name: '导入导出' }));
  const dialog = within(await screen.findByRole('dialog'));
  await userEvent.click(dialog.getByRole('radio', { name: '导入' }).closest('label')!);
  await userEvent.click(await dialog.findByRole('button', { name: '标准模板库' }));
  await userEvent.click(await dialog.findByRole('button', { name: '使用此模板' }));
  expect(await dialog.findByRole('combobox', { name: '数据模板' })).toBeInTheDocument();
  expect(screen.getByLabelText('当前模块')).toHaveTextContent(/^\/$/);
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
});
it.each([
  { id: 'expense-v1', name: '费用模板', module: 'expense', dataset: 'expense' },
  { id: 'account_chart-v1', name: '科目模板', module: 'master', dataset: 'account_chart' },
])('starts $name from the template library in a dialog on the same page', async (catalogTemplate) => {
  const selected = { ...template, ...catalogTemplate };
  server.use(
    http.get('*/api/templates', () => HttpResponse.json([selected])),
    http.get(`*/api/templates/${selected.id}`, () => HttpResponse.json(selected)),
  );
  function Location() {
    return <output aria-label="模板库路径">{useLocation().pathname}</output>;
  }
  renderApp(
    <>
      <Navigate to="/templates" replace />
      <App />
      <Location />
    </>,
  );
  await screen.findByText(selected.name);
  await userEvent.click(screen.getByRole('button', { name: '使用此模板' }));
  const dialog = within(await screen.findByRole('dialog'));
  await dialog.findByRole('combobox', { name: '数据模板' });
  expect(dialog.queryByText('当前模块未获授权')).not.toBeInTheDocument();
  await userEvent.upload(
    dialog.getByLabelText('选择 Excel 文件'),
    new File(['synthetic'], 'synthetic.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  );
  expect(dialog.getByRole('button', { name: '上传并导入' })).toBeEnabled();
  expect(screen.getByLabelText('模板库路径')).toHaveTextContent('/templates');
  await userEvent.click(dialog.getByRole('button', { name: '关闭导入导出' }));
  expect(screen.getByRole('button', { name: '使用此模板' })).toBeInTheDocument();
});
it('lets a scoped reviewer expand settings to find audit without exposing user management', async () => {
  renderApp(<AppShell />, { ...testUser, roles: ['REVIEWER'], modules: ['expense'] });
  const settings = screen.getByRole('menuitem', { name: /系统设置/ });
  expect(settings).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('link', { name: /操作审计/ })).not.toBeInTheDocument();
  await userEvent.click(settings);
  expect(await screen.findByRole('link', { name: '操作审计' })).toHaveAttribute('href', '/audit');
  expect(screen.queryByRole('link', { name: /用户与权限/ })).not.toBeInTheDocument();
});
it('does not treat an admin module grant as an admin role', () => {
  renderApp(<AppShell />, { ...testUser, roles: ['VIEWER'], modules: ['admin', 'expense'] });
  expect(screen.queryByRole('link', { name: /用户与权限/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /操作审计/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: '系统设置' })).not.toBeInTheDocument();
});
it('activates a menu item by keyboard and navigates links without duplicate history entries', async () => {
  function NavigationState() {
    const location = useLocation();
    const navigate = useNavigate();
    return (
      <>
        <output aria-label="当前路径">{location.pathname}</output>
        <button onClick={() => navigate(-1)}>回到上一页</button>
      </>
    );
  }
  renderApp(
    <>
      <AppShell />
      <NavigationState />
    </>,
  );
  const expense = screen.getByRole('menuitem', { name: /费用管理/ });
  expense.focus();
  // rc-menu reads the legacy `which` emitted by an actual browser Enter key.
  fireEvent.keyDown(expense, { key: 'Enter', code: 'Enter', which: 13, keyCode: 13 });
  expect(screen.getByLabelText('当前路径')).toHaveTextContent('/expense');
  await userEvent.click(screen.getByRole('link', { name: /收入、成本、毛利/ }));
  expect(screen.getByLabelText('当前路径')).toHaveTextContent('/revenue');
  await userEvent.click(screen.getByRole('button', { name: '回到上一页' }));
  expect(screen.getByLabelText('当前路径')).toHaveTextContent('/expense');
});
