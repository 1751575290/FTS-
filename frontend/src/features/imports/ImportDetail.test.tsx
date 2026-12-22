import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { ImportDetail } from './ImportDetail';
import { renderApp, testUser } from '../../test/render';
import { clearCsrf } from '../../api/client';
import { Route, Routes, useLocation } from 'react-router-dom';
import { FinancialModule } from '../analytics/FinancialModule';
const base = {
  id: 'batch-test',
  filename: 'synthetic.xlsx',
  templateId: 'expense-v1',
  templateVersion: '1',
  module: 'expense',
  dataset: 'expense',
  stage: 'VALIDATED',
  progress: 100,
  totalRows: 2,
  validRows: 1,
  errorRows: 1,
  warningRows: 0,
  createdAt: '2026-01-01T00:00:00Z',
  partitions: [{ companyId: 'C001', period: '2025-12' }],
  revisionOf: 'batch-old',
  expectedRevision: 'opaque-test',
  blockingReason: '含阻断错误，整个批次不能生效',
};
const server = setupServer(
  http.get('http://localhost:3000/api/auth/csrf', () =>
    HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' }),
  ),
  http.get('http://localhost:3000/api/imports/batch-test/preview', () =>
    HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 50 }),
  ),
  http.get('http://localhost:3000/api/imports/batch-test/issues', () =>
    HttpResponse.json({
      items: [
        {
          id: 'issue-test',
          severity: 'ERROR',
          code: 'ACCOUNT_CONFLICT',
          sheet: '费用',
          row: 3,
          column: 'D',
          field: 'accountCode',
          label: '科目编码',
          sourceValue: '001',
          message: '科目编码与路径冲突',
          suggestion: '核对原始科目编码后重新上传',
        },
      ],
      total: 1,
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
it('shows duplicate and new rows, then sends explicit overwrite consent before reporting success', async () => {
  let applied = false;
  let body: Record<string, unknown> = {};
  server.use(
    http.get('*/api/imports/batch-test', () =>
      HttpResponse.json({
        ...base,
        status: applied ? 'APPLIED' : 'READY',
        canApply: !applied,
        errorRows: 0,
        requiresOverwriteConfirmation: true,
        fieldLabels: { amount: '金额' },
        partitions: [
          { key: { companyId: 'C001', period: '2025-12' }, rowCount: 2, activeVersionId: 'old-version' },
        ],
      }),
    ),
    http.get('*/api/imports/batch-test/preview', () =>
      HttpResponse.json({
        items: [
          {
            id: 'dup',
            sheet: '数据',
            row: 2,
            sourceValues: { amount: '10.00' },
            normalizedValues: { amount: '10.00' },
            changeType: 'DUPLICATE',
            replacesPartition: true,
            importResult: applied ? 'SUCCESS' : 'PENDING',
          },
          {
            id: 'new',
            sheet: '数据',
            row: 3,
            sourceValues: { amount: '20.00' },
            normalizedValues: { amount: '20.00' },
            changeType: 'NEW',
            replacesPartition: false,
            importResult: applied ? 'SUCCESS' : 'PENDING',
          },
        ],
        total: 2,
        page: 1,
        pageSize: 50,
      }),
    ),
    http.get('*/api/imports/batch-test/existing', () =>
      HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 50 }),
    ),
    http.post('*/api/imports/batch-test/apply', async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      applied = true;
      return HttpResponse.json({ ...base, status: 'APPLIED', canApply: false });
    }),
  );
  renderApp(<ImportDetail batchId="batch-test" initialTab="preview" />);
  expect(await screen.findByText('重复数据', {}, { timeout: 3000 })).toBeInTheDocument();
  expect(screen.getByText('新增内容')).toBeInTheDocument();
  expect(applied).toBe(false);
  await userEvent.click(screen.getByRole('button', { name: '确认覆盖更新' }));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText('确认覆盖更新')).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole('button', { name: '确认覆盖并导入' }));
  await waitFor(() => expect(body).toEqual({ expectedRevision: 'opaque-test', overwriteConfirmed: true }));
  expect((await screen.findAllByText('导入成功')).length).toBeGreaterThan(0);
});
it.each([
  { dataset: 'account_chart', kind: '科目', values: { accountCode: '0100', accountName: '新科目' } },
  { dataset: 'fund_master', kind: '基金', values: { fundId: '0100', fundName: '新基金' } },
])(
  'shows the old master name and overwrite action for a new $dataset partition containing an existing code',
  async ({ dataset, kind, values }) => {
    const submitted: unknown[] = [];
    server.use(
      http.get('*/api/imports/batch-test', () =>
        HttpResponse.json({
          ...base,
          dataset,
          module: 'master',
          status: submitted.length ? 'APPLIED' : 'READY',
          canApply: !submitted.length,
          totalRows: 1,
          validRows: 1,
          errorRows: 0,
          warningRows: 1,
          requiresOverwriteConfirmation: true,
          partitions: [{ key: { reportingCompanyId: 'C001', referenceSetId: 'NEW' }, rowCount: 1 }],
        }),
      ),
      http.get('*/api/imports/batch-test/preview', () =>
        HttpResponse.json({
          items: [
            {
              id: 'new-reference',
              sheet: '数据',
              row: 2,
              sourceValues: values,
              normalizedValues: values,
              changeType: 'NEW',
              masterReplacement: '将覆盖' + kind + ' 0100 · 手工维护名称（第 1 版）',
            },
          ],
          total: 1,
          page: 1,
          pageSize: 50,
        }),
      ),
      http.post('*/api/imports/batch-test/apply', async ({ request }) => {
        submitted.push(await request.json());
        return HttpResponse.json({ ...base, dataset, status: 'APPLIED', canApply: false });
      }),
    );
    renderApp(<ImportDetail batchId="batch-test" initialTab="preview" />);
    expect(await screen.findByText(/手工维护名称/)).toBeInTheDocument();
    expect(screen.queryByText('新增内容')).not.toBeInTheDocument();
    expect(screen.getByText('新增参考集')).toBeInTheDocument();
    const confirm = screen.getByRole('button', { name: '确认覆盖更新' });
    await userEvent.click(confirm);
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(new RegExp('同一公司的同编码' + kind))).toBeInTheDocument();
    expect(submitted).toHaveLength(0);
    await userEvent.click(dialog.getByRole('button', { name: '确认覆盖并导入' }));
    await waitFor(() =>
      expect(submitted).toEqual([{ expectedRevision: 'opaque-test', overwriteConfirmed: true }]),
    );
    expect(await screen.findByText(new RegExp('已覆盖' + kind + ' 0100 · 手工维护名称'))).toBeInTheDocument();
  },
);
it('shows why automatic activation stopped and never applies from the detail screen on its own', async () => {
  let applied = false;
  server.use(
    http.get('*/api/imports/batch-test', () =>
      HttpResponse.json({
        ...base,
        status: applied ? 'APPLIED' : 'READY',
        canApply: !applied,
        errorRows: 0,
        requiresOverwriteConfirmation: false,
        failureCode: 'MONTH_LOCKED',
        failureMessage: '期间已锁定，请先重开',
      }),
    ),
    http.post('*/api/imports/batch-test/apply', async ({ request }) => {
      expect(await request.json()).toEqual({ expectedRevision: 'opaque-test', overwriteConfirmed: false });
      applied = true;
      return HttpResponse.json({ ...base, status: 'APPLIED', canApply: false });
    }),
  );
  renderApp(<ImportDetail batchId="batch-test" initialTab="preview" />);
  expect(await screen.findByText(/期间已锁定，请先重开/)).toBeInTheDocument();
  expect(applied).toBe(false);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
it('filters failed rows on the server and displays original bad values with their reasons', async () => {
  let filter = '';
  server.use(
    http.get('*/api/imports/batch-test', () =>
      HttpResponse.json({
        ...base,
        status: 'INVALID',
        canApply: false,
        canDownloadSource: false,
        canDownloadFeedback: false,
        canDownloadFailedRows: true,
        fieldLabels: { amount: '金额' },
      }),
    ),
    http.get('*/api/imports/batch-test/preview', ({ request }) => {
      filter = new URL(request.url).searchParams.get('result') || '';
      return HttpResponse.json({
        items: [
          {
            id: 'bad',
            sheet: '数据',
            row: 3,
            sourceValues: { amount: '错误金额' },
            normalizedValues: { amount: null },
            hasErrors: true,
            importResult: 'ERROR',
            errors: [{ code: 'DECIMAL', message: '金额必须为数字', suggestion: '修改原始金额' }],
          },
        ],
        total: 1,
        page: 1,
        pageSize: 50,
      });
    }),
  );
  renderApp(<ImportDetail batchId="batch-test" initialTab="preview" />);
  expect(await screen.findByText('错误金额')).toBeInTheDocument();
  expect(screen.getByText(/金额必须为数字/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('combobox', { name: '条目结果' }));
  await userEvent.click(await screen.findByText('失败条目', { selector: '.ant-select-item-option-content' }));
  await waitFor(() => expect(filter).toBe('errors'));
  expect(screen.getByRole('link', { name: '下载失败数据与原因' })).toHaveAttribute(
    'href',
    '/api/imports/batch-test/failures',
  );
});
it('opens an applied investment batch in its precise active dataset without a saved release or pinned version', async () => {
  server.use(
    http.get('*/api/imports/batch-test', () =>
      HttpResponse.json({
        ...base,
        module: 'investment',
        dataset: 'fund_position',
        status: 'APPLIED',
        canApply: false,
      }),
    ),
  );
  function Harness() {
    const location = useLocation();
    return (
      <>
        <ImportDetail batchId="batch-test" />
        <output aria-label="已生效明细路径">
          {location.pathname}
          {location.search}
        </output>
      </>
    );
  }
  renderApp(<Harness />);
  await userEvent.click(await screen.findByRole('button', { name: '查看已生效明细' }));
  expect(screen.getByLabelText('已生效明细路径')).toHaveTextContent(
    '/investment?tab=data&dataset=fund_position&scope=active',
  );
});
it('refreshes a still-fresh cached active result when opening an already applied batch', async () => {
  const columns = [{ key: 'projectName', label: '项目名称', type: 'string' }];
  const result = {
    items: [
      {
        id: 'fresh-row',
        batchId: 'batch-test',
        row: 2,
        sheet: '基金',
        values: { projectName: '最新生效基金项目' },
      },
    ],
    total: 1,
    page: 1,
    pageSize: 50,
    columns,
    totals: {},
    version: 'new-active',
    readiness: { status: 'READY' },
  };
  server.use(
    http.get('*/api/imports/batch-test', () =>
      HttpResponse.json({
        ...base,
        module: 'investment',
        dataset: 'fund_position',
        status: 'APPLIED',
        canApply: false,
      }),
    ),
    http.get('*/api/datasets', () =>
      HttpResponse.json([
        { id: 'fund_position', module: 'investment', name: '基金持仓明细', fields: columns },
      ]),
    ),
    http.get('*/api/templates', () => HttpResponse.json([])),
    http.post('*/api/datasets/fund_position/query', () => HttpResponse.json(result)),
  );
  const { client } = renderApp(
    <Routes>
      <Route path="/" element={<ImportDetail batchId="batch-test" />} />
      <Route path="/investment" element={<FinancialModule module="investment" />} />
    </Routes>,
  );
  client.setQueryData(
    ['rows', 'fund_position', { companyIds: [], filters: [], sort: [], page: 1, pageSize: 50 }],
    {
      ...result,
      items: [{ ...result.items[0], values: { projectName: '缓存旧基金项目' } }],
      version: 'old-active',
    },
  );
  await userEvent.click(await screen.findByRole('button', { name: '查看已生效明细' }));
  expect(await screen.findByText('最新生效基金项目')).toBeInTheDocument();
  expect(screen.queryByText('缓存旧基金项目')).not.toBeInTheDocument();
});
it.each([
  { status: 'READY', module: 'expense', modules: testUser.modules },
  { status: 'APPLIED', module: 'expense', modules: ['imports'] },
  { status: 'APPLIED', module: 'https://outside.invalid', modules: testUser.modules },
])(
  'does not expose a detail destination for unready or unauthorized scopes: %j',
  async ({ status, module, modules }) => {
    server.use(
      http.get('*/api/imports/batch-test', () =>
        HttpResponse.json({ ...base, status, module, canApply: false }),
      ),
    );
    renderApp(<ImportDetail batchId="batch-test" />, { ...testUser, modules });
    await screen.findByText('synthetic.xlsx');
    expect(screen.queryByRole('button', { name: '查看已生效明细' })).not.toBeInTheDocument();
  },
);
it('blocks activation for an invalid batch and gives correction and feedback paths', async () => {
  server.use(
    http.get('http://localhost:3000/api/imports/batch-test', () =>
      HttpResponse.json({ ...base, status: 'INVALID', canApply: false }),
    ),
  );
  renderApp(<ImportDetail batchId="batch-test" />);
  expect(await screen.findByText('科目编码与路径冲突')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '确认导入' })).toBeDisabled();
  expect(screen.getByRole('link', { name: /原始文件/ })).toHaveAttribute(
    'href',
    '/api/imports/batch-test/source',
  );
  expect(screen.getByRole('link', { name: '下载校验报告' })).toHaveAttribute(
    'href',
    '/api/imports/batch-test/feedback',
  );
  expect(screen.getByRole('link', { name: '上传修订版本' })).toHaveAttribute(
    'href',
    '/imports/new?revisionOf=batch-test&templateId=expense-v1',
  );
});

it.each([
  { canDownloadSource: false, canDownloadFeedback: false },
  { canDownloadSource: false, canDownloadFeedback: true },
  { canDownloadSource: true, canDownloadFeedback: false },
  { canDownloadSource: true, canDownloadFeedback: true },
])('honors independent server download grants %j while keeping issue evidence readable', async (grants) => {
  const restricted = !grants.canDownloadSource || !grants.canDownloadFeedback;
  server.use(
    http.get('http://localhost:3000/api/imports/batch-test', () =>
      HttpResponse.json({
        ...base,
        status: 'INVALID',
        canApply: false,
        ...grants,
        downloadBlockingReason: restricted ? '附属内容尚未确认公司范围，文件下载受限' : null,
      }),
    ),
  );
  renderApp(<ImportDetail batchId="batch-test" />);
  expect(await screen.findByText('科目编码与路径冲突')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '查看 费用 第 3 行' })).toBeEnabled();
  if (grants.canDownloadSource) {
    expect(screen.getByRole('link', { name: /原始文件/ })).toHaveAttribute(
      'href',
      '/api/imports/batch-test/source',
    );
  } else {
    expect(screen.getByRole('button', { name: /原始文件/ })).toBeDisabled();
    expect(screen.queryByRole('link', { name: /原始文件/ })).not.toBeInTheDocument();
  }
  if (grants.canDownloadFeedback) {
    expect(screen.getByRole('link', { name: '下载校验报告' })).toHaveAttribute(
      'href',
      '/api/imports/batch-test/feedback',
    );
  } else {
    expect(screen.getByRole('button', { name: '下载校验报告' })).toBeDisabled();
    expect(screen.queryByRole('link', { name: '下载校验报告' })).not.toBeInTheDocument();
  }
  if (restricted) expect(screen.getByText('附属内容尚未确认公司范围，文件下载受限')).toBeInTheDocument();
});
it('requires an explicit apply and sends the concurrency token before showing activated state', async () => {
  let applied = false;
  server.use(
    http.get('http://localhost:3000/api/imports/batch-test', () =>
      HttpResponse.json({
        ...base,
        errorRows: 0,
        status: applied ? 'APPLIED' : 'READY',
        canApply: !applied,
        blockingReason: null,
      }),
    ),
    http.post('http://localhost:3000/api/imports/batch-test/apply', async ({ request }) => {
      if (((await request.json()) as { expectedRevision: string }).expectedRevision !== 'opaque-test')
        return HttpResponse.json({ status: 409, code: 'STALE', title: '版本已变化' }, { status: 409 });
      applied = true;
      return HttpResponse.json({ ...base, status: 'APPLIED', canApply: false });
    }),
  );
  renderApp(<ImportDetail batchId="batch-test" />);
  await userEvent.click(await screen.findByRole('button', { name: '确认导入' }));
  await userEvent.click(await screen.findByRole('button', { name: '开始导入' }));
  expect(await screen.findByText('已生效')).toBeInTheDocument();
});
it('does not offer mutation actions to a viewer even when the batch is ready', async () => {
  server.use(
    http.get('http://localhost:3000/api/imports/batch-test', () =>
      HttpResponse.json({ ...base, status: 'READY', canApply: true }),
    ),
  );
  renderApp(<ImportDetail batchId="batch-test" />, { ...testUser, roles: ['VIEWER'] });
  expect(await screen.findByRole('button', { name: '确认导入' })).toBeDisabled();
});
it('drills from an issue to the exact source sheet and row', async () => {
  server.use(
    http.get('http://localhost:3000/api/imports/batch-test', () =>
      HttpResponse.json({ ...base, status: 'INVALID', canApply: false }),
    ),
    http.get('http://localhost:3000/api/imports/batch-test/preview', ({ request }) => {
      const url = new URL(request.url);
      if (url.searchParams.get('sheet') !== '费用' || url.searchParams.get('row') !== '3')
        return HttpResponse.json({ status: 422, code: 'ROW_REQUIRED', title: '需指定源行' }, { status: 422 });
      return HttpResponse.json({
        items: [
          {
            id: 'source-3',
            sheet: '费用',
            row: 3,
            sourceValues: { accountName: '测试来源科目' },
            normalizedValues: { accountName: null },
            hasErrors: true,
            hasWarnings: false,
          },
        ],
        total: 1,
        page: 1,
        pageSize: 1,
      });
    }),
  );
  renderApp(<ImportDetail batchId="batch-test" />);
  await userEvent.click(await screen.findByRole('button', { name: '查看 费用 第 3 行' }));
  expect(await screen.findByText('测试来源科目')).toBeInTheDocument();
});
it.each(['issues', 'preview'])('refreshes %s after validation reaches its final state', async (tab) => {
  let batchReads = 0;
  server.use(
    http.get('http://localhost:3000/api/imports/batch-test', () => {
      batchReads += 1;
      return HttpResponse.json({
        ...base,
        status: batchReads === 1 ? 'VALIDATING' : 'INVALID',
        canApply: false,
        errorRows: batchReads === 1 ? 0 : 1,
      });
    }),
    http.get('http://localhost:3000/api/imports/batch-test/issues', () =>
      HttpResponse.json({
        items:
          batchReads === 1
            ? []
            : [
                {
                  id: 'final-issue',
                  severity: 'ERROR',
                  code: 'BAD',
                  sheet: '费用',
                  row: 3,
                  column: 'D',
                  field: 'accountCode',
                  label: '科目编码',
                  sourceValue: '001',
                  message: '终态校验错误',
                  suggestion: '修订源文件',
                },
              ],
        total: batchReads === 1 ? 0 : 1,
        page: 1,
        pageSize: 50,
      }),
    ),
    http.get('http://localhost:3000/api/imports/batch-test/preview', () =>
      HttpResponse.json({
        items:
          batchReads === 1
            ? []
            : [
                {
                  id: 'final-source',
                  sheet: '费用',
                  row: 3,
                  sourceValues: { accountName: '终态来源科目' },
                  normalizedValues: { accountName: '终态来源科目' },
                  hasErrors: true,
                  hasWarnings: false,
                },
              ],
        total: batchReads === 1 ? 0 : 1,
        page: 1,
        pageSize: 50,
      }),
    ),
  );
  renderApp(<ImportDetail batchId="batch-test" />);
  await screen.findByText('校验中');
  if (tab === 'preview') await userEvent.click(screen.getByRole('tab', { name: '导入明细' }));
  expect(screen.queryByText(tab === 'issues' ? '终态校验错误' : '终态来源科目')).not.toBeInTheDocument();
  await screen.findByText('校验未通过', {}, { timeout: 3000 });
  expect(await screen.findByText(tab === 'issues' ? '终态校验错误' : '终态来源科目')).toBeInTheDocument();
});
