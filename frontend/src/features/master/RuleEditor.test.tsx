import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { RuleEditor } from './RuleEditor';
import { renderApp } from '../../test/render';
import { clearCsrf } from '../../api/client';
const record = {
  id: 'revenue-classification',
  companyId: 'C001',
  type: 'rules',
  name: '收入分类口径',
  version: 2,
  data: {
    status: 'ACTIVE',
    revenueCategories: ['收入'],
    costCategories: ['成本'],
    revenueSign: 1,
    costSign: 1,
    allocation: { rate: '0.125000000000000001', source: ['exact', 'reviewed'] },
  },
  reason: '历史依据',
  effectiveFrom: '2025-01-01',
  createdAt: '2025-01-01',
};
const server = setupServer(
  http.get('http://localhost:3000/api/auth/csrf', () =>
    HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' }),
  ),
  http.get('http://localhost:3000/api/datasets', () =>
    HttpResponse.json([
      { id: 'expense', name: '费用', module: 'expense', fields: [] },
      { id: 'revenue_cost', name: '收入成本', module: 'revenue', fields: [] },
    ]),
  ),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  server.resetHandlers();
  clearCsrf();
});
afterAll(() => server.close());
it('names overlapping categories and prevents activation before submitting a new version', async () => {
  const close = vi.fn();
  const write = vi.fn(() => HttpResponse.json(record));
  server.use(http.put('*/api/master/rules/revenue-classification', write));
  renderApp(<RuleEditor record={record} companyId="C001" onClose={close} />);
  await userEvent.type(screen.getByRole('combobox', { name: '成本分类' }), '收入{Enter}');
  await userEvent.type(screen.getByLabelText('变更原因'), '核准分类');
  await userEvent.click(screen.getByRole('button', { name: '保存规则新版本' }));
  expect(await screen.findByText(/分类重复.*「收入」/)).toBeInTheDocument();
  expect(write).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
});
it('revises exact classification arrays and nested decimal-string configuration with a reason', async () => {
  const close = vi.fn();
  server.use(
    http.put('http://localhost:3000/api/master/rules/revenue-classification', async ({ request }) => {
      const body = (await request.json()) as {
        expectedVersion: number;
        data: typeof record.data & { bands: unknown[]; counts: number[] };
        reason: string;
      };
      if (
        body.expectedVersion !== 2 ||
        body.reason !== '核准分类及分摊依据' ||
        body.data.revenueCategories.join('|') !== '收入|新收入' ||
        body.data.allocation.rate !== '0.125000000000000001' ||
        JSON.stringify(body.data.bands) !== '[{"limit":"9007199254740993.01"}]' ||
        JSON.stringify(body.data.counts) !== '[0,-1,9007199254740991]'
      )
        return HttpResponse.json(
          { status: 422, code: 'LOSSY_RULE', title: '规则配置丢失或精度改变' },
          { status: 422 },
        );
      return HttpResponse.json({ ...record, ...body, version: 3 });
    }),
  );
  renderApp(<RuleEditor record={record} companyId="C001" onClose={close} />);
  await userEvent.type(screen.getByRole('combobox', { name: '收入分类' }), '新收入{Enter}');
  fireEvent.change(screen.getByLabelText('补充规则配置'), {
    target: {
      value:
        '{"allocation":{"rate":"0.125000000000000001","source":["exact","reviewed"]},"bands":[{"limit":"9007199254740993.01"}],"counts":[0,-1,9007199254740991]}',
    },
  });
  await userEvent.type(screen.getByLabelText('变更原因'), '核准分类及分摊依据');
  await userEvent.click(screen.getByRole('button', { name: '保存规则新版本' }));
  await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
});
it.each(['0.125', '0.99999999999999999', '1e-400', '9007199254740993', '-0.00000000000000000001'])(
  'rejects the exact unquoted numeric token %s before parsing or sending a nested financial rule',
  async (token) => {
    let writes = 0;
    server.use(
      http.put('http://localhost:3000/api/master/rules/revenue-classification', () => {
        writes++;
        return HttpResponse.json(record);
      }),
    );
    renderApp(<RuleEditor record={record} companyId="C001" onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText('补充规则配置'), {
      target: { value: `{"allocation":{"bands":[{"rate":${token}}]}}` },
    });
    await userEvent.type(screen.getByLabelText('变更原因'), '测试精度校验');
    await userEvent.click(screen.getByRole('button', { name: '保存规则新版本' }));
    await vi.waitFor(() =>
      expect(writes > 0 || screen.queryByText(/小数与超大整数必须使用字符串/) !== null).toBe(true),
    );
    expect(writes).toBe(0);
    expect(screen.getByText(/小数与超大整数必须使用字符串/)).toBeInTheDocument();
  },
);
