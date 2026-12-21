import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { ReleaseWorkspace } from './ReleaseWorkspace';
import { ReleaseDetails } from './ReleaseDetails';
import { renderApp, testUser, setDateField } from '../../test/render';
import { clearCsrf } from '../../api/client';

const reviewer = { ...testUser, roles: ['REVIEWER'], modules: ['releases', 'expense', 'master'] };
const release = {
  id: 'release-synthetic',
  companyId: 'C001',
  period: '2025-12',
  note: '完成当月核对',
  manifest: {
    partitions: [
      { partitionId: 'partition-1', versionId: 'version-1', dataset: 'expense', companyId: 'C001' },
    ],
  },
  ruleVersions: [{ ruleKey: 'monthly-requirements', version: 2 }],
  publishedBy: 'user-test',
  publishedAt: '2026-01-05T00:00:00Z',
  status: 'LOCKED',
};
const readyChecklist = {
  companyId: 'C001',
  period: '2025-12',
  asOfDate: '2025-12-31',
  status: 'DRAFT',
  ready: true,
  requirementsConfigured: true,
  datasets: [
    {
      id: 'expense',
      name: '费用明细',
      module: 'expense',
      status: 'READY',
      partitions: [
        { partitionId: 'partition-1', versionId: 'version-1', companyId: 'C001', dataset: 'expense' },
      ],
    },
  ],
  missingRules: [],
  rules: [{ companyId: 'C001', ruleKey: 'monthly-requirements', versionId: 'rule-2', version: 2 }],
  currentVersions: { partitions: release.manifest.partitions },
  expectedVersions: 'opaque-release-token',
  latestRelease: null,
  blockingReasons: [],
};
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

async function inspectMonth() {
  await setDateField('发布期间', '2025-12');
  await userEvent.click(screen.getByRole('button', { name: '检查月度完整性' }));
}

it('routes the tax checklist directly to imported data pinned to the checked version', async () => {
  const partition = { partitionId: 'tax-part', dataset: 'tax_case', companyId: 'C001', versionId: 'tax-1' };
  server.use(
    http.get('*/api/releases/checklist', () =>
      HttpResponse.json({
        ...readyChecklist,
        datasets: [
          { id: 'tax_case', name: '事项台账', module: 'tax', status: 'READY', partitions: [partition] },
        ],
        currentVersions: { partitions: [partition] },
      }),
    ),
    http.get('*/api/releases', () => HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 50 })),
  );
  renderApp(<ReleaseWorkspace />, { ...reviewer, modules: [...reviewer.modules, 'tax'] });
  await inspectMonth();
  const target = new URL(
    (await screen.findByRole('link', { name: '查看数据' })).getAttribute('href')!,
    location.origin,
  );
  expect(target.pathname).toBe('/tax');
  expect(target.searchParams.get('dataMode')).toBe('actual');
  expect(target.searchParams.get('dataset')).toBe('tax_case');
  expect(JSON.parse(target.searchParams.get('query')!)).toMatchObject({
    companyIds: ['C001'],
    periodFrom: '2025-12',
    periodTo: '2025-12',
    versionIds: ['tax-1'],
  });
});

it('offers only included tax datasets from a historical release, with its immutable release id', async () => {
  const part = { partitionId: 'f1', versionId: 'v1', dataset: 'tax_observation', companyId: 'C001' };
  server.use(
    http.get('*/api/releases/release-synthetic', () =>
      HttpResponse.json({
        ...release,
        status: 'HISTORICAL',
        manifest: { partitions: [part] },
      }),
    ),
  );
  renderApp(<ReleaseDetails id={release.id} onClose={() => {}} />, {
    ...reviewer,
    modules: [...reviewer.modules, 'tax'],
  });
  const link = await screen.findByRole('link', { name: '税务指标源值' });
  expect(screen.queryByRole('link', { name: '税务事项台账' })).not.toBeInTheDocument();
  const target = new URL(link.getAttribute('href')!, location.origin);
  expect(target.searchParams.get('dataset')).toBe('tax_observation');
  expect(target.searchParams.get('dataMode')).toBe('actual');
  expect(JSON.parse(target.searchParams.get('query')!)).toMatchObject({
    companyIds: ['C001'],
    periodFrom: '2025-12',
    periodTo: '2025-12',
    releaseId: 'release-synthetic',
  });
});

