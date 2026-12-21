import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ConfigProvider } from 'antd';
import { workspaceTheme } from '../styles/workspaceTheme';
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
export async function setDateField(label: string, value: string) {
  const input = screen.getByLabelText(label);
  await userEvent.clear(input);
  await userEvent.type(input, value);
  // Ant Design commits keyboard entry when the user leaves the picker.
  await userEvent.tab();
}
export async function waitForAnalysisReady() {
  const panel = await screen.findByRole('region', { name: '分析结果' });
  return within(panel).findByText('已就绪', { selector: '.table-title .ant-tag' });
}
export function renderApp(ui: React.ReactNode, user: User = testUser, initialEntry = '/') {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 15_000, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });
  return {
    ...render(
      <ConfigProvider theme={workspaceTheme}>
        <QueryClientProvider client={client}>
          <SessionContext.Provider value={user}>
            <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
          </SessionContext.Provider>
        </QueryClientProvider>
      </ConfigProvider>,
    ),
    client,
  };
}
