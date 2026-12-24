import { useState } from 'react';
import { Button, Input, Select, Table, Tag } from 'antd';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api, apiUrl } from '../../api/client';
import type { ImportBatch, Page } from '../../api/types';
import { EmptyState, ErrorState, PageHeader, StatusTag } from '../../components/States';
import { formatTime } from '../../components/format';
import { canWrite, useUser } from '../auth/session';
import { canReadAudit } from '../admin/adminTypes';
import { DateField } from '../../components/DateField';
import { RouteButton } from '../../components/RouteButton';
export function ImportList({
  embedded = false,
  active = true,
  onOpenBatch,
  onViewAudit,
  onNewImport,
  onTemplates,
}: {
  embedded?: boolean;
  active?: boolean;
  onOpenBatch?: (id: string) => void;
  onViewAudit?: () => void;
  onNewImport?: () => void;
  onTemplates?: () => void;
} = {}) {
  const user = useUser();
  const showAudit = canReadAudit(user);
  const initial = { status: '', module: '', templateId: '', companyId: '', period: '' };
  const [draft, setDraft] = useState(initial);
  const [filters, setFilters] = useState(initial);
  const [page, setPage] = useState(1);
  const batches = useQuery({
    queryKey: ['imports', filters, page],
    queryFn: ({ signal }) =>
      api<Page<ImportBatch>>(apiUrl('/imports', { ...filters, page, pageSize: 50 }), { signal }),
    enabled: active,
    refetchInterval: (query) =>
      active &&
      query.state.data?.items.some((batch) =>
        ['QUEUED', 'PARSING', 'VALIDATING', 'APPLYING'].includes(batch.status),
      )
        ? 2000
        : false,
  });
  return (
    <>
      {!embedded && (
        <PageHeader
          eyebrow="IMPORT HISTORY"
          title="导入记录"
          description="查看各功能的导入进度、校验结果和历史版本。日常导入可直接在对应功能页完成。"
          extra={
            <>
              <RouteButton to="/templates">标准模板库</RouteButton>
              {canWrite(user) && (
                <RouteButton type="primary" to="/imports/new" icon={<PlusOutlined aria-hidden />}>
                  新建导入
                </RouteButton>
              )}
            </>
          }
        />
      )}
      {embedded && (
        <div className="table-toolbar">
          <span className="small muted">查看各功能的导入记录、校验结果和历史版本。</span>
          <div className="table-toolbar-actions">
            <Button onClick={onTemplates}>标准模板库</Button>
            {canWrite(user) && (
              <Button icon={<PlusOutlined aria-hidden />} onClick={onNewImport}>
                新建导入
              </Button>
            )}
          </div>
        </div>
      )}
      <section className="surface">
        <form
          className="filter-grid"
          onSubmit={(event) => {
            event.preventDefault();
            setFilters({ ...draft });
            setPage(1);
          }}
        >
          <label className="filter-field">
            处理状态
            <Select
              aria-label="处理状态"
              value={draft.status || undefined}
              allowClear
              placeholder="全部状态"
              onChange={(status) => setDraft({ ...draft, status: status || '' })}
              options={[
                ['QUEUED', '排队中'],
                ['PARSING', '解析中'],
                ['VALIDATING', '校验中'],
                ['READY', '待生效'],
                ['INVALID', '校验未通过'],
                ['RETURNED', '已打回'],
                ['APPLIED', '已生效'],
                ['FAILED', '处理失败'],
              ].map(([value, label]) => ({ value, label }))}
            />
          </label>
          <label className="filter-field">
            业务模块
            <Select
              aria-label="业务模块"
              value={draft.module || undefined}
              allowClear
              placeholder="全部模块"
              onChange={(module) => setDraft({ ...draft, module: module || '' })}
              options={[
                { value: 'revenue', label: '收入成本' },
                { value: 'expense', label: '费用分析' },
                { value: 'investment', label: '投资与基金' },
                { value: 'master', label: '主数据' },
              ]}
            />
          </label>
          <label className="filter-field">
            公司
            <Select
              aria-label="公司"
              value={draft.companyId || undefined}
              allowClear
              placeholder="全部授权公司"
              onChange={(companyId) => setDraft({ ...draft, companyId: companyId || '' })}
              options={user.companyIds.map((value) => ({ value, label: value }))}
            />
          </label>
          <label className="filter-field">
            期间
            <DateField
              aria-label="期间"
              value={draft.period}
              onChange={(period) => setDraft({ ...draft, period })}
            />
          </label>
          <label className="filter-field">
            模板编码
            <Input
              aria-label="模板编码"
              value={draft.templateId}
              placeholder="输入模板编码"
              onChange={(event) => setDraft({ ...draft, templateId: event.target.value })}
            />
          </label>
          <div className="filter-actions">
            <Button htmlType="submit" type="primary">
              查询批次
            </Button>
            <Button
              onClick={() => {
                setDraft(initial);
                setFilters(initial);
                setPage(1);
              }}
            >
              重置
            </Button>
          </div>
        </form>
        <div className="applied-bar">
          <span>已应用范围</span>
          <Tag>{filters.companyId || '全部授权公司'}</Tag>
          <Tag>{filters.period || '全部期间'}</Tag>
          {JSON.stringify(filters) !== JSON.stringify(draft) && (
            <span className="draft-indicator">筛选待查询</span>
          )}
        </div>
      </section>
      {batches.error ? (
        <ErrorState error={batches.error} retry={() => batches.refetch()} />
      ) : (
        <section className="surface import-history-surface">
          <div className="table-toolbar">
            <div className="table-title">
              导入批次<span className="count-badge">{batches.data?.total ?? '—'}</span>
            </div>
            <Button
              aria-label="刷新批次"
              size="small"
              icon={<ReloadOutlined aria-hidden />}
              onClick={() => batches.refetch()}
            >
              刷新
            </Button>
          </div>
          <Table<ImportBatch>
            className="financial-table"
            rowKey="id"
            size="small"
            dataSource={batches.data?.items || []}
            loading={batches.isFetching}
            scroll={{ x: 1000 }}
            locale={{ emptyText: <EmptyState description="暂无导入批次，下载标准模板后开始导入" /> }}
            pagination={{
              current: page,
              pageSize: 50,
              total: batches.data?.total || 0,
              showSizeChanger: false,
              showTotal: (total) => `共 ${total.toLocaleString('zh-CN')} 条`,
              onChange: setPage,
            }}
            columns={[
              {
                title: '文件 / 批次',
                width: 265,
                render: (_, batch) => (
                  <div>
                    {onOpenBatch ? (
                      <Button type="link" size="small" onClick={() => onOpenBatch(batch.id)}>
                        {batch.filename}
                      </Button>
                    ) : (
                      <Link to={`/imports/${batch.id}`}>{batch.filename}</Link>
                    )}
                    <div className="small muted import-batch-id">{batch.id}</div>
                  </div>
                ),
              },
              { title: '数据集', dataIndex: 'dataset', width: 155 },
              { title: '模板版本', dataIndex: 'templateVersion', width: 80, render: (value) => `v${value}` },
              {
                title: '状态',
                dataIndex: 'status',
                width: 115,
                render: (status) => <StatusTag status={status} />,
              },
              {
                title: '数据行',
                dataIndex: 'totalRows',
                width: 85,
                align: 'right',
                render: (value) => value?.toLocaleString('zh-CN') ?? '—',
              },
              {
                title: '错误 / 警告',
                width: 110,
                render: (_, batch) => (
                  <span className={batch.errorRows ? 'negative' : ''}>
                    {batch.errorRows ?? '—'} / {batch.warningRows ?? '—'}
                  </span>
                ),
              },
              { title: '上传时间', dataIndex: 'createdAt', width: 170, render: formatTime },
              {
                title: '操作',
                width: showAudit ? 164 : 85,
                fixed: 'right',
                render: (_, batch) => (
                  <>
                    {onOpenBatch ? (
                      <Button type="link" size="small" onClick={() => onOpenBatch(batch.id)}>
                        查看详情
                      </Button>
                    ) : (
                      <Link to={`/imports/${batch.id}`}>查看详情</Link>
                    )}
                    {showAudit && (
                      <Link
                        className="import-audit-link"
                        to={`/audit?importId=${encodeURIComponent(batch.id)}`}
                        onClick={onViewAudit}
                      >
                        查看审计
                      </Link>
                    )}
                  </>
                ),
              },
            ]}
          />
          <div className="table-footnote">
            通过「上传并导入」提交的新增数据校验通过后自动生效。重复或覆盖更新需确认，已锁定期间请先重开。
          </div>
        </section>
      )}
    </>
  );
}
