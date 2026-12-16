import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { renderApp } from '../../test/render';
import { MasterEditor } from './MasterEditor';
import { useState } from 'react';
const server = setupServer(
  http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' })),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
it('creates an exact alias mapping with the imported field, original source value and explicit target type', async () => {
  server.use(
    http.post('*/api/master/mappings', async ({ request }) => {
      const body = (await request.json()) as { data: Record<string, string> };
      if (
        body.data.field !== 'counterpartyId' ||
        body.data.sourceValue !== '001-客户甲' ||
        body.data.targetId !== '000123' ||
        body.data.targetType !== 'counterparties' ||
        body.data.status !== 'PENDING'
      )
        return HttpResponse.json({ title: '映射配置未保持明确的编码关系' }, { status: 422 });
      return HttpResponse.json({ id: 'alias-test', version: 1 });
    }),
  );
  function Harness() {
    const [open, setOpen] = useState(true);
    return open ? (
      <MasterEditor type="mappings" companyId="C001" onClose={() => setOpen(false)} />
    ) : (
      <div>映射版本已保存</div>
    );
  }
  renderApp(<Harness />);
  await userEvent.type(screen.getByLabelText('唯一编码'), 'alias-test');
  await userEvent.type(screen.getByLabelText('名称', { exact: true }), '合成客户核准映射');
  await userEvent.type(screen.getByLabelText('映射字段'), 'counterpartyId');
  await userEvent.type(screen.getByLabelText('来源值'), '001-客户甲');
  await userEvent.type(screen.getByLabelText('目标编码'), '000123');
  await userEvent.type(screen.getByLabelText('变更原因'), '待依据核对后启用');
  await userEvent.click(screen.getByRole('button', { name: '保存新版本' }));
  expect(await screen.findByText('映射版本已保存')).toBeInTheDocument();
});