it('publishes the checked opaque version and requires a reason to reopen the immutable release', async () => {
  let published = false;
  let locked = false;
  server.use(
    http.get('http://localhost:3000/api/releases/checklist', ({ request }) => {
      const query = new URL(request.url).searchParams;
      if (query.get('companyId') !== 'C001' || query.get('period') !== '2025-12')
        return HttpResponse.json({ status: 422, code: 'SCOPE', title: '检查范围错误' }, { status: 422 });
      return HttpResponse.json({
        ...readyChecklist,
        status: locked ? 'LOCKED' : 'DRAFT',
        ready: !locked,
        latestRelease: published ? { ...release, status: locked ? 'LOCKED' : 'HISTORICAL' } : null,
      });
    }),
    http.get('http://localhost:3000/api/releases', () =>
      HttpResponse.json({
        items: published ? [{ ...release, status: locked ? 'LOCKED' : 'HISTORICAL' }] : [],
        total: published ? 1 : 0,
        page: 1,
        pageSize: 50,
      }),
    ),
    http.get('http://localhost:3000/api/releases/release-synthetic', () =>
      HttpResponse.json({ ...release, status: locked ? 'LOCKED' : 'HISTORICAL' }),
    ),
    http.post('http://localhost:3000/api/releases', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      if (
        body.expectedVersions !== 'opaque-release-token' ||
        body.note !== '完成当月核对' ||
        body.companyId !== 'C001' ||
        body.period !== '2025-12'
      )
        return HttpResponse.json(
          { status: 409, code: 'STALE_VERSION', title: '版本未核对' },
          { status: 409 },
        );
      published = locked = true;
      return HttpResponse.json(release, { status: 201 });
    }),
    http.post('http://localhost:3000/api/releases/release-synthetic/reopen', async ({ request }) => {
      const body = (await request.json()) as { reason: string };
      if (body.reason !== '收到经确认的修订凭据')
        return HttpResponse.json({ status: 422, code: 'REASON', title: '请填写重开原因' }, { status: 422 });
      locked = false;
      return HttpResponse.json({
        id: release.id,
        companyId: 'C001',
        period: '2025-12',
        status: 'DRAFT',
        reason: body.reason,
        reopenedAt: '2026-01-06T00:00:00Z',
      });
    }),
  );
  renderApp(<ReleaseWorkspace />, reviewer);
  await inspectMonth();
  await userEvent.click(await screen.findByRole('button', { name: '发布并锁定本月' }));
  await userEvent.type(within(screen.getByRole('dialog')).getByLabelText('发布说明'), '完成当月核对');
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '确认发布' }));
  await userEvent.click(await screen.findByRole('button', { name: '查看发布清单' }));
  expect(await screen.findByText(/version-1/)).toBeInTheDocument();
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
  await userEvent.click(screen.getByRole('button', { name: '重开本月' }));
  const dialog = within(screen.getByRole('dialog'));
  await userEvent.click(dialog.getByRole('button', { name: '确认重开' }));
  expect(await dialog.findByText('请填写重开原因')).toBeInTheDocument();
  await userEvent.type(dialog.getByLabelText('重开原因'), '收到经确认的修订凭据');
  await userEvent.click(dialog.getByRole('button', { name: '确认重开' }));
  expect(await screen.findByText('历史快照')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '发布并锁定本月' })).toBeEnabled();
});

it('keeps missing rules visible and prevents publication for a viewer', async () => {
  server.use(
    http.get('http://localhost:3000/api/releases/checklist', () =>
      HttpResponse.json({
        ...readyChecklist,
        ready: false,
        missingRules: [{ key: 'fx-policy', status: 'PENDING' }],
        blockingReasons: ['汇率口径尚未确认'],
      }),
    ),
    http.get('http://localhost:3000/api/releases', () =>
      HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 50 }),
    ),
  );
  renderApp(<ReleaseWorkspace />, { ...reviewer, roles: ['VIEWER'] });
  await inspectMonth();
  expect(await screen.findByText('汇率口径尚未确认')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '发布并锁定本月' })).toBeDisabled();
});
it('opens checklist data with the checked company and pinned versions instead of an unscoped browser', async () => {
  server.use(
    http.get('*/api/releases/checklist', () => HttpResponse.json(readyChecklist)),
    http.get('*/api/releases', () => HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 50 })),
  );
  renderApp(<ReleaseWorkspace />, reviewer);
  await inspectMonth();
  const link = await screen.findByRole('link', { name: '查看数据' });
  const href = new URL(link.getAttribute('href')!, 'http://localhost');
  const query = JSON.parse(href.searchParams.get('query') || '{}');
  expect(query.companyIds).toEqual(['C001']);
  expect(query.versionIds).toEqual(['version-1']);
  expect(query.periodFrom).toBe('2025-12');
  expect(query.periodTo).toBe('2025-12');
});
