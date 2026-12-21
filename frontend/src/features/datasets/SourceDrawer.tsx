import { Descriptions, Drawer, Table, Tag } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { DataRow, Lineage } from '../../api/types';
import { ErrorState, LoadingState, PlainValue } from '../../components/States';
export function SourceDrawer({
  dataset,
  row,
  onClose,
}: {
  dataset: string;
  row?: DataRow;
  onClose: () => void;
}) {
  const query = useQuery({
    queryKey: ['lineage', dataset, row?.id],
    queryFn: ({ signal }) =>
      api<Lineage>(`/datasets/${encodeURIComponent(dataset)}/rows/${encodeURIComponent(row!.id)}/lineage`, {
        signal,
      }),
    enabled: !!row,
  });
  const original = query.data?.originalValues || query.data?.sourceValues || {};
  const normalized = query.data?.normalizedValues || {};
  const fields = Array.from(new Set([...Object.keys(original), ...Object.keys(normalized)]));
  return (
    <Drawer title="原始数据与处理链路" size={740} open={!!row} onClose={onClose}>
      {query.isPending ? (
        <LoadingState />
      ) : query.error ? (
        <ErrorState error={query.error} retry={() => query.refetch()} />
      ) : (
        query.data && (
          <>
            <div className="eyebrow">SOURCE LINEAGE</div>
            <Descriptions
              size="small"
              column={2}
              style={{ margin: '18px 0 24px' }}
              items={[
                { key: 'file', label: '来源文件', children: <PlainValue value={query.data.filename} /> },
                {
                  key: 'sheet',
                  label: '工作表 / 行',
                  children: `${query.data.sheet || row?.sheet || '—'} / ${query.data.row || row?.row || '—'}`,
                },
                {
                  key: 'batch',
                  label: '导入批次',
                  children: <code>{query.data.batchId || row?.batchId}</code>,
                  span: 2,
                },
                { key: 'template', label: '模板', children: <PlainValue value={query.data.templateId} /> },
                {
                  key: 'version',
                  label: '模板版本',
                  children: <PlainValue value={query.data.templateVersion} />,
                },
              ]}
            />
            <Table
              className="financial-table source-values"
              size="small"
              rowKey="field"
              pagination={false}
              dataSource={fields.map((field) => ({
                field,
                original: original[field],
                normalized: normalized[field],
              }))}
              columns={[
                { title: '字段', dataIndex: 'field', width: 160 },
                { title: '原始值', dataIndex: 'original', render: (value) => <PlainValue value={value} /> },
                { title: '规范值', dataIndex: 'normalized', render: (value) => <PlainValue value={value} /> },
              ]}
            />
            <div className="surface-heading" style={{ paddingLeft: 0, marginTop: 20 }}>
              <h3>原始单元格证据</h3>
            </div>
            <pre className="small" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
              {query.data.cellEvidence === undefined || query.data.cellEvidence === null
                ? '此记录暂无单元格证据'
                : JSON.stringify(query.data.cellEvidence, null, 2)}
            </pre>
            <div className="surface-heading" style={{ paddingLeft: 0, marginTop: 20 }}>
              <h3>应用规则版本</h3>
              <Tag>保留源值</Tag>
            </div>
            <div className="small muted" style={{ paddingTop: 14 }}>
              <PlainValue value={query.data.rules} />
            </div>
            <p className="small muted" style={{ marginTop: 24 }}>
              原始事实不能在此修改。请核对源文件并通过修订导入形成新版本。
            </p>
          </>
        )
      )}
    </Drawer>
  );
}
