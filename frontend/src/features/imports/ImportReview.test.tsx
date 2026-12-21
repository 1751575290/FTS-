import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { renderApp, testUser } from '../../test/render';
import { ImportDetail } from './ImportDetail';

const batch = {
  id: 'review-batch',
  filename: 'synthetic.xlsx',
  templateId: 'expense-v1',
  templateVersion: 1,
  module: 'expense',
  dataset: 'expense',
  status: 'READY',
  progress: 100,
  canApply: true,
  canReturn: true,
  expectedRevision: 'r1',
  partitions: [],
};
let reason: string | undefined;
const server = setupServer(
  http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' })),
  http.get('*/api/imports/review-batch', () =>
    HttpResponse.json(
      reason
        ? { ...batch, status: 'RETURNED', canApply: false, canReturn: false, returnReason: reason }
        : batch,
    ),
  ),
  http.get('*/api/imports/review-batch/issues', () =>
    HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 50 }),
  ),
  http.post('*/api/imports/review-batch/return', async ({ request }) => {
    reason = ((await request.json()) as { reason: string }).reason;
    return HttpResponse.json({
      ...batch,
      status: 'RETURNED',
      canApply: false,
      canReturn: false,
      returnReason: reason,
    });
  }),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  reason = undefined;
  server.resetHandlers();
});
afterAll(() => server.close());

it('requires a reason, returns in the current panel, then retains the reason and revision link', async () => {
  renderApp(<ImportDetail batchId="review-batch" embedded />, {
    ...testUser,
    roles: ['MAINTAINER', 'REVIEWER'],
  });
  await userEvent.click(await screen.findByRole('button', { name: '打回修改' }));
  expect(screen.getByRole('button', { name: '确认打回' })).toBeDisabled();
  await userEvent.type(screen.getByRole('textbox', { name: '打回原因' }), '请补全归属部门');
  await userEvent.click(screen.getByRole('button', { name: '确认打回' }));
  expect(await screen.findByText('请补全归属部门')).toBeInTheDocument();
  expect(reason).toBe('请补全归属部门');
  expect(screen.getByRole('button', { name: '确认导入' })).toBeDisabled();
  expect(screen.getByRole('link', { name: '上传修订版本' })).toHaveAttribute(
    'href',
    '/imports/new?revisionOf=review-batch&templateId=expense-v1',
  );
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('does not expose the return action to a maintainer without review permission', async () => {
  renderApp(<ImportDetail batchId="review-batch" />);
  await screen.findByText('synthetic.xlsx');
  expect(screen.queryByRole('button', { name: '打回修改' })).not.toBeInTheDocument();
});
