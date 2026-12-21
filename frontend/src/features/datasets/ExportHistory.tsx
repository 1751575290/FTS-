import { lazy, Suspense, useState } from 'react';
import { Button, Select, Table } from 'antd';
import { DownloadOutlined, ReloadOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { api, apiUrl } from '../../api/client';
import type { Dataset, ExportJob, Page } from '../../api/types';
import { EmptyState, ErrorState, LoadingState, PageHeader, StatusTag } from '../../components/States';
import { formatTime } from '../../components/format';
const ExportDialog = lazy(() =>
  import('./ExportDialog').then((module) => ({ default: module.ExportDialog })),
);

export function ExportHistory({
  embedded = false,
  active = true,
  onOpenJob,
}: {
  embedded?: boolean;
  active?: boolean;
  onOpenJob?: (id: string) => void;
} = {}) {
  const [status, setStatus] = useState<string>();
  const [page, setPage] = useState(1);
  const [jobId, setJobId] = useState<string>();
  const catalog = useQuery({
    queryKey: ['datasets'],
    queryFn: ({ signal }) => api<Dataset[]>('/datasets', { signal }),
    enabled: active,
  });
  const records = useQuery({
    queryKey: ['exports', status, page],
    queryFn: ({ signal }) =>
      api<Page<ExportJob>>(apiUrl('/exports', { status, page, pageSize: 50 }), { signal }),
    enabled: active,
    refetchInterval: (query) =>
      active && query.state.data?.items.some((job) => ['QUEUED', 'RUNNING'].includes(job.status))
        ? 2000
        : false,
  });
  return (
    <>
      {!embedded && (
        <PageHeader
          eyebrow="EXPORT HISTORY"
          title="导出记录"
          description="查看本人在各功能中创建的导出任务，跟踪进度并下载文件。新导出请在对应功能页发起。"
          extra={
            <Button icon={<ReloadOutlined />} loading={records.isFetching} onClick={() => records.refetch()}>
              刷新记录
            </Button>
          }
        />
      )}
      {embedded && (
        <div className="table-toolbar">
          <span className="small muted">查看各功能的导出进度并下载文件，新导出可在对应功能页发起。</span>
          <Button icon={<ReloadOutlined />} loading={records.isFetching} onClick={() => records.refetch()}>
            刷新记录
          </Button>
        </div>
      )}
      <section className="surface">
        <div className="table-toolbar">
          <div className="table-title">
            全部功能
            <span className="count-badge">{records.data ? `共 ${records.data.total} 条` : '正在加载'}</span>
          </div>
          <Select
            aria-label="导出状态"
            placeholder="全部状态"
            allowClear
            style={{ minWidth: 140 }}
            value={status}
            onChange={(value) => {
              setStatus(value);
              setPage(1);
            }}
            options={[
              { value: 'QUEUED', label: '等待处理' },
              { value: 'RUNNING', label: '处理中' },
              { value: 'READY', label: '已完成' },
              { value: 'FAILED', label: '处理失败' },
            ]}
          />
        </div>
        {records.error ? (
          <ErrorState error={records.error} retry={() => records.refetch()} />
        ) : (
          <Table<ExportJob>
            className="financial-table"
            size="small"
            rowKey="id"
            loading={records.isFetching}
            dataSource={records.data?.items || []}
            scroll={{ x: 860 }}
            locale={{ emptyText: <EmptyState description="当前条件下暂无导出记录" /> }}
            pagination={{
              current: page,
              pageSize: 50,
              total: records.data?.total || 0,
              showSizeChanger: false,
              onChange: setPage,
            }}
            columns={[
              { title: '导出文件', dataIndex: 'filename', render: (value) => value || '文件生成中' },
              {
                title: '来源功能 / 数据集',
                dataIndex: 'dataset',
                render: (value) => catalog.data?.find((dataset) => dataset.id === value)?.name || value,
              },
              {
                title: '状态',
                dataIndex: 'status',
                render: (value) => <StatusTag status={value === 'READY' ? 'COMPLETED' : value} />,
              },
              {
                title: '记录数',
                dataIndex: 'totalRows',
                align: 'right',
                render: (value: number) => value.toLocaleString('zh-CN'),
              },
              { title: '创建时间', dataIndex: 'createdAt', render: formatTime },
              {
                title: '操作',
                render: (_, job) => (
                  <>
                    <Button
                      type="link"
                      size="small"
                      onClick={() => (onOpenJob ? onOpenJob(job.id) : setJobId(job.id))}
                    >
                      查看任务
                    </Button>
                    {job.status === 'READY' && job.canDownload && (
                      <Button
                        type="link"
                        size="small"
                        icon={<DownloadOutlined />}
                        href={apiUrl(`/exports/${job.id}/download`)}
                      >
                        下载
                      </Button>
                    )}
                  </>
                ),
              },
            ]}
          />
        )}
      </section>
      {!onOpenJob && jobId && (
        <Suspense fallback={<LoadingState />}>
          <ExportDialog jobId={jobId} onClose={() => setJobId(undefined)} />
        </Suspense>
      )}
    </>
  );
}
