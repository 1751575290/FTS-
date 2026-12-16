import { Button, Modal, Progress, Tag } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { api, apiUrl } from '../../api/client';
import type { ExportJob } from '../../api/types';
import { ErrorState, StatusTag } from '../../components/States';
export function ExportDialog({ jobId, onClose }: { jobId?: string; onClose: () => void }) {
  const job = useQuery({
    queryKey: ['export', jobId],
    queryFn: ({ signal }) => api<ExportJob>(`/exports/${jobId}`, { signal }),
    enabled: !!jobId,
    refetchInterval: (query) =>
      ['QUEUED', 'RUNNING'].includes(query.state.data?.status || '') ? 1500 : false,
  });
  return (
    <Modal
      title="导出任务"
      open={!!jobId}
      onCancel={onClose}
      footer={<Button onClick={onClose}>关闭</Button>}
    >
      {job.error ? (
        <ErrorState error={job.error} retry={() => job.refetch()} />
      ) : (
        <>
          <p className="small muted">导出使用当前已应用的完整筛选范围，并保留币种、数据版本与导出时间。</p>
          {job.data && (
            <>
              {job.data.status === 'READY' ? (
                <Tag color="success">导出已完成</Tag>
              ) : (
                <StatusTag status={job.data.status} />
              )}
              <Progress percent={job.data.progress ?? 0} size="small" />
              {job.data.status === 'READY' && job.data.canDownload && (
                <Button type="primary" href={apiUrl(`/exports/${jobId}/download`)}>
                  下载导出文件
                </Button>
              )}
              {job.data.status === 'READY' && !job.data.canDownload && (
                <p className="small muted">当前授权范围不能下载此导出文件</p>
              )}
              {job.data.error && <ErrorState error={new Error(job.data.error)} />}
            </>
          )}
        </>
      )}
    </Modal>
  );
}
