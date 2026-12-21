import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { PendingImportNotice } from './PendingImportNotice';
import { DataBrowser } from '../datasets/DataBrowser';
import { renderApp, testUser } from '../../test/render';
import { clearCsrf } from '../../api/client';

const batch = {
  id: 'candidate',
  filename: 'synthetic-source.xlsx',
  templateId: 'revenue_cost-v1',
  templateVersion: 1,
  module: 'revenue',
  dataset: 'revenue_cost',
  status: 'INVALID',
  stage: 'FINISHED',
  progress: 100,
  totalRows: 2,
  validRows: 1,
  errorRows: 1,
  warningRows: 0,
  createdAt: '2026-12-18T00:00:00Z',
  partitions: [],
  canApply: false,
  blockingReason: '公司编码缺失，整批待更正',
  canDownloadSource: false,
};
const server = setupServer(
  http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' })),
  http.get('*/api/views', () => HttpResponse.json([])),
  http.post('*/api/datasets/revenue_cost/query', () =>
    HttpResponse.json({
      items: [],
      total: 0,
      page: 1,
      pageSize: 50,
      columns: [],
      totals: {},
      readiness: { status: 'NO_DATA' },
    }),
  ),
  http.get('*/api/imports', () => HttpResponse.json({ items: [batch], total: 1, page: 1, pageSize: 50 })),
  http.get('*/api/imports/candidate', () => HttpResponse.json(batch)),
  http.get('*/api/imports/candidate/issues', () =>
    HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 50 }),
  ),
  http.get('*/api/imports/candidate/preview', () =>
    HttpResponse.json({
      items: [
        {
          id: 'row-1',
          sheet: '数据',
          row: 2,
          normalizedValues: { companyName: '合成待校验公司', amount: '12.30' },
          sourceValues: { amount: '12.30' },
        },
      ],
      total: 2,
      page: 1,
      pageSize: 50,
    }),
  ),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  server.resetHandlers();
  clearCsrf();
});
afterAll(() => server.close());

it('opens unactivated rows directly in the unified transfer dialog without enabling apply', async () => {
  renderApp(<DataBrowser module="revenue" datasetId="revenue_cost" fields={[]} />);
  await userEvent.click(await screen.findByRole('button', { name: '查看待生效明细' }));
  const dialog = await screen.findByRole('dialog', {}, { timeout: 10000 });
  expect(within(dialog).getByText('导入导出')).toBeInTheDocument();
  expect(await within(dialog).findByText('合成待校验公司')).toBeInTheDocument();
  expect(within(dialog).getByRole('tab', { name: '导入明细' })).toHaveAttribute('aria-selected', 'true');
  expect(within(dialog).getByText('公司编码缺失，整批待更正')).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: '确认导入' })).toBeDisabled();
}, 20000);

it('refreshes a processing batch when validation finishes', async () => {
  let ready = false;
  server.use(
    http.get('*/api/imports', () =>
      HttpResponse.json({ items: [{ ...batch, status: ready ? 'INVALID' : 'QUEUED' }], total: 1 }),
    ),
  );
  const { client } = renderApp(<PendingImportNotice module="revenue" dataset="revenue_cost" />);
  await waitFor(() =>
    expect(client.getQueryState(['imports', 'pending-notice', 'revenue', 'revenue_cost'])?.status).toBe(
      'success',
    ),
  );
  expect(screen.queryByRole('button', { name: '查看待生效明细' })).not.toBeInTheDocument();
  ready = true;
  expect(
    await screen.findByRole('button', { name: '查看待生效明细' }, { timeout: 7000 }),
  ).toBeInTheDocument();
}, 10000);

it('keeps an opened preview visible when a newer revision starts processing', async () => {
  const { client } = renderApp(<PendingImportNotice module="revenue" dataset="revenue_cost" />);
  await userEvent.click(await screen.findByRole('button', { name: '查看待生效明细' }));
  const dialog = await screen.findByRole('dialog', { name: '导入导出' }, { timeout: 10000 });
  expect(await within(dialog).findByText('合成待校验公司')).toBeInTheDocument();
  server.use(
    http.get('*/api/imports', () =>
      HttpResponse.json({ items: [{ ...batch, id: 'revision', status: 'QUEUED' }, batch], total: 2 }),
    ),
  );
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['imports', 'pending-notice'] });
  });
  await waitFor(() => expect(screen.queryByText('有待生效的导入数据 · 2 行')).not.toBeInTheDocument());
  expect(screen.getByRole('dialog', { name: '导入导出' })).toBeInTheDocument();
  expect(screen.getByText('合成待校验公司')).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole('button', { name: '关闭导入导出' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '导入导出' })).not.toBeInTheDocument());
}, 20000);

it('does not suggest an old invalid batch after a newer applied batch', async () => {
  server.use(
    http.get('*/api/imports', () =>
      HttpResponse.json({ items: [{ ...batch, id: 'latest', status: 'APPLIED' }, batch], total: 2 }),
    ),
  );
  const { client } = renderApp(<PendingImportNotice module="revenue" dataset="revenue_cost" />);
  await waitFor(() =>
    expect(client.getQueryState(['imports', 'pending-notice', 'revenue', 'revenue_cost'])?.status).toBe(
      'success',
    ),
  );
  expect(screen.queryByRole('button', { name: '查看待生效明细' })).not.toBeInTheDocument();
});

it('does not request or reveal imports without import module permission', async () => {
  let calls = 0;
  server.use(
    http.get('*/api/imports', () => {
      calls++;
      return HttpResponse.json({ items: [batch], total: 1 });
    }),
  );
  renderApp(<PendingImportNotice module="revenue" dataset="revenue_cost" />, {
    ...testUser,
    modules: ['revenue'],
  });
  await new Promise((resolve) => setTimeout(resolve, 40));
  expect(calls).toBe(0);
  expect(screen.queryByRole('button', { name: '查看待生效明细' })).not.toBeInTheDocument();
});
