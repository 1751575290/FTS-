import { lazy, Suspense, useState } from 'react';
import { Alert, Button } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { api, apiUrl } from '../../api/client';
import type { ImportBatch, Page } from '../../api/types';
import { hasModule, useUser } from '../auth/session';
import { LoadingState } from '../../components/States';

const ImportDialog = lazy(() =>
  import('./ImportDialog').then((module) => ({ default: module.ImportDialog })),
);

export function PendingImportNotice({ module, dataset }: { module: string; dataset: string }) {
  const user = useUser();
  const [openedBatchId, setOpenedBatchId] = useState<string>();
  const allowed = hasModule(user, 'imports') && hasModule(user, module);
  const batches = useQuery({
    queryKey: ['imports', 'pending-notice', module, dataset],
    queryFn: ({ signal }) =>
      api<Page<ImportBatch>>(apiUrl('/imports', { module, page: 1, pageSize: 50 }), { signal }),
    enabled: allowed,
    refetchInterval: 5000,
  });
  const latest = batches.data?.items.find((batch) => batch.dataset === dataset);
  if (!allowed) return null;
  const showNotice = latest && ['INVALID', 'READY', 'RETURNED'].includes(latest.status);
  return (
    <>
      {showNotice && (
        <Alert
          type="warning"
          showIcon
          className="pending-import-alert"
          title={`有待生效的导入数据 · ${latest.totalRows.toLocaleString('zh-CN')} 行`}
          description={`${latest.filename}。可查看整批明细和校验问题；这批数据尚未计入仪表盘，弹窗预览不套用当前筛选条件。`}
          action={<Button onClick={() => setOpenedBatchId(latest.id)}>查看待生效明细</Button>}
        />
      )}
      {openedBatchId && (
        <Suspense fallback={<LoadingState />}>
          <ImportDialog
            open
            onClose={() => setOpenedBatchId(undefined)}
            module={module}
            dataset={dataset}
            initialBatchId={openedBatchId}
            initialDetailTab="preview"
          />
        </Suspense>
      )}
    </>
  );
}
