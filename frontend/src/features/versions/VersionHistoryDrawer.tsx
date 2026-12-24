import { useState } from 'react';
import { Alert, Button, Descriptions, Drawer, Space, Table, Tag } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { DataResult, DataRow } from '../../api/types';
import { ErrorState, LoadingState } from '../../components/States';
import { formatDecimal, formatTime, isDecimalType } from '../../components/format';
import { canWrite, useUser } from '../auth/session';
import { SourceDrawer } from '../datasets/SourceDrawer';
import { VersionActionDialog } from './VersionActionDialog';
import { versionStatus, type VersionDetail } from './versionTypes';

export function VersionHistoryDrawer({
  id,
  onClose,
  onChanged,
}: {
  id: string;
  onClose: () => void;
  onChanged: (message: string) => void;
}) {
  const user = useUser();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [restoring, setRestoring] = useState<VersionDetail>();
  const [source, setSource] = useState<DataRow>();
  const detail = useQuery({
    queryKey: ['data-version', id],
    queryFn: ({ signal }) => api<VersionDetail>(`/data-versions/${encodeURIComponent(id)}`, { signal }),
    staleTime: 0,
  });
  const version = detail.data;
  const rows = useQuery({
    queryKey: ['version-rows', id, page, pageSize],
    enabled: !!version,
    queryFn: ({ signal }) =>
      api<DataResult>(`/datasets/${encodeURIComponent(version!.dataset)}/query`, {
        method: 'POST',
        body: JSON.stringify({ ...version!.query, page, pageSize }),
        signal,
      }),
  });
  return (
    <>
      <Drawer
        open
        title={version ? `${version.datasetName} · V${version.versionNumber} 历史明细` : '历史明细'}
        size="large"
        styles={{ wrapper: { width: 'min(1400px, 94vw)' } }}
        onClose={onClose}
        extra={
          version &&
          canWrite(user) && (
            <Button
              type="primary"
              disabled={!version.canRestore || detail.isFetching}
              onClick={async () => {
                const fresh = await detail.refetch();
                if (fresh.data?.canRestore && !fresh.isError) setRestoring(fresh.data);
              }}
            >
              恢复为当前数据
            </Button>
          )
        }
      >
        {detail.isPending && <LoadingState />}
        {detail.error && <ErrorState error={detail.error} />}
        {version && (
          <>
            <Descriptions
              size="small"
              column={3}
              items={[
                { key: 'status', label: '版本状态', children: <Tag>{versionStatus[version.status]}</Tag> },
                { key: 'publisher', label: '版本发布人', children: version.publishedByName },
                { key: 'date', label: '版本发布日期', children: formatTime(version.publishedAt) },
                { key: 'rows', label: '数据量', children: `${version.rowCount.toLocaleString()} 条` },
                {
                  key: 'operation',
                  label: '变更方式',
                  children: version.operation === 'RESTORE' ? '历史恢复' : '数据导入',
                },
                { key: 'source', label: '来源文件', children: version.filename || '—' },
                ...(version.reason
                  ? [{ key: 'reason', label: '变更理由', span: 3, children: version.reason }]
                  : []),
                ...(version.deletionReason
                  ? [
                      {
                        key: 'deletion',
                        label: '删除记录',
                        span: 3,
                        children: `${version.deletedByName} · ${formatTime(version.deletedAt)} · ${version.deletionReason}`,
                      },
                    ]
                  : []),
              ]}
            />
            <Alert
              className="version-history-alert"
              showIcon
              type="info"
              title="以下明细固定为该历史版本"
              description="恢复仅影响下列数据范围；不会修改原始文件，也不会改动其他公司和期间的数据。"
            />
            <Table
              size="small"
              rowKey={(row) =>
                JSON.stringify([
                  row.company_id,
                  row.ledger,
                  row.period,
                  row.as_of_date,
                  row.fund_id,
                  row.reference_set_id,
                ])
              }
              pagination={false}
              dataSource={version.scopes}
              scroll={{ y: 180 }}
              columns={[
                { title: '公司', dataIndex: 'company_name' },
                { title: '账簿', dataIndex: 'ledger', render: (value) => value || '—' },
                { title: '期间 / 快照日期', render: (_, row) => row.period || row.as_of_date || '—' },
                { title: '基金 / 参考集', render: (_, row) => row.fund_id || row.reference_set_id || '—' },
                {
                  title: '数据量',
                  dataIndex: 'rowCount',
                  align: 'right',
                  render: (value) => `${value.toLocaleString()} 条`,
                },
              ]}
            />
            <Space className="version-rows-heading">
              <strong>历史数据明细</strong>
              <span className="muted">共 {rows.data?.total.toLocaleString() ?? '—'} 条</span>
            </Space>
            {rows.error && <ErrorState error={rows.error} />}
            <Table
              size="small"
              rowKey="id"
              loading={rows.isFetching}
              dataSource={rows.data?.items || []}
              scroll={{ x: 'max-content', y: 420 }}
              sticky
              pagination={{
                current: page,
                pageSize,
                total: rows.data?.total || 0,
                showSizeChanger: true,
                pageSizeOptions: [20, 50, 100],
                onChange: (next, size) => {
                  setPage(next);
                  setPageSize(size);
                },
              }}
              columns={[
                ...(rows.data?.columns || []).map((field) => ({
                  key: field.key,
                  title: field.label,
                  width: 160,
                  render: (_: unknown, row: DataRow) =>
                    isDecimalType(field.type)
                      ? formatDecimal(row.values[field.key])
                      : String(row.values[field.key] ?? '—'),
                })),
                {
                  key: 'source',
                  title: '来源',
                  width: 80,
                  fixed: 'right',
                  render: (_, row) => (
                    <Button type="link" size="small" onClick={() => setSource(row)}>
                      查看
                    </Button>
                  ),
                },
              ]}
            />
          </>
        )}
        {source && version && (
          <SourceDrawer dataset={version.dataset} row={source} onClose={() => setSource(undefined)} />
        )}
      </Drawer>
      {restoring && (
        <VersionActionDialog
          versions={[restoring]}
          restore={restoring}
          onClose={() => setRestoring(undefined)}
          onSuccess={onChanged}
        />
      )}
    </>
  );
}
