import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { useLocation } from 'react-router-dom';
import { renderApp } from '../../test/render';
import { ModuleImportActions } from './ModuleImportActions';
const template = {
  id: 'expense-v1',
  name: '费用模板',
  module: 'expense',
  dataset: 'expense',
  version: 1,
  status: 'ACTIVE',
  fields: [],
  partitionFields: ['companyId', 'period'],
};
const batch = {
  id: 'batch-inline',
  filename: 'synthetic.xlsx',
  templateId: 'expense-v1',
  templateVersion: 1,
  module: 'expense',
  dataset: 'expense',
  status: 'READY',
  canApply: true,
  expectedRevision: 'pinned-revision',
  partitions: [],
  progress: 100,
  totalRows: 2,
  createdAt: '2026-12-18T00:00:00Z',
};
const server = setupServer(
  http.get('*/api/datasets', () => HttpResponse.json([])),
  http.get('*/api/exports', () => HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 50 })),
  http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' })),
  http.get('*/api/templates', () => HttpResponse.json([template])),
  http.get('*/api/templates/expense-v1', () => HttpResponse.json(template)),
  http.get('*/api/imports/batch-inline/issues', () =>
    HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 50 }),
  ),
  http.get('*/api/imports/batch-inline/preview', () =>
    HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 50 }),
  ),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
it('requests server-side activation before closing the upload dialog during validation', async () => {
  let autoApply: FormDataEntryValue | null = null;
  const pending = { ...batch, status: 'VALIDATING', canApply: false, stage: 'VALIDATING', progress: 80 };
  server.use(
    http.post('*/api/imports', async ({ request }) => {
      autoApply = (await request.formData()).get('autoApplyNew');
      return HttpResponse.json(pending, { status: 202 });
    }),
    http.get('*/api/imports/batch-inline', () => HttpResponse.json(pending)),
  );
  renderApp(<ModuleImportActions module="expense" dataset="expense" />);
  await userEvent.click(await screen.findByRole('button', { name: '导入数据' }));
  const dialog = within(await screen.findByRole('dialog'));
  await dialog.findByRole('link', { name: '下载模板与示例' });
  await userEvent.upload(
    dialog.getByLabelText('选择 Excel 文件'),
    new File(['synthetic'], 'synthetic.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  );
  await userEvent.click(dialog.getByRole('button', { name: '上传并导入' }));
  await dialog.findByText('synthetic.xlsx');
  await userEvent.click(dialog.getByRole('button', { name: '关闭导入导出' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(autoApply).toBe('true');
});
it('uploads, reviews and explicitly applies a batch in a dialog without leaving the current feature, and revises in place', async () => {
  let applied = false;
  let revision: FormData | undefined;
  const uploadedBodies: string[] = [];
  server.use(
    http.post('*/api/imports', async ({ request }) => {
      uploadedBodies.push(await request.clone().text());
      revision = await request.formData();
      return HttpResponse.json(batch, { status: 202 });
    }),
    http.get('*/api/imports/batch-inline', () =>
      HttpResponse.json({ ...batch, status: applied ? 'APPLIED' : 'READY', canApply: !applied }),
    ),
    http.post('*/api/imports/batch-inline/apply', async ({ request }) => {
      expect(await request.json()).toEqual({
        expectedRevision: 'pinned-revision',
        overwriteConfirmed: false,
      });
      applied = true;
      return HttpResponse.json({ ...batch, status: 'APPLIED', canApply: false });
    }),
  );
  function Harness() {
    return (
      <>
        <ModuleImportActions module="expense" dataset="expense" />
        <output aria-label="所在功能">{useLocation().pathname}</output>
      </>
    );
  }
  renderApp(<Harness />);
  await userEvent.click(await screen.findByRole('button', { name: '导入数据' }));
  const dialog = within(await screen.findByRole('dialog'));
  await userEvent.upload(
    dialog.getByLabelText('选择 Excel 文件'),
    new File(['synthetic'], 'synthetic.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  );
  expect(dialog.getByRole('radio', { name: '导入' })).toBeChecked();
  await userEvent.click(dialog.getByRole('radio', { name: '导出' }).closest('label')!);
  await dialog.findByText('当前条件下暂无导出记录');
  await userEvent.click(dialog.getByRole('radio', { name: '导入' }).closest('label')!);
  expect(dialog.getByText(/synthetic\.xlsx ·/)).toBeInTheDocument();
  expect(dialog.getByRole('button', { name: '上传并导入' })).toBeEnabled();
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  await userEvent.click(dialog.getByRole('button', { name: '上传并导入' }));

  await dialog.findByText('synthetic.xlsx');
  expect(applied).toBe(false);
  await userEvent.click(dialog.getByRole('button', { name: '确认导入' }));
  const confirm = within(
    screen
      .getAllByRole('dialog')
      .find((element) => element !== dialog.getByText('synthetic.xlsx').closest('[role=dialog]'))!,
  );
  await userEvent.click(confirm.getByRole('button', { name: '开始导入' }));
  await dialog.findByRole('button', { name: '查看已生效明细' });
  expect(screen.getByLabelText('所在功能')).toHaveTextContent(/^\/$/);
  await userEvent.click(dialog.getByRole('button', { name: '上传修订版本' }));
  await dialog.findByText('修订批次：batch-inline');
  await userEvent.upload(
    dialog.getByLabelText('选择 Excel 文件'),
    new File(['revision'], 'revision.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  );
  await userEvent.click(dialog.getByRole('button', { name: '上传并导入' }));
  await dialog.findByText('synthetic.xlsx');
  expect(revision?.get('revisionOf')).toBe('batch-inline');
  expect(revision?.get('templateVersion')).toBe('1');
  expect(uploadedBodies).toHaveLength(2);
  expect(uploadedBodies[0]).toContain('filename="synthetic.xlsx"');
  expect(uploadedBodies[0]).toContain('\r\n\r\nsynthetic\r\n');
  expect(uploadedBodies[1]).toContain('filename="revision.xlsx"');
  expect(uploadedBodies[1]).toContain('\r\n\r\nrevision\r\n');
  expect(screen.getByLabelText('所在功能')).toHaveTextContent(/^\/$/);
});
