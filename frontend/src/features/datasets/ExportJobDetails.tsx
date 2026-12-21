import { Button, Progress, Tag } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { api, apiUrl } from '../../api/client';
import type { ExportJob } from '../../api/types';
import { ErrorState, LoadingState, StatusTag } from '../../components/States';
export function ExportJobDetails({ jobId, active = true }: { jobId: string; active?: boolean }) {
  const job = useQuery({
    queryKey: ['export', jobId],
    queryFn: ({ signal }) => api<ExportJob>(`/exports/${jobId}`, { signal }),
    enabled: active && !!jobId,
    refetchInterval: (query) =>
      active && ['QUEUED', 'RUNNING'].includes(query.state.data?.status || '') ? 1500 : false,
  });
  return (
    <>
      {job.error ? (
        <ErrorState error={job.error} retry={() => job.refetch()} />
      ) : job.isPending ? (
        <LoadingState />
      ) : (
        <>
          <p className="small muted">
            导出当前筛选范围内的全部数据明细，不受分页或图表展示条数限制。Excel 默认打开“数据明细”工作表。
          </p>
          <p className="small muted">关闭后任务继续处理，可从顶部的导入导出图标查看进度和下载文件。</p>
          {job.data && (
            <>
              {job.data.status === 'READY' ? (
                <Tag color="success">导出已完成</Tag>
              ) : (
                <StatusTag status={job.data.status} />
              )}
              {job.data.totalRows !== undefined && (
                <span className="small">共 {job.data.totalRows.toLocaleString('zh-CN')} 条明细</span>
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
    </>
  );
}
