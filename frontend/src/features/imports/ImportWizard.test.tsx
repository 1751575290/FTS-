import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { ImportWizard } from './ImportWizard';
import { renderApp, testUser } from '../../test/render';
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
it('opens the result workflow immediately after upload and never supplies a default company', async () => {
  const showBatch = vi.fn();
  let sentCompany: FormDataEntryValue | null = null;
  server.use(
    http.post('*/api/imports', async ({ request }) => {
      sentCompany = (await request.formData()).get('companyId');
      return HttpResponse.json({ id: 'new-result', status: 'QUEUED' }, { status: 202 });
    }),
  );
  renderApp(<ImportWizard initialTemplate="expense-v1" embedded onViewBatch={showBatch} />);
  await screen.findByRole('link', { name: '下载模板与示例' });
  expect(screen.queryByRole('combobox', { name: '默认公司' })).not.toBeInTheDocument();
  await userEvent.upload(
    screen.getByLabelText('选择 Excel 文件'),
    new File(['synthetic'], 'result.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  );
  await userEvent.click(screen.getByRole('button', { name: '上传并导入' }));
  await waitFor(() => expect(showBatch).toHaveBeenCalledWith('new-result'));
  expect(sentCompany).toBeNull();
});
it('requests new-data-only activation for corrections and identifies the prior batch without overwrite consent', async () => {
  server.use(
    http.post('http://localhost:3000/api/imports', async ({ request }) => {
      const form = await request.formData();
      if (
        form.get('templateId') !== 'expense-v1' ||
        form.get('templateVersion') !== '1' ||
        form.get('revisionOf') !== 'batch-old' ||
        form.get('autoApplyNew') !== 'true' ||
        form.has('overwriteConfirmed') ||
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
  const showResult = vi.fn();
  renderApp(<ImportWizard initialTemplate="expense-v1" revisionOf="batch-old" onViewBatch={showResult} />);
  expect(await screen.findByText('修订批次：batch-old')).toBeInTheDocument();
  await userEvent.upload(
    screen.getByLabelText('选择 Excel 文件'),
    new File(['synthetic fixture only'], 'synthetic.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  );
  await userEvent.click(screen.getByRole('button', { name: '上传并导入' }));
  await waitFor(() => expect(showResult).toHaveBeenCalledWith('batch-new'));
});
const fundTemplate = {
  ...template,
  id: 'fund-current-7',
  name: '基金持仓现行模板',
  module: 'investment',
  dataset: 'fund_position',
  version: 7,
};
it('loads a scoped authorized template from the URL and returns to its current active dataset', async () => {
  server.use(
    http.get('*/api/templates', () =>
      HttpResponse.json([
        template,
        fundTemplate,
        { ...fundTemplate, id: 'fund-old', name: '停用基金模板', status: 'DISABLED' },
      ]),
    ),
    http.get('*/api/templates/fund-current-7', () => HttpResponse.json(fundTemplate)),
    http.post('*/api/imports', async ({ request }) => {
      const body = await request.formData();
      if (body.get('templateId') !== 'fund-current-7' || body.get('templateVersion') !== '7')
        return HttpResponse.json({ title: '选错投资模板版本' }, { status: 422 });
      return HttpResponse.json({ id: 'fund-batch', status: 'QUEUED' }, { status: 202 });
    }),
  );
  const showResult = vi.fn();
  renderApp(<ImportWizard module="investment" initialTemplate="fund-current-7" onViewBatch={showResult} />);
  expect(await screen.findByRole('link', { name: '返回投资与基金明细' })).toHaveAttribute(
    'href',
    '/investment?tab=data&dataset=fund_position&scope=active',
  );
  await userEvent.click(screen.getByRole('combobox', { name: '数据模板' }));
  expect(
    await screen.findByText('基金持仓现行模板 · v7', { selector: '.ant-select-item-option-content' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByText('费用明细标准模板 · v1', { selector: '.ant-select-item-option-content' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByText('停用基金模板 · v7', { selector: '.ant-select-item-option-content' }),
  ).not.toBeInTheDocument();
  await userEvent.keyboard('{Escape}');
  await userEvent.upload(
    screen.getByLabelText('选择 Excel 文件'),
    new File(['synthetic'], 'fund.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  );
  await userEvent.click(screen.getByRole('button', { name: '上传并导入' }));
  await waitFor(() => expect(showResult).toHaveBeenCalledWith('fund-batch'));
});
it.each([
  { module: 'investment', initialTemplate: 'expense-v1', user: testUser },
  { module: 'investment', initialTemplate: 'fund-disabled', user: testUser },
  { module: 'https://outside.invalid', initialTemplate: 'fund-current-7', user: testUser },
  {
    module: 'investment',
    initialTemplate: 'fund-current-7',
    user: { ...testUser, modules: ['imports', 'expense'] },
  },
])(
  'blocks an invalid or out-of-scope initial selection: $module / $initialTemplate',
  async ({ module, initialTemplate, user }) => {
    let manifestRequested = false;
    server.use(
      http.get('*/api/templates', () =>
        HttpResponse.json([
          template,
          fundTemplate,
          { ...fundTemplate, id: 'fund-disabled', status: 'DISABLED' },
        ]),
      ),
      http.get('*/api/templates/:templateId', () => {
        manifestRequested = true;
        return HttpResponse.json(fundTemplate);
      }),
    );
    renderApp(<ImportWizard module={module} initialTemplate={initialTemplate} />, user);
    expect(await screen.findByText(/此入口的模板不可用|当前模块未获授权/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '上传并导入' })).toBeDisabled();
    expect(screen.queryByRole('link', { name: '返回投资与基金明细' })).not.toBeInTheDocument();
    await waitFor(() => expect(manifestRequested).toBe(false));
  },
);
it.each([
  { ...testUser, roles: ['VIEWER'] },
  { ...testUser, modules: ['expense'] },
])('disables upload without both write and imports permission: %j', async (user) => {
  renderApp(<ImportWizard module="expense" initialTemplate="expense-v1" />, user);
  await screen.findByText('导入财务数据');
  expect(screen.getByLabelText('选择 Excel 文件')).toBeDisabled();
  expect(screen.getByRole('button', { name: '上传并导入' })).toBeDisabled();
});
