import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { LoginPage } from './LoginPage';
import { clearCsrf } from '../../api/client';
import { AuthBoundary } from './AuthBoundary';
import { DataBrowser } from '../datasets/DataBrowser';
import { testUser } from '../../test/render';
const server = setupServer(
  http.get('http://localhost:3000/api/auth/csrf', () =>
    HttpResponse.json({ token: 'test', headerName: 'X-CSRF-TOKEN' }),
  ),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  server.resetHandlers();
  clearCsrf();
});
afterAll(() => server.close());
it('shows a server rejection and keeps the user on the login form', async () => {
  server.use(
    http.post('http://localhost:3000/api/auth/login', () =>
      HttpResponse.json({ status: 401, code: 'BAD_CREDENTIALS', title: '账号或密码错误' }, { status: 401 }),
    ),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('账号'), 'viewer');
  await user.type(screen.getByLabelText('密码'), 'wrong-password');
  await user.click(screen.getByRole('button', { name: '登录工作台' }));
  expect(await screen.findByText('账号或密码错误')).toBeInTheDocument();
  expect(screen.getByLabelText('账号')).toHaveValue('viewer');
});

it('returns an expired POST session to login and recovers without reloading the page', async () => {
  let expired = false;
  let loggedInAgain = false;
  server.use(
    http.get('http://localhost:3000/api/auth/csrf', () =>
      HttpResponse.json({
        token: expired || loggedInAgain ? 'fresh-token' : 'old-token',
        headerName: 'X-CSRF-TOKEN',
      }),
    ),
    http.get('http://localhost:3000/api/auth/me', () =>
      expired
        ? HttpResponse.json({ status: 401, code: 'UNAUTHENTICATED', title: '登录已过期' }, { status: 401 })
        : HttpResponse.json(testUser),
    ),
    http.post('http://localhost:3000/api/auth/login', ({ request }) => {
      if (request.headers.get('X-CSRF-TOKEN') !== 'fresh-token')
        return HttpResponse.json(
          { status: 403, code: 'CSRF_INVALID', title: '安全令牌已过期' },
          { status: 403 },
        );
      expired = false;
      loggedInAgain = true;
      return HttpResponse.json(testUser);
    }),
    http.post('http://localhost:3000/api/datasets/expense/query', () =>
      expired
        ? HttpResponse.json({ status: 403, code: 'CSRF_INVALID', title: '安全令牌已过期' }, { status: 403 })
        : HttpResponse.json({
            items: [
              {
                id: 'synthetic',
                batchId: 'batch-test',
                sheet: '数据',
                row: 2,
                values: { accountName: loggedInAgain ? '重新登录后的记录' : '原会话记录' },
              },
            ],
            total: 1,
            page: 1,
            pageSize: 50,
            columns: [{ key: 'accountName', label: '科目名称', type: 'string' }],
            totals: {},
            version: 'v1',
            readiness: { status: 'READY' },
          }),
    ),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route element={<AuthBoundary />}>
            <Route
              index
              element={
                <DataBrowser
                  datasetId="expense"
                  fields={[{ key: 'accountName', label: '科目名称', type: 'string' }]}
                />
              }
            />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByText('原会话记录')).toBeInTheDocument();
  expired = true;
  await userEvent.click(screen.getByRole('button', { name: /刷新数据/ }));
  await screen.findByRole('button', { name: '登录工作台' });
  await userEvent.type(screen.getByLabelText('账号'), 'synthetic');
  await userEvent.type(screen.getByLabelText('密码'), 'synthetic-only');
  await userEvent.click(screen.getByRole('button', { name: '登录工作台' }));
  expect(await screen.findByText('重新登录后的记录')).toBeInTheDocument();
  expect(screen.queryByText('原会话记录')).not.toBeInTheDocument();
});
