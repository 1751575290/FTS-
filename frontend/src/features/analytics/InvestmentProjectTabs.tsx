import { Alert, Button, Descriptions, Tabs, Tag } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { DataRow, Field, Lineage } from '../../api/types';
import { ErrorState, LoadingState } from '../../components/States';
import { formatDecimal, isDecimalType } from '../../components/format';

function ProjectDetail({
  dataset,
  row,
  fields,
  onSource,
}: {
  dataset: string;
  row: DataRow;
  fields: Field[];
  onSource: (row: DataRow) => void;
}) {
  const result = useQuery({
    queryKey: ['project-lineage', dataset, row.id],
    queryFn: ({ signal }) =>
      api<Lineage>(`/datasets/${encodeURIComponent(dataset)}/rows/${encodeURIComponent(row.id)}/lineage`, {
        signal,
      }),
    staleTime: 0,
    refetchOnMount: 'always',
  });
  if (result.isPending) return <LoadingState />;
  if (result.error) return <ErrorState error={result.error} retry={() => result.refetch()} />;
  const values = result.data.normalizedValues || {};
  return (
    <div className="surface-body">
      <Alert
        type="info"
        showIcon
        title="财报未提供与数值为零分别展示"
        description="未提供的字段不参与补零；本页展示导入记录的原有期间与数值。独立项目财报的详情模板接入后继续扩展。"
      />
      <Descriptions
        size="small"
        column={{ xs: 1, md: 2, xl: 3 }}
        className="project-fields"
        items={fields.map((field) => {
          const value = values[field.key];
          return {
            key: field.key,
            label: field.label,
            children:
              value === null || value === undefined || value === '' ? (
                <Tag>未提供</Tag>
              ) : isDecimalType(field.type) ? (
                <span className="numeric">{formatDecimal(value)}</span>
              ) : (
                String(value)
              ),
          };
        })}
      />
      <div className="table-footnote">
        记录来自批次 {result.data.batchId || row.batchId}
        ；按各字段原有币种、单位与期间阅读，金额和比例不互相换算。
      </div>
      <Button onClick={() => onSource(row)}>查看项目来源</Button>
    </div>
  );
}

export function InvestmentProjectTabs({
  dataset,
  rows,
  active,
  fields,
  onChange,
  onClose,
  onSource,
}: {
  dataset: string;
  rows: DataRow[];
  active: string;
  fields: Field[];
  onChange: (id: string) => void;
  onClose: (id: string) => void;
  onSource: (row: DataRow) => void;
}) {
  if (!rows.length) return null;
  return (
    <section className="surface investment-projects" aria-label="投资项目详情">
      <div className="surface-heading">
        <h2>项目详情</h2>
        <span className="section-note">在同一页面切换项目 · 来源记录固定</span>
      </div>
      <Tabs
        type="editable-card"
        hideAdd
        activeKey={active}
        onChange={onChange}
        destroyOnHidden
        onEdit={(key, action) => {
          if (action === 'remove') onClose(String(key));
        }}
        items={rows.map((row) => ({
          key: row.id,
          label: [
            row.values.investeeName ||
              row.values.projectName ||
              row.values.investeeId ||
              row.values.projectId ||
              row.id,
            row.values.companyId,
            row.values.asOfDate,
          ]
            .filter(Boolean)
            .join(' · '),
          children: <ProjectDetail dataset={dataset} row={row} fields={fields} onSource={onSource} />,
        }))}
      />
    </section>
  );
}
