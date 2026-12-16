import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { api, clearCsrf } from './client';

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  server.resetHandlers();
  clearCsrf();
});
afterAll(() => server.close());

it('authenticates mutations with the server CSRF header and encodes JSON exactly', async () => {
  server.use(
    http.get('http://localhost:3000/api/auth/csrf', () =>
      HttpResponse.json({ token: 'test-token', headerName: 'X-CSRF-TOKEN' }),
    ),
    http.post('http://localhost:3000/api/echo', async ({ request }) => {
      if (request.headers.get('X-CSRF-TOKEN') !== 'test-token')
        return HttpResponse.json({ status: 403, code: 'CSRF', title: 'Invalid CSRF' }, { status: 403 });
      return HttpResponse.json({
        body: await request.json(),
        contentType: request.headers.get('content-type'),
      });
    }),
  );
  expect(
    await api('/echo', { method: 'POST', body: JSON.stringify({ amount: '9007199254740993.01' }) }),
  ).toEqual({ body: { amount: '9007199254740993.01' }, contentType: 'application/json' });
});

it('preserves forbidden diagnostics instead of replacing them with empty data', async () => {
  server.use(
    http.get('http://localhost:3000/api/restricted', () =>
      HttpResponse.json(
        {
          status: 403,
          code: 'SCOPE',
          title: '无权访问',
          detail: '该公司不在授权范围内',
          traceId: 'trace-test',
        },
        { status: 403 },
      ),
    ),
  );
  await expect(api('/restricted')).rejects.toMatchObject({
    name: 'Error',
    message: '该公司不在授权范围内',
    problem: {
      status: 403,
      code: 'SCOPE',
      title: '无权访问',
      detail: '该公司不在授权范围内',
      traceId: 'trace-test',
    },
  });
});

it('obtains a fresh CSRF token for login after auth me reports expiration', async () => {
  let expired = false;
  server.use(
    http.get('http://localhost:3000/api/auth/csrf', () =>
      HttpResponse.json({ token: expired ? 'fresh-token' : 'expired-token', headerName: 'X-CSRF-TOKEN' }),
    ),
    http.post('http://localhost:3000/api/warm', () => HttpResponse.json({ ok: true })),
    http.get('http://localhost:3000/api/auth/me', () =>
      HttpResponse.json({ status: 401, code: 'UNAUTHENTICATED', title: '请先登录' }, { status: 401 }),
    ),
    http.post('http://localhost:3000/api/auth/login', ({ request }) =>
      request.headers.get('X-CSRF-TOKEN') === 'fresh-token'
        ? HttpResponse.json({ id: 'synthetic-user' })
        : HttpResponse.json({ status: 403, code: 'CSRF_INVALID', title: '安全令牌已过期' }, { status: 403 }),
    ),
  );
  await api('/warm', { method: 'POST' });
  expired = true;
  await expect(api('/auth/me')).rejects.toMatchObject({ problem: { status: 401 } });
  await expect(
    api('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'synthetic', password: 'synthetic-only' }),
    }),
  ).resolves.toEqual({ id: 'synthetic-user' });
});

it('refreshes a rejected CSRF token but requires a deliberate retry of the business write', async () => {
  let rotated = false;
  let writes = 0;
  let sessionChecks = 0;
  server.use(
    http.get('http://localhost:3000/api/auth/csrf', () =>
      HttpResponse.json({ token: rotated ? 'fresh-token' : 'old-token', headerName: 'X-CSRF-TOKEN' }),
    ),
    http.post('http://localhost:3000/api/warm', () => HttpResponse.json({ ok: true })),
    http.get('http://localhost:3000/api/auth/me', () => {
      sessionChecks++;
      return HttpResponse.json({ id: 'synthetic-user' });
    }),
    http.post('http://localhost:3000/api/business-write', ({ request }) => {
      writes++;
      return request.headers.get('X-CSRF-TOKEN') === 'fresh-token'
        ? HttpResponse.json({ version: 2 })
        : HttpResponse.json({ status: 403, code: 'CSRF_INVALID', title: '安全令牌已过期' }, { status: 403 });
    }),
  );
  await api('/warm', { method: 'POST' });
  rotated = true;
  await expect(api('/business-write', { method: 'POST' })).rejects.toMatchObject({
    problem: { code: 'CSRF_INVALID' },
  });
  expect(writes).toBe(1);
  expect(sessionChecks).toBe(1);
  await expect(api('/business-write', { method: 'POST' })).resolves.toEqual({ version: 2 });
  expect(writes).toBe(2);
});

it('does not refresh authentication or replay an ordinary forbidden business write', async () => {
  let writes = 0;
  let tokenReads = 0;
  server.use(
    http.get('http://localhost:3000/api/auth/csrf', () => {
      tokenReads++;
      return HttpResponse.json({ token: 'valid-token', headerName: 'X-CSRF-TOKEN' });
    }),
    http.post('http://localhost:3000/api/business-write', () => {
      writes++;
      return HttpResponse.json(
        { status: 403, code: 'COMPANY_FORBIDDEN', title: '无公司权限' },
        { status: 403 },
      );
    }),
  );
  await expect(api('/business-write', { method: 'POST' })).rejects.toMatchObject({
    problem: { code: 'COMPANY_FORBIDDEN' },
  });
  expect(writes).toBe(1);
  expect(tokenReads).toBe(1);
});
