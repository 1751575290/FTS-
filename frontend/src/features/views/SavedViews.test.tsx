import { useState } from 'react';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { renderApp } from '../../test/render';
import { SavedViews } from './SavedViews';
const config = {
  dataset: 'expense',
  query: {
    companyIds: ['C001'],
    periodFrom: '2025-01',
    versionIds: ['version-test'],
    filters: [{ field: 'accountCode', operator: 'eq', value: '6001' }],
  },
  columns: ['amount'],
};
const view = { id: 'view-test', name: '月度复核', module: 'expense', configuration: config, version: 3 };
const server = setupServer(
  http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' })),
  http.get('*/api/views', () => HttpResponse.json({ items: [view], total: 1, page: 1, pageSize: 50 })),
  http.get('*/api/views/view-test', () => HttpResponse.json(view)),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
function Harness() {
  const [configuration, setConfiguration] = useState<Record<string, unknown>>({
    query: { companyIds: ['C001'] },
  });
  return (
    <>
      <SavedViews module="expense" configuration={configuration} onRestore={setConfiguration} />
      <output aria-label="已应用配置">{JSON.stringify(configuration)}</output>
    </>
  );
}
it('revalidates and restores exact scope, pinned versions and columns, then saves with the expected version', async () => {
  server.use(
    http.put('*/api/views/view-test', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      if (body.expectedVersion !== 3 || JSON.stringify(body.configuration) !== JSON.stringify(config))
        return HttpResponse.json({ title: '错误版本或配置' }, { status: 422 });
      return HttpResponse.json({ ...view, name: body.name, version: 4 });
    }),
  );
  renderApp(<Harness />);
  await userEvent.click(screen.getByRole('combobox', { name: '个人视图' }));
  await userEvent.click(await screen.findByText('月度复核', { selector: '.ant-select-item-option-content' }));
  expect(await screen.findByLabelText('已应用配置')).toHaveTextContent('version-test');
  expect(screen.getByLabelText('已应用配置')).toHaveTextContent('6001');
  await userEvent.click(screen.getByRole('button', { name: '更新此视图' }));
  await userEvent.click(screen.getByRole('button', { name: '保存个人视图' }));
  expect(await screen.findByText('个人视图已保存')).toBeInTheDocument();
});
it('does not restore a view when company permissions have been revoked', async () => {
  server.use(
    http.get('*/api/views/view-test', () =>
      HttpResponse.json(
        { title: '该视图公司范围已无权访问', code: 'FORBIDDEN', status: 403 },
        { status: 403 },
      ),
    ),
  );
  renderApp(<Harness />);
  await userEvent.click(screen.getByRole('combobox', { name: '个人视图' }));
  await userEvent.click(await screen.findByText('月度复核', { selector: '.ant-select-item-option-content' }));
  expect(await screen.findByText('该视图公司范围已无权访问')).toBeInTheDocument();
  expect(screen.getByLabelText('已应用配置')).not.toHaveTextContent('version-test');
});
it('keeps an update conflict visible and reloads the newer owned view before another save', async () => {
  let current = 3;
  server.use(
    http.get('*/api/views/view-test', () => HttpResponse.json({ ...view, version: current })),
    http.put('*/api/views/view-test', async ({ request }) => {
      const body = (await request.json()) as { expectedVersion: number };
      if (body.expectedVersion !== 4) {
        current = 4;
        return HttpResponse.json(
          { title: '个人视图已被更新，请重新载入', code: 'VIEW_CONFLICT', status: 409 },
          { status: 409 },
        );
      }
      return HttpResponse.json({ ...view, version: 5 });
    }),
  );
  renderApp(<Harness />);
  await userEvent.click(screen.getByRole('combobox', { name: '个人视图' }));
  await userEvent.click(await screen.findByText('月度复核', { selector: '.ant-select-item-option-content' }));
  expect(await screen.findByText('已恢复个人视图')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '更新此视图' }));
  await userEvent.click(screen.getByRole('button', { name: '保存个人视图' }));
  expect(await screen.findByText('个人视图已被更新，请重新载入')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await userEvent.click(screen.getByRole('button', { name: '重新载入视图' }));
  expect(await screen.findByText('已恢复个人视图')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '更新此视图' }));
  await userEvent.click(screen.getByRole('button', { name: '保存个人视图' }));
  expect(await screen.findByText('个人视图已保存')).toBeInTheDocument();
});
it('shows the saved name immediately after creating a view before the list is opened', async () => {
  server.use(
    http.post('*/api/views', async ({ request }) => {
      const body = (await request.json()) as { name: string; configuration: Record<string, unknown> };
      return HttpResponse.json({ ...view, ...body, id: 'new-view-id', version: 1 }, { status: 201 });
    }),
  );
  renderApp(<Harness />);
  await userEvent.click(screen.getByRole('button', { name: '另存为新视图' }));
  await userEvent.type(screen.getByLabelText('视图名称'), '合成新视图');
  await userEvent.click(screen.getByRole('button', { name: '保存个人视图' }));
  expect(await screen.findByText('个人视图已保存')).toBeInTheDocument();
  expect(screen.getByTitle('合成新视图')).toBeInTheDocument();
});

