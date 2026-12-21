import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { renderApp, testUser } from '../../test/render';
import { UserWorkspace } from './UserWorkspace';
import { AuditWorkspace } from './AuditWorkspace';
const admin = { ...testUser, roles: ['ADMIN'], modules: ['admin', 'expense'] };
const account = {
  id: 'u-test',
  username: 'synthetic.user',
  displayName: '合成账号',
  enabled: true,
  roles: ['VIEWER'],
  companyIds: ['C001'],
  modules: ['expense'],
};
const server = setupServer(
  http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' })),
  http.get('*/api/admin/users', () =>
    HttpResponse.json({ items: [account], total: 1, page: 1, pageSize: 50 }),
  ),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
it('scopes the audit request by batch and shows all authorized companies on the event', async () => {
  const batch = '8bd2b0ed-aa2c-40ee-8ff4-105e6a103652';
  server.use(
    http.get('*/api/audit-events', ({ request }) => {
      const filters = new URL(request.url).searchParams;
      const scoped = filters.get('importId') === batch && filters.get('module') === 'imports';
      return HttpResponse.json({
        items: scoped
          ? [
              {
                id: 'event',
                actorId: 'u-test',
                action: 'IMPORT_UPLOADED',
                module: 'imports',
                companyId: null,
                companyIds: ['C001', 'C002'],
                targetType: 'import',
                targetId: batch,
                occurredAt: '2025-12-01T00:00:00Z',
                details: {},
              },
            ]
          : [],
        total: scoped ? 1 : 0,
        page: 1,
        pageSize: 50,
      });
    }),
  );
  renderApp(
    <AuditWorkspace />,
    { ...testUser, roles: ['REVIEWER'], companyIds: ['C001', 'C002'] },
    '/audit?importId=' + batch,
  );
  expect(await screen.findByText('C001、C002')).toBeInTheDocument();
  expect(screen.getByText('上传批次')).toBeInTheDocument();
  expect(screen.queryByText('全局操作')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '清除批次筛选' }));
  expect(await screen.findByText('此授权范围暂无审计记录')).toBeInTheDocument();
});
it('edits exact user grants without sending a blank replacement password', async () => {
  server.use(
    http.put('*/api/admin/users/u-test', async ({ request }) => {
      const body = (await request.json()) as typeof account & { password?: string };
      if (
        body.password !== undefined ||
        body.companyIds.join() !== 'C001' ||
        body.modules.join() !== 'expense' ||
        body.displayName !== '合成账号修订'
      )
        return HttpResponse.json({ title: '提交未保留授权或错误重置密码' }, { status: 422 });
      return HttpResponse.json({ ...account, ...body });
    }),
  );
  renderApp(<UserWorkspace />, admin);
  expect(await screen.findByText('合成账号')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '编辑授权' }));
  await userEvent.clear(screen.getByLabelText('显示名称'));
  await userEvent.type(screen.getByLabelText('显示名称'), '合成账号修订');
  await userEvent.click(screen.getByRole('button', { name: '保存用户与授权' }));
  expect(await screen.findByText('用户与授权已保存')).toBeInTheDocument();
});
it('does not expose user management to non-admin reviewers', async () => {
  renderApp(<UserWorkspace />, { ...admin, roles: ['REVIEWER'] });
  expect(await screen.findByText('仅系统管理员可管理用户')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '新增用户' })).not.toBeInTheDocument();
});
it('applies audit filters on the server and shows scoped event evidence', async () => {
  server.use(
    http.get('*/api/audit-events', ({ request }) => {
      const url = new URL(request.url);
      return HttpResponse.json({
        items: [
          {
            id: 'event',
            actorId: 'u-test',
            action: url.searchParams.get('action') || 'MASTER_WRITE',
            module: 'expense',
            companyId: 'C001',
            targetType: 'rule',
            targetId: 'rule-test',
            occurredAt: '2025-12-01T00:00:00Z',
            details: { reason: '合成审计依据' },
          },
        ],
        total: 1,
        page: 1,
        pageSize: 50,
      });
    }),
  );
  renderApp(<AuditWorkspace />, { ...testUser, roles: ['REVIEWER'], modules: ['expense'] });
  expect(await screen.findByText('MASTER_WRITE')).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('操作类型'), 'MONTH_PUBLISH');
  expect(screen.getByText('MASTER_WRITE')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '查询审计' }));
  expect(await screen.findByText('MONTH_PUBLISH', { selector: 'td' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '查看审计依据' }));
  expect(await screen.findByText(/合成审计依据/)).toBeInTheDocument();
});
