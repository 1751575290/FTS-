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
export function ImportList() {
  const user = useUser();
  const initial = { status: '', module: '', templateId: '', companyId: '', period: '' };
  const [draft, setDraft] = useState(initial);
  const [filters, setFilters] = useState(initial);
  const [page, setPage] = useState(1);
  const batches = useQuery({
    queryKey: ['imports', filters, page],
    queryFn: ({ signal }) =>
      api<Page<ImportBatch>>(apiUrl('/imports', { ...filters, page, pageSize: 50 }), { signal }),
    refetchInterval: (query) =>
      query.state.data?.items.some((batch) =>
        ['QUEUED', 'PARSING', 'VALIDATING', 'APPLYING'].includes(batch.status),
      )
        ? 2000
        : false,
  });
  return (
    <>
      <PageHeader
        eyebrow="IMPORT CENTER"
        title="导入中心"
        description="从上传、校验到版本生效，追踪每一次财务数据变更。"
        extra={
          <>
            <Link className="ant-btn ant-btn-default" to="/templates">
              标准模板库
            </Link>
            {canWrite(user) && (
              <Link className="ant-btn ant-btn-primary" to="/imports/new">
                <PlusOutlined aria-hidden /> 新建导入
              </Link>
            )}
          </>
        }
      />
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
            <input
              type="month"
              aria-label="期间"
              value={draft.period}
              onChange={(event) => setDraft({ ...draft, period: event.target.value })}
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
        <section className="surface" style={{ marginTop: 18 }}>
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
              onChange: setPage,
            }}
            columns={[
              {
                title: '文件 / 批次',
                width: 265,
                render: (_, batch) => (
                  <div>
                    <Link to={`/imports/${batch.id}`}>{batch.filename}</Link>
                    <div className="small muted" style={{ marginTop: 4 }}>
                      {batch.id}
                    </div>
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
                width: 85,
                fixed: 'right',
                render: (_, batch) => <Link to={`/imports/${batch.id}`}>查看详情</Link>,
              },
            ]}
          />
          <div className="table-footnote">
            校验通过后需明确确认生效。新批次失败不会改变已有有效版本，已发布期间受锁定规则保护。
          </div>
        </section>
      )}
    </>
  );
}
