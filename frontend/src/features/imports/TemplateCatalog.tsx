import { useState } from 'react';
import { Button, Drawer, Table, Tag } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api, apiUrl } from '../../api/client';
import type { Template } from '../../api/types';
import { ErrorState, LoadingState, PageHeader } from '../../components/States';
export function TemplateCatalog({
  embedded = false,
  onUseTemplate,
}: { embedded?: boolean; onUseTemplate?: (template: Template) => void } = {}) {
  const [selected, setSelected] = useState<string>();
  const templates = useQuery({
    queryKey: ['templates'],
    queryFn: ({ signal }) => api<Template[]>('/templates', { signal }),
  });
  const detail = useQuery({
    queryKey: ['template', selected],
    queryFn: ({ signal }) => api<Template>(`/templates/${encodeURIComponent(selected!)}`, { signal }),
    enabled: !!selected,
  });
  return (
    <>
      {!embedded && (
        <PageHeader
          eyebrow="TEMPLATE CATALOG"
          title="标准模板库"
          description="固定字段、明确分区与版本，下载说明和独立的合成示例后填报。"
        />
      )}
      {templates.error ? (
        <ErrorState error={templates.error} retry={() => templates.refetch()} />
      ) : (
        <section className="surface">
          <div className="surface-heading">
            <h2>已发布模板</h2>
            <span className="section-note">禁止执行上传公式 · 不使用 AI 解析</span>
          </div>
          <Table<Template>
            className="financial-table"
            rowKey="id"
            size="small"
            loading={templates.isFetching}
            dataSource={templates.data || []}
            pagination={false}
            columns={[
              { title: '模板名称', dataIndex: 'name', width: 220 },
              {
                title: '数据集',
                dataIndex: 'dataset',
                width: 160,
                render: (value) => <code className="small">{value}</code>,
              },
              { title: '版本', dataIndex: 'version', width: 80, render: (value) => <Tag>v{value}</Tag> },
              { title: '字段', dataIndex: 'fieldCount', width: 70 },
              { title: '说明', dataIndex: 'description' },
              {
                title: '操作',
                width: 225,
                render: (_, template) => (
                  <>
                    <Button type="link" size="small" onClick={() => setSelected(template.id)}>
                      字段说明
                    </Button>
                    <Button
                      type="link"
                      size="small"
                      href={apiUrl(`/templates/${encodeURIComponent(template.id)}/download`)}
                    >
                      下载
                    </Button>
                    {onUseTemplate ? (
                      <Button type="link" size="small" onClick={() => onUseTemplate(template)}>
                        使用此模板
                      </Button>
                    ) : (
                      <Link to={`/imports/new?templateId=${encodeURIComponent(template.id)}`}>
                        使用此模板
                      </Link>
                    )}
                  </>
                ),
              },
            ]}
          />
        </section>
      )}
      <Drawer
        title={detail.data?.name || '模板说明'}
        open={!!selected}
        size={720}
        onClose={() => setSelected(undefined)}
      >
        {detail.isPending ? (
          <LoadingState />
        ) : detail.error ? (
          <ErrorState error={detail.error} />
        ) : (
          <>
            <p className="small muted">
              分区字段：{detail.data?.partitionFields?.join('、') || '详见模板说明'} · 版本{' '}
              {detail.data?.version}
            </p>
            <Table
              className="financial-table"
              size="small"
              rowKey="key"
              pagination={false}
              dataSource={detail.data?.fields || []}
              columns={[
                { title: '字段', dataIndex: 'label', width: 170 },
                { title: '类型', dataIndex: 'type', width: 100 },
                { title: '必填', dataIndex: 'required', width: 60, render: (value) => (value ? '是' : '否') },
                { title: '说明', dataIndex: 'description' },
              ]}
            />
          </>
        )}
      </Drawer>
    </>
  );
}
