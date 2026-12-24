import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { MasterPage } from './MasterPage';
import { renderApp, testUser } from '../../test/render';
import { clearCsrf } from '../../api/client';
const server = setupServer(
  http.get('http://localhost:3000/api/auth/csrf', () =>
    HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' }),
  ),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  server.resetHandlers();
  clearCsrf();
});
afterAll(() => server.close());
it('creates an effective revision with a reason and preserves existing supplemental fields', async () => {
  let saved = false;
  server.use(
    http.get('http://localhost:3000/api/master/projects', () =>
      HttpResponse.json({
        items: [
          {
            id: '001',
            companyId: 'C001',
            type: 'projects',
            name: saved ? '项目修订' : '原项目',
            version: saved ? 2 : 1,
            data: { alias: '原别名', externalCode: 'X-01' },
            reason: '初始',
            effectiveFrom: '2025-01-01',
            createdAt: '2025-01-01',
          },
        ],
        total: 1,
        page: 1,
        pageSize: 50,
      }),
    ),
    http.put('http://localhost:3000/api/master/projects/001', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      if (
        body.expectedVersion !== 1 ||
        body.reason !== '经核对后修订' ||
        JSON.stringify(body.data) !== '{"alias":"原别名","externalCode":"X-01"}'
      )
        return HttpResponse.json(
          { status: 422, code: 'INVALID_REVISION', title: '修订字段丢失' },
          { status: 422 },
        );
      saved = true;
      return HttpResponse.json({ id: '001', ...body, version: 2 });
    }),
  );
  renderApp(<MasterPage type="projects" />);
  await userEvent.click(await screen.findByRole('button', { name: '编辑版本' }));
  const dialog = within(screen.getByRole('dialog'));
  await userEvent.clear(dialog.getByLabelText('名称'));
  await userEvent.type(dialog.getByLabelText('名称'), '项目修订');
  await userEvent.type(dialog.getByLabelText('变更原因'), '经核对后修订');
  await userEvent.click(dialog.getByRole('button', { name: '保存新版本' }));
  expect(await screen.findByText('项目修订', { selector: 'td' })).toBeInTheDocument();
});
it('shows the selected company history when two companies share a master code', async () => {
  const record = (companyId: string) => ({
    id: '001',
    companyId,
    type: 'projects',
    name: `${companyId} 项目`,
    version: 1,
    data: {},
    reason: `${companyId} 历史依据`,
    effectiveFrom: '2025-01-01',
    createdAt: '2025-01-01',
  });
  server.use(
    http.get('http://localhost:3000/api/master/projects', ({ request }) => {
      const companyId = new URL(request.url).searchParams.get('companyId')!;
      return HttpResponse.json({ items: [record(companyId)], total: 1, page: 1, pageSize: 50 });
    }),
    http.get('http://localhost:3000/api/master/projects/001/versions', ({ request }) => {
      const companyId = new URL(request.url).searchParams.get('companyId')!;
      return HttpResponse.json({ items: [record(companyId)], total: 1, page: 1, pageSize: 50 });
    }),
  );
  renderApp(<MasterPage type="projects" />, { ...testUser, companyIds: ['C001', 'C002'] });
  await userEvent.click(await screen.findByRole('button', { name: '版本记录' }));
  expect(await screen.findByText('C001 历史依据')).toBeInTheDocument();
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
  await userEvent.click(screen.getByRole('combobox', { name: '公司' }));
  await userEvent.click(await screen.findByText('C002', { selector: '.ant-select-item-option-content' }));
  await screen.findByText('C002 项目', { selector: 'td' });
  await userEvent.click(screen.getByRole('button', { name: '版本记录' }));
  expect(await screen.findByText('C002 历史依据')).toBeInTheDocument();
  expect(screen.queryByText('C001 历史依据')).not.toBeInTheDocument();
});

it('resets the master search and returns to the first page', async () => {
  const queries: string[] = [];
  server.use(
    http.get('http://localhost:3000/api/master/projects', ({ request }) => {
      queries.push(new URL(request.url).searchParams.get('query') || '');
      return HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 50 });
    }),
  );
  renderApp(<MasterPage type="projects" />);
  const search = await screen.findByRole('textbox', { name: '编码 / 名称' });
  await userEvent.type(search, '项目');
  await userEvent.click(screen.getByRole('button', { name: /查\s*询/ }));
  await waitFor(() => expect(queries).toContain('项目'));

  await userEvent.click(screen.getByRole('button', { name: /重\s*置/ }));
  expect(search).toHaveValue('');
  expect(queries).toContain('项目');
});
