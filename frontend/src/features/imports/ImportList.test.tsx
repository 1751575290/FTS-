import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { ImportList } from './ImportList';
import { renderApp, setDateField, testUser } from '../../test/render';
const server = setupServer(
  http.get('http://localhost:3000/api/imports', ({ request }) =>
    HttpResponse.json({
      items: [
        {
          id: 'batch-test',
          filename:
            new URL(request.url).searchParams.get('period') === '2025-12'
              ? 'synthetic-2025.xlsx'
              : 'synthetic-all.xlsx',
          templateId: 'expense-v1',
          templateVersion: 1,
          module: 'expense',
          dataset: 'expense',
          status: 'APPLIED',
          progress: 100,
          totalRows: 2,
          validRows: 2,
          errorRows: 0,
          warningRows: 0,
          createdAt: '2026-01-01T00:00:00Z',
          canApply: false,
          partitions: [],
        },
      ],
      total: 1,
      page: 1,
      pageSize: 50,
    }),
  ),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
it('queries the server only after applying an import period filter', async () => {
  renderApp(<ImportList />);
  expect(await screen.findByText('synthetic-all.xlsx')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: '查看审计' })).not.toBeInTheDocument();
  await setDateField('期间', '2025-12');
  expect(screen.getByText('synthetic-all.xlsx')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '查询批次' }));
  expect(await screen.findByText('synthetic-2025.xlsx')).toBeInTheDocument();
});
it('offers reviewers an audit link scoped to the selected batch', async () => {
  renderApp(<ImportList />, { ...testUser, roles: ['REVIEWER'] });
  expect(await screen.findByRole('link', { name: '查看审计' })).toHaveAttribute(
    'href',
    '/audit?importId=batch-test',
  );
});

it('clears draft filters and returns to the first page when reset', async () => {
  renderApp(<ImportList />);
  await screen.findByText('synthetic-all.xlsx');
  expect(screen.getByText('共 1 条')).toBeInTheDocument();

  const template = screen.getByRole('textbox', { name: '模板编码' });
  await userEvent.type(template, 'expense-v1');
  expect(template).toHaveValue('expense-v1');

  await userEvent.click(screen.getByRole('button', { name: /重\s*置/ }));

  expect(template).toHaveValue('');
  expect(screen.getAllByText('全部授权公司').length).toBeGreaterThan(0);
  expect(screen.getByText('全部期间')).toBeInTheDocument();
});
