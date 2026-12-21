import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { ConfigProvider } from 'antd';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { renderApp } from '../../test/render';
import { ExportHistory } from './ExportHistory';
import { ExportHistoryDialog } from './ExportHistoryDialog';
const server = setupServer(
  http.get('*/api/imports', () => HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 50 })),
  http.get('*/api/datasets', () =>
    HttpResponse.json([{ id: 'expense', name: '费用明细', module: 'expense', fields: [] }]),
  ),
  http.get('*/api/exports', ({ request }) => {
    const page = Number(new URL(request.url).searchParams.get('page'));
    return HttpResponse.json({
      items: [
        {
          id: `export-${page}`,
          dataset: 'expense',
          status: 'READY',
          totalRows: 12,
          createdAt: '2026-12-18T00:00:00Z',
          filename: `合成导出${page}.xlsx`,
          canDownload: false,
        },
      ],
      total: 51,
      page,
      pageSize: 50,
    });
  }),
  http.get('*/api/exports/export-2', () =>
    HttpResponse.json({
      id: 'export-2',
      dataset: 'expense',
      status: 'READY',
      totalRows: 12,
      createdAt: '2026-12-18T00:00:00Z',
      canDownload: true,
    }),
  ),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
it('preserves history pagination in the same dialog and rechecks job permission before offering a download', async () => {
  // jsdom does not play CSS animations; reduced motion keeps visibility assertions meaningful.
  renderApp(
    <ConfigProvider theme={{ token: { motion: false } }}>
      <ExportHistoryDialog onClose={() => {}} />
    </ConfigProvider>,
  );
  await screen.findByText('合成导出1.xlsx');
  expect(screen.queryByRole('link', { name: '下载' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Next Page' }));
  await screen.findByText('合成导出2.xlsx');
  expect(screen.queryByText('合成导出1.xlsx')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '查看任务' }));
  const dialog = await screen.findByRole('dialog');
  expect(await within(dialog).findByRole('link', { name: '下载导出文件' })).toHaveAttribute(
    'href',
    '/api/exports/export-2/download',
  );
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  await userEvent.click(within(dialog).getByRole('button', { name: '返回导出记录' }));
  await userEvent.click(within(dialog).getByRole('radio', { name: '导入' }).closest('label')!);
  await within(dialog).findByText('暂无导入批次，下载标准模板后开始导入');
  await userEvent.click(within(dialog).getByRole('radio', { name: '导出' }).closest('label')!);
  expect(screen.getByRole('dialog')).toBe(dialog);
  expect(within(dialog).getByText('合成导出2.xlsx')).toBeVisible();
  expect(within(dialog).queryByText('合成导出1.xlsx')).not.toBeInTheDocument();
});
it('shows errors with retry instead of representing denied history as empty', async () => {
  server.use(
    http.get('*/api/exports', () => HttpResponse.json({ title: '记录暂时不可用' }, { status: 503 })),
  );
  renderApp(<ExportHistory />);
  expect(await screen.findByText('记录暂时不可用')).toBeInTheDocument();
  server.resetHandlers();
  await userEvent.click(screen.getByRole('button', { name: '重新加载' }));
  expect(await screen.findByText('合成导出1.xlsx')).toBeInTheDocument();
});
