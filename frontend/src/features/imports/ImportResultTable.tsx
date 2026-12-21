import { useState } from 'react';
import { Button, Select, Space, Table, Tag } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { api, apiUrl } from '../../api/client';
import type { ImportBatch, Page } from '../../api/types';
import { EmptyState, ErrorState, PlainValue } from '../../components/States';

export interface PreviewRow {
  id: string;
  sheet: string;
  row: number;
  sourceValues: Record<string, unknown>;
  normalizedValues: Record<string, unknown>;
  hasErrors?: boolean;
  hasWarnings?: boolean;
  changeType?: 'DUPLICATE' | 'NEW' | 'UNRESOLVED';
  replacesPartition?: boolean;
  masterReplacement?: string;
  fileDuplicate?: boolean;
  importResult?: 'SUCCESS' | 'ERROR' | 'PENDING';
  errors?: { code: string; field?: string; message: string; suggestion: string }[];
}

export function ImportResultTable({
  batch,
  active,
  existing = false,
  onSource,
}: {
  batch: ImportBatch;
  active: boolean;
  existing?: boolean;
  onSource: (row: PreviewRow) => void;
}) {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState('');
  const [change, setChange] = useState('');
  const finished = ['READY', 'INVALID', 'APPLIED', 'RETURNED'].includes(batch.status);
  const rows = useQuery({
    queryKey: ['import-preview', batch.id, batch.status, existing, result, change, page],
    queryFn: ({ signal }) =>
      api<Page<PreviewRow>>(
        apiUrl(`/imports/${batch.id}/${existing ? 'existing' : 'preview'}`, {
          page,
          pageSize: 50,
          ...(!existing ? { result, change } : {}),
        }),
        { signal },
      ),
    enabled: active && finished,
  });
  const fields = Object.keys(batch.fieldLabels || {});
  for (const row of rows.data?.items || [])
    for (const field of [...Object.keys(row.sourceValues || {}), ...Object.keys(row.normalizedValues || {})])
      if (!fields.includes(field)) fields.push(field);
  const rowStatus = (row: PreviewRow) =>
    batch.status === 'APPLIED'
      ? '导入成功'
      : row.hasErrors
        ? '导入失败'
        : batch.status === 'RETURNED'
          ? '已打回，未导入'
          : '校验通过，待导入';
  return (
    <section className="surface">
      {!existing && (
        <div className="table-toolbar">
          <Space wrap>
            <Select
              aria-label="条目结果"
              value={result}
              style={{ width: 170 }}
              onChange={(value) => {
                setResult(value);
                setPage(1);
              }}
              options={[
                { value: '', label: '全部条目' },
                { value: 'errors', label: '失败条目' },
                { value: 'valid', label: batch.status === 'APPLIED' ? '成功条目' : '校验通过条目' },
              ]}
            />
            <Select
              aria-label="重复检测"
              value={change}
              style={{ width: 180 }}
              onChange={(value) => {
                setChange(value);
                setPage(1);
              }}
              options={[
                { value: '', label: '全部数据类型' },
                { value: 'duplicate', label: '与已有数据重复' },
                { value: 'new', label: '新增内容' },
                { value: 'replacement', label: '覆盖范围内' },
                { value: 'fileDuplicate', label: '文件内重复' },
              ]}
            />
          </Space>
          <span className="small muted">
            {existing ? '原数据' : '上传数据'} · {rows.data?.total ?? '—'} 条
          </span>
        </div>
      )}
      {rows.error ? (
        <ErrorState error={rows.error} retry={() => rows.refetch()} />
      ) : (
        <Table<PreviewRow>
          className="financial-table"
          size="small"
          rowKey="id"
          loading={rows.isFetching}
          dataSource={rows.data?.items || []}
          scroll={{ x: 'max-content' }}
          locale={{
            emptyText: <EmptyState description={!finished ? '正在解析和校验，请稍候' : '此范围暂无条目'} />,
          }}
          pagination={{
            current: page,
            pageSize: 50,
            total: rows.data?.total || 0,
            showSizeChanger: false,
            onChange: setPage,
          }}
          columns={[
            { title: '源位置', key: 'position', width: 130, render: (_, row) => `${row.sheet} / ${row.row}` },
            ...(!existing
              ? [
                  {
                    title: '导入结果',
                    key: 'result',
                    width: 185,
                    render: (_: unknown, row: PreviewRow) => (
                      <Tag
                        color={batch.status === 'APPLIED' ? 'success' : row.hasErrors ? 'error' : 'default'}
                      >
                        {rowStatus(row)}
                      </Tag>
                    ),
                  },
                  {
                    title: '数据标记',
                    key: 'change',
                    width: 210,
                    render: (_: unknown, row: PreviewRow) => (
                      <Space size={4} wrap>
                        {row.masterReplacement && (
                          <Tag
                            color="warning"
                            style={{ maxWidth: 240, whiteSpace: 'normal', overflowWrap: 'anywhere' }}
                          >
                            {batch.status === 'APPLIED'
                              ? row.masterReplacement.replace(/^将覆盖/, '已覆盖')
                              : row.masterReplacement}
                          </Tag>
                        )}
                        {row.changeType && !(row.changeType === 'NEW' && row.masterReplacement) && (
                          <Tag
                            color={
                              row.changeType === 'DUPLICATE'
                                ? 'warning'
                                : row.changeType === 'NEW'
                                  ? 'success'
                                  : 'default'
                            }
                          >
                            {row.changeType === 'DUPLICATE'
                              ? '重复数据'
                              : row.changeType === 'NEW'
                                ? '新增内容'
                                : '范围待修正'}
                          </Tag>
                        )}
                        {row.replacesPartition && <Tag>覆盖范围内</Tag>}
                        {row.fileDuplicate && <Tag color="warning">文件内重复</Tag>}
                      </Space>
                    ),
                  },
                ]
              : []),
            ...fields.map((field) => ({
              title: batch.fieldLabels?.[field] || field,
              key: field,
              width: 160,
              render: (_: unknown, row: PreviewRow) => (
                <PlainValue
                  value={
                    row.hasErrors
                      ? row.sourceValues?.[field]
                      : (row.normalizedValues?.[field] ?? row.sourceValues?.[field])
                  }
                />
              ),
            })),
            ...(!existing
              ? [
                  {
                    title: '失败原因 / 修改建议',
                    key: 'errors',
                    width: 300,
                    render: (_: unknown, row: PreviewRow) =>
                      row.errors?.length
                        ? row.errors.map((error, i) => (
                            <div key={`${error.code}-${i}`}>
                              {error.field ? `${error.field}：` : ''}
                              {error.message}；{error.suggestion}
                            </div>
                          ))
                        : row.hasErrors
                          ? '查看校验问题定位'
                          : '—',
                  },
                ]
              : []),
            {
              title: '明细',
              key: 'source',
              width: 100,
              fixed: 'right' as const,
              render: (_, row) => (
                <Button type="link" size="small" onClick={() => onSource(row)}>
                  查看源行
                </Button>
              ),
            },
          ]}
        />
      )}
    </section>
  );
}
