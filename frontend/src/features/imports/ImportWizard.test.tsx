import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { ImportWizard } from './ImportWizard';
import { renderApp } from '../../test/render';
import { clearCsrf } from '../../api/client';
const template = {
  id: 'expense-v1',
  name: '费用明细标准模板',
  module: 'expense',
  dataset: 'expense',
  version: 1,
  description: '合成测试模板',
  status: 'ACTIVE',
  fieldCount: 2,
  fields: [{ key: 'amount', label: '报表金额', type: 'decimal', required: true, sourceColumn: 2 }],
  partitionFields: ['companyId', 'period'],
  instructions: ['保留所有来源字段'],
};
const server = setupServer(
  http.get('http://localhost:3000/api/auth/csrf', () =>
    HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' }),
  ),
  http.get('http://localhost:3000/api/templates', () => HttpResponse.json([template])),
  http.get('http://localhost:3000/api/templates/expense-v1', () => HttpResponse.json(template)),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  server.resetHandlers();
  clearCsrf();
});
afterAll(() => server.close());
it('uploads a correction with its fixed template version and previous batch without auto-apply', async () => {
  server.use(
    http.post('http://localhost:3000/api/imports', async ({ request }) => {
      const form = await request.formData();
      if (
        form.get('templateId') !== 'expense-v1' ||
        form.get('templateVersion') !== '1' ||
        form.get('revisionOf') !== 'batch-old' ||
        !form.get('file') ||
        !request.headers.get('Idempotency-Key')
      )
        return HttpResponse.json(
          { status: 422, code: 'INVALID_UPLOAD', title: '修订元数据缺失' },
          { status: 422 },
        );
      return HttpResponse.json({ id: 'batch-new', status: 'QUEUED' }, { status: 202 });
    }),
  );
  renderApp(<ImportWizard initialTemplate="expense-v1" revisionOf="batch-old" />);
  expect(await screen.findByText('修订批次：batch-old')).toBeInTheDocument();
  await userEvent.upload(
    screen.getByLabelText('选择 Excel 文件'),
    new File(['synthetic fixture only'], 'synthetic.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  );
  await userEvent.click(screen.getByRole('button', { name: '上传并校验' }));
  expect(await screen.findByText('文件已接收，校验任务已创建')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '查看校验进度' })).toHaveAttribute('href', '/imports/batch-new');
});
