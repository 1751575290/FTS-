import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { App } from './app/App';
import './styles/workspace.css';
const client = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false, staleTime: 15_000 },
    mutations: { retry: false },
  },
});
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ConfigProvider
      locale={zhCN}
      button={{ autoInsertSpace: false }}
      theme={{
        token: {
          colorPrimary: '#5366ce',
          colorInfo: '#5366ce',
          colorSuccess: '#428a75',
          colorWarning: '#b78b3d',
          colorError: '#bc5a63',
          colorText: '#35455f',
          colorTextSecondary: '#8591a5',
          colorBorder: '#dfe5ef',
          colorBgLayout: '#f4f6f9',
          borderRadius: 5,
          fontSize: 13,
          controlHeight: 32,
          wireframe: false,
        },
        components: {
          Table: {
            headerBg: '#f8f9fc',
            headerColor: '#7d8a9d',
            cellPaddingBlockSM: 10,
            cellPaddingInlineSM: 14,
          },
          Button: { primaryShadow: 'none' },
          Tabs: { itemColor: '#7d8a9d' },
        },
      }}
    >
      <QueryClientProvider client={client}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </QueryClientProvider>
    </ConfigProvider>
  </StrictMode>,
);
