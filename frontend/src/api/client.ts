import type { ApiProblem } from './types';
export class ApiError extends Error {
  constructor(public problem: ApiProblem) {
    super(problem.detail || problem.title);
  }
}
let csrfPromise: Promise<{ token: string; headerName: string }> | undefined;
let csrfRecovery: Promise<void> | undefined;
async function readResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let problem: ApiProblem = {
      status: response.status,
      code: 'HTTP_ERROR',
      title: `请求失败（${response.status}）`,
    };
    try {
      problem = { ...problem, ...(await response.json()) };
    } catch {
      /* Non-JSON gateway failures retain their HTTP status. */
    }
    if (response.status === 401) {
      clearCsrf();
      if (!response.url.endsWith('/auth/login')) window.dispatchEvent(new Event('fts:unauthorized'));
    }
    throw new ApiError(problem);
  }
  return response.status === 204 ? (undefined as T) : (response.json() as Promise<T>);
}
function readCsrf() {
  csrfPromise ??= fetch(new URL('/api/auth/csrf', window.location.origin), { credentials: 'same-origin' })
    .then(readResponse<{ token: string; headerName: string }>)
    .catch((error) => {
      csrfPromise = undefined;
      throw error;
    });
  return csrfPromise;
}
function recoverCsrf() {
  csrfRecovery ??= (async () => {
    clearCsrf();
    try {
      await readResponse(
        await fetch(new URL('/api/auth/me', window.location.origin), { credentials: 'same-origin' }),
      );
    } catch (error) {
      if (!(error instanceof ApiError && error.problem.status === 401)) throw error;
    }
    await readCsrf();
  })().finally(() => {
    csrfRecovery = undefined;
  });
  return csrfRecovery;
}
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  const method = (options.method || 'GET').toUpperCase();
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const csrf = await readCsrf();
    headers.set(csrf.headerName, csrf.token);
  }
  if (typeof options.body === 'string') headers.set('Content-Type', 'application/json');
  headers.set('Accept', 'application/json');
  const url = new URL(path.startsWith('/api/') ? path : `/api${path}`, window.location.origin);
  try {
    return await readResponse<T>(
      await fetch(url, { ...options, method, headers, credentials: 'same-origin' }),
    );
  } catch (error) {
    if (error instanceof ApiError && error.problem.status === 403 && error.problem.code === 'CSRF_INVALID') {
      await recoverCsrf();
    }
    // Recovery only prepares a fresh token/session state. The caller must explicitly retry the operation.
    throw error;
  }
}
export function clearCsrf() {
  csrfPromise = undefined;
}
export function apiUrl(path: string, params: Record<string, unknown> = {}) {
  const url = new URL(`/api${path}`, window.location.origin);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== '') url.searchParams.set(key, String(value));
  });
  return `${url.pathname}${url.search}`;
}
