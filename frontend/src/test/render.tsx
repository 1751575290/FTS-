import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ConfigProvider } from 'antd';
import { SessionContext } from '../features/auth/session';
import type { User } from '../api/types';
export const testUser: User = {
  id: 'user-test',
  username: 'synthetic',
  displayName: '合成测试用户',
  roles: ['MAINTAINER'],
  companyIds: ['C001'],
  modules: ['revenue', 'expense', 'investment', 'imports', 'master'],
};
export function renderApp(ui: React.ReactNode, user: User = testUser) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 15_000, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });
  return {
    ...render(
      <ConfigProvider>
        <QueryClientProvider client={client}>
          <SessionContext.Provider value={user}>
            <MemoryRouter>{ui}</MemoryRouter>
          </SessionContext.Provider>
        </QueryClientProvider>
      </ConfigProvider>,
    ),
    client,
  };
}
