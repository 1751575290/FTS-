import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { ExportDialog } from './ExportDialog';
import { renderApp } from '../../test/render';
const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
it('does not offer a completed export after the server denies current download permission', async () => {
  server.use(
    http.get('http://localhost:3000/api/exports/export-test', () =>
      HttpResponse.json({
        id: 'export-test',
        dataset: 'expense',
        status: 'READY',
        totalRows: 2,
        progress: 100,
        createdAt: '2026-01-01T00:00:00Z',
        filename: 'synthetic.xlsx',
        canDownload: false,
      }),
    ),
  );
  renderApp(<ExportDialog jobId="export-test" onClose={() => {}} />);
  expect(await screen.findByText('导出已完成')).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: '导出' })).toBeChecked();
  expect(screen.getByRole('radio', { name: '导入' })).toBeEnabled();
  expect(screen.queryByRole('link', { name: '下载导出文件' })).not.toBeInTheDocument();
  expect(screen.getByText('当前授权范围不能下载此导出文件')).toBeInTheDocument();
});