it('prevents a second personal-view selection while the current scope is being revalidated', async () => {
  server.use(
    http.get('*/api/views/view-test', async () => {
      await delay(150);
      return HttpResponse.json(view);
    }),
  );
  renderApp(<Harness />);
  await userEvent.click(screen.getByRole('combobox', { name: '个人视图' }));
  await userEvent.click(await screen.findByText('月度复核', { selector: '.ant-select-item-option-content' }));
  expect(screen.getByRole('combobox', { name: '个人视图' })).toBeDisabled();
  expect(await screen.findByText('已恢复个人视图')).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: '个人视图' })).not.toBeDisabled();
});

it('keeps a newer restored view selected when an earlier cancelled save completes, then updates and deletes the newer view', async () => {
  const other = {
    ...view,
    id: 'view-b',
    name: '二月复核',
    version: 1,
    configuration: { ...config, query: { ...config.query, periodFrom: '2025-02' } },
  };
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let started = false;
  let listReads = 0;
  let newerSaved: unknown;
  let deleted = false;
  server.use(
    http.get('*/api/views', () => {
      listReads++;
      return HttpResponse.json({ items: [view, other], total: 2, page: 1, pageSize: 50 });
    }),
    http.get('*/api/views/view-b', () => HttpResponse.json(other)),
    http.put('*/api/views/view-test', async () => {
      started = true;
      await gate;
      return HttpResponse.json({ ...view, version: 4 });
    }),
    http.put('*/api/views/view-b', async ({ request }) => {
      newerSaved = await request.json();
      return HttpResponse.json({ ...other, version: 2 });
    }),
    http.delete('*/api/views/view-b', () => {
      deleted = true;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  renderApp(<Harness />);
  await userEvent.click(screen.getByRole('combobox', { name: '个人视图' }));
  await userEvent.click(await screen.findByText('月度复核', { selector: '.ant-select-item-option-content' }));
  await screen.findByText('已恢复个人视图');
  await userEvent.click(screen.getByRole('button', { name: '更新此视图' }));
  await userEvent.click(screen.getByRole('button', { name: '保存个人视图' }));
  await waitFor(() => expect(started).toBe(true));
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await userEvent.click(screen.getByRole('combobox', { name: '个人视图' }));
  await userEvent.click(await screen.findByText('二月复核', { selector: '.ant-select-item-option-content' }));
  await waitFor(() => expect(screen.getByLabelText('已应用配置')).toHaveTextContent('2025-02'));
  const previousReads = listReads;
  finish();
  await waitFor(() => expect(listReads).toBeGreaterThan(previousReads));
  expect(screen.getByRole('combobox', { name: '个人视图' }).closest('.ant-select-content')).toHaveTextContent(
    '二月复核',
  );
  expect(screen.getByLabelText('已应用配置')).toHaveTextContent('2025-02');
  await waitFor(() => expect(screen.getByRole('button', { name: '更新此视图' })).toBeEnabled());
  await userEvent.click(screen.getByRole('button', { name: '更新此视图' }));
  await userEvent.click(await screen.findByRole('button', { name: '保存个人视图' }));
  await screen.findByText('个人视图已保存');
  await waitFor(() =>
    expect(newerSaved).toEqual({
      name: '二月复核',
      module: 'expense',
      configuration: other.configuration,
      expectedVersion: 1,
    }),
  );
  await userEvent.click(screen.getByRole('button', { name: '删除视图' }));
  await userEvent.click(screen.getByRole('button', { name: '确认删除' }));
  await waitFor(() => expect(deleted).toBe(true));
});
