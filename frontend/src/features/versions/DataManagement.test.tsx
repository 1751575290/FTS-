import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { renderApp, testUser } from '../../test/render';
import { DataManagement } from './DataManagement';

const history = {
  id: 'v1',
  dataset: 'revenue_cost',
  datasetName: '收入成本明细',
  module: 'revenue',
  versionNumber: 1,
  operation: 'IMPORT',
  publishedAt: '2026-01-01T00:00:00Z',
  publishedByName: '合成发布人',
  rowCount: 2,
  companies: [{ id: 'C001', name: '合成公司' }],
  periods: ['2025-12'],
  status: 'HISTORICAL',
  canDelete: true,
  canRestore: true,
};
let listRequests: string[] = [];
let mutation: unknown;
let pinnedQuery: unknown;
const server = setupServer(
  http.get('http://localhost:3000/api/datasets', () =>
    HttpResponse.json([
      { id: 'revenue_cost', name: '收入成本明细', module: 'revenue', fields: [] },
      { id: 'expense', name: '费用明细', module: 'expense', fields: [] },
    ]),
  ),
  http.get('http://localhost:3000/api/data-versions', ({ request }) => {
    listRequests.push(request.url);
    return HttpResponse.json({
      items: [
        { ...history, id: 'v2', versionNumber: 2, status: 'ACTIVE', canDelete: false, canRestore: false },
        history,
      ],
      total: 2,
      page: 1,
      pageSize: 20,
    });
  }),
  http.get('http://localhost:3000/api/data-versions/v1', () =>
    HttpResponse.json({
      ...history,
      expectedRevision: 'revision-before-confirm',
      scopes: [{ company_id: 'C001', company_name: '合成公司', period: '2025-12', rowCount: 2 }],
      query: {
        companyIds: ['C001'],
        versionIds: ['source-v1'],
        filters: [],
        sort: [],
        page: 1,
        pageSize: 50,
      },
    }),
  ),
  http.post('http://localhost:3000/api/datasets/revenue_cost/query', async ({ request }) => {
    pinnedQuery = await request.json();
    return HttpResponse.json({
      items: [{ id: 'row1', values: { amount: '10.10' }, batchId: 'batch1', sheet: '明细', row: 2 }],
      columns: [{ key: 'amount', label: '金额', type: 'decimal' }],
      total: 1,
      page: 1,
      pageSize: 50,
      totals: {},
      version: 'source-v1',
    });
  }),
  http.get('http://localhost:3000/api/auth/csrf', () =>
    HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' }),
  ),
  http.post('http://localhost:3000/api/data-versions/v1/restore', async ({ request }) => {
    mutation = await request.json();
    return HttpResponse.json({ ...history, id: 'v3', versionNumber: 3, status: 'ACTIVE' });
  }),
  http.post('http://localhost:3000/api/data-versions/delete', async ({ request }) => {
    mutation = await request.json();
    return HttpResponse.json(
      { code: 'VERSION_ACTIVE', detail: '版本状态已变化，请刷新后重试', status: 409 },
      { status: 409 },
    );
  }),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  server.resetHandlers();
  listRequests = [];
  mutation = undefined;
  pinnedQuery = undefined;
});
afterAll(() => server.close());

it('lists publication metadata and changes server scope when switching business tabs', async () => {
  renderApp(<DataManagement />);
  expect(await screen.findByText('V2')).toBeInTheDocument();
  expect(screen.getAllByText('合成发布人')).toHaveLength(2);
  await userEvent.click(screen.getByRole('tab', { name: '费用管理' }));
  await waitFor(() => expect(listRequests.at(-1)).toContain('module=expense'));
});
it('pins historical detail and confirms restore with the freshly loaded revision', async () => {
  renderApp(<DataManagement />);
  const row = (await screen.findByText('V1')).closest('tr')!;
  await userEvent.click(within(row).getByRole('button', { name: '查看明细' }));
  expect(await screen.findByText('10.10')).toBeInTheDocument();
  expect(pinnedQuery).toMatchObject({ companyIds: ['C001'], versionIds: ['source-v1'] });
  await userEvent.click(screen.getByRole('button', { name: '恢复为当前数据' }));
  const dialog = (await screen.findByText('确认恢复版本')).closest<HTMLElement>('[role="dialog"]')!;
  expect(within(dialog).getByRole('button', { name: '确认恢复' })).toBeDisabled();
  await userEvent.type(within(dialog).getByLabelText('恢复理由'), '确认合成历史数据');
  await userEvent.click(within(dialog).getByRole('button', { name: '确认恢复' }));
  await waitFor(() =>
    expect(mutation).toEqual({ expectedRevision: 'revision-before-confirm', reason: '确认合成历史数据' }),
  );
  expect(await screen.findByText('已恢复为新版本 V3')).toBeInTheDocument();
});
it('requires a deletion reason, excludes active versions and retains selection on atomic failure', async () => {
  renderApp(<DataManagement />);
  const active = (await screen.findByText('V2')).closest('tr')!;
  expect(within(active).getByRole('checkbox')).toBeDisabled();
  const row = screen.getByText('V1').closest('tr')!;
  await userEvent.click(within(row).getByRole('checkbox'));
  await userEvent.click(screen.getByRole('button', { name: '批量删除（1）' }));
  const dialog = (await screen.findByText('删除数据版本')).closest<HTMLElement>('[role="dialog"]')!;
  expect(within(dialog).getByRole('button', { name: '确认删除' })).toBeDisabled();
  await userEvent.type(within(dialog).getByLabelText('删除理由'), '合成清理理由');
  await userEvent.click(within(dialog).getByRole('button', { name: '确认删除' }));
  expect(await within(dialog).findByText('版本状态已变化，请刷新后重试')).toBeInTheDocument();
  expect(mutation).toEqual({ ids: ['v1'], reason: '合成清理理由' });
  expect(within(row).getByRole('checkbox')).toBeChecked();
});
it('keeps read-only users from seeing mutation controls even if stale metadata permits writing', async () => {
  renderApp(<DataManagement />, { ...testUser, roles: ['VIEWER'] });
  await screen.findByText('V1');
  expect(screen.queryByRole('button', { name: /批量删除/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '删除' })).not.toBeInTheDocument();
});
