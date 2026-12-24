import { AccountGuide } from '../AccountGuide';
import { useState } from 'react';
import { Button, Collapse, Drawer, Flex, Input, Menu, Pagination, Select, Table, Tabs, Tag } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { NavLink, useNavigate } from 'react-router-dom';
import { api, apiUrl } from '../../api/client';
import type { MasterRecord, Page } from '../../api/types';
import { EmptyState, ErrorState, PageHeader, PlainValue } from '../../components/States';
import { formatTime } from '../../components/format';
import { canWrite, useUser } from '../auth/session';
import { AccountTree } from './AccountTree';
import { MasterEditor } from './MasterEditor';
import { RuleEditor } from './RuleEditor';
import { masterTypes } from './masterTypes';
export function MasterPage({ type = 'companies' }: { type?: string }) {
  const navigate = useNavigate();
  const user = useUser();
  const [companyId, setCompanyId] = useState(user.companyIds[0] || '');
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<MasterRecord | 'new'>();
  const [history, setHistory] = useState<MasterRecord>();
  const [historyPage, setHistoryPage] = useState(1);
  const [tab, setTab] = useState('list');
  const list = useQuery({
    queryKey: ['master', type, companyId, search, page],
    queryFn: ({ signal }) =>
      api<Page<MasterRecord>>(
        apiUrl(`/master/${type}`, {
          companyId: type === 'companies' ? undefined : companyId,
          query: search,
          page,
          pageSize: 50,
        }),
        { signal },
      ),
    enabled: type === 'companies' || !!companyId,
  });
  const versions = useQuery({
    queryKey: ['master', 'versions', type, history?.companyId, history?.id, historyPage],
    queryFn: ({ signal }) =>
      api<Page<MasterRecord>>(
        apiUrl(`/master/${type}/${encodeURIComponent(history!.id)}/versions`, {
          companyId: history!.companyId,
          page: historyPage,
          pageSize: 50,
        }),
        { signal },
      ),
    enabled: !!history,
  });
  const editable = canWrite(user) && (type !== 'companies' || user.roles.includes('ADMIN'));
  const table = (
    <>
      <form
        className="filter-grid master-filter-grid"
        onSubmit={(event) => {
          event.preventDefault();
          setSearch(draft);
          setPage(1);
        }}
      >
        <Flex wrap gap={12} align="end" className="master-filter-fields">
          {type !== 'companies' && (
            <label className="filter-field">
              公司
              <Select
                aria-label="公司"
                placeholder="选择授权公司"
                value={companyId || undefined}
                options={user.companyIds.map((value) => ({ value, label: value }))}
                onChange={(value) => {
                  setCompanyId(value);
                  setPage(1);
                }}
              />
            </label>
          )}
          <label className="filter-field wide">
            编码 / 名称
            <Input
              aria-label="编码 / 名称"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="按编码或名称查询"
            />
          </label>
          <div className="filter-actions">
            <Button type="primary" htmlType="submit">
              查询
            </Button>
            <Button
              htmlType="button"
              onClick={() => {
                setDraft('');
                setSearch('');
                setPage(1);
              }}
            >
              重置
            </Button>
          </div>
        </Flex>
      </form>
      {list.error ? (
        <ErrorState error={list.error} retry={() => list.refetch()} />
      ) : (
        <Table<MasterRecord>
          className="financial-table"
          rowKey={(row) => `${row.companyId}:${row.id}`}
          size="small"
          loading={list.isFetching}
          dataSource={list.data?.items || []}
          scroll={{ x: 850 }}
          locale={{
            emptyText: (
              <EmptyState
                description={
                  type !== 'companies' && !companyId
                    ? '请先创建公司或取得公司授权'
                    : '暂无主数据，请添加或调整查询条件'
                }
              />
            ),
          }}
          pagination={{
            current: page,
            pageSize: 50,
            total: list.data?.total || 0,
            showSizeChanger: false,
            showTotal: (total) => `共 ${total} 条`,
            onChange: setPage,
          }}
          columns={[
            {
              title: '唯一编码',
              dataIndex: 'id',
              width: 140,
              render: (value) => <code className="inline-code">{value}</code>,
            },
            { title: '名称', dataIndex: 'name', width: 200 },
            { title: '所属公司', dataIndex: 'companyId', width: 120 },
            ...(type === 'accounts'
              ? [
                  {
                    title: '上级编码',
                    key: 'parent',
                    width: 130,
                    render: (_: unknown, record: MasterRecord) => <PlainValue value={record.data.parentId} />,
                  },
                ]
              : []),
            { title: '版本', dataIndex: 'version', width: 80, render: (value) => <Tag>v{value}</Tag> },
            { title: '生效时间', dataIndex: 'effectiveFrom', width: 165, render: formatTime },
            {
              title: '操作',
              key: 'actions',
              width: 160,
              fixed: 'right',
              render: (_, record) => (
                <>
                  <Button type="link" size="small" disabled={!editable} onClick={() => setEditing(record)}>
                    编辑版本
                  </Button>
                  <Button
                    type="link"
                    size="small"
                    onClick={() => {
                      setHistory(record);
                      setHistoryPage(1);
                    }}
                  >
                    版本记录
                  </Button>
                </>
              ),
            },
          ]}
        />
      )}
      <div className="table-footnote">
        编码与核准别名精确匹配。重名、缺失关系及未确认口径应保留并单独核对。
        {type === 'accounts' && ' 层级树仅显示存在根路径的科目；带有未解析上级编码的记录仍保留在列表中。'}
      </div>
    </>
  );
  return (
    <>
      <PageHeader
        eyebrow="DATA GOVERNANCE"
        title="主数据管理"
        description="统一主体与业务维度，所有变更形成可追溯的新版本。"
        extra={
          <Button
            type="primary"
            aria-label="新增主数据"
            icon={<PlusOutlined aria-hidden />}
            disabled={!editable || (type !== 'companies' && !companyId)}
            onClick={() => setEditing('new')}
          >
            新增主数据
          </Button>
        }
      />
      <div className="master-layout">
        <aside className="surface master-tabs">
          <Menu
            mode="inline"
            selectedKeys={[type]}
            inlineIndent={12}
            onClick={({ key, domEvent }) => {
              if (!(domEvent.target instanceof Element && domEvent.target.closest('a')))
                navigate(`/master/${key}`);
            }}
            items={Object.entries(masterTypes).map(([key, label]) => ({
              key,
              label: <NavLink to={`/master/${key}`}>{label}</NavLink>,
            }))}
          />
        </aside>
        <section className="surface">
          <div className="surface-heading">
            <div>
              <h2>{masterTypes[type] || type}</h2>
              <span className="muted small">
                {(
                  {
                    accounts: '按上级编码展开科目层级，逐级核对四级科目',
                    counterparties: '客户与客商按公司、唯一编码维护，同名记录须核准映射',
                    companies: '财务组织按公司主体维护，部门在所属公司下管理',
                    projects: '项目编码与原表名称的对应关系在「映射与核准别名」维护',
                    mappings: '项目、客商与财务组织按明确编码核准，保留映射版本',
                    rules: '合并范围、内部交易抵销与调整凭据待确认，暂不自动抵销',
                  } as Record<string, string>
                )[type] || ''}
              </span>
            </div>
            <span className="section-note">有效版本 · 当前授权范围</span>
          </div>
          {type === 'rules' && (
            <Collapse
              ghost
              items={[
                {
                  key: 'consolidation',
                  label: '合并与抵销规则 · 待核准',
                  children: (
                    <Table
                      size="small"
                      pagination={false}
                      rowKey="name"
                      dataSource={[
                        {
                          name: '合并范围',
                          basis: '合并主体清单、持股关系及生效期间',
                          check: '核对缺报、重复和范围变动',
                        },
                        {
                          name: '内部收入与成本',
                          basis: '交易双方、期间、币种与关联凭据',
                          check: '比对双方金额，差异留待复核',
                        },
                        {
                          name: '内部往来',
                          basis: '应收应付科目与对方主体编码',
                          check: '核对双方余额与未匹配项',
                        },
                        {
                          name: '调整分录',
                          basis: '调整凭据、规则版本和审批记录',
                          check: '规则确认前不生成分录',
                        },
                      ]}
                      columns={[
                        { title: '规则', dataIndex: 'name' },
                        { title: '核对依据', dataIndex: 'basis' },
                        { title: '处理方式', dataIndex: 'check' },
                      ]}
                    />
                  ),
                },
              ]}
            />
          )}
          {type === 'accounts' ? (
            <div>
              <Tabs
                className="master-tabs-content"
                activeKey={tab}
                onChange={setTab}
                items={[
                  { key: 'list', label: '科目列表' },
                  { key: 'tree', label: '层级树' },
                  { key: 'guide', label: '常用科目对照' },
                ]}
              />
              {tab === 'guide' ? (
                <AccountGuide />
              ) : tab === 'list' ? (
                table
              ) : (
                <div className="surface-body account-tree-panel">
                  <Select
                    aria-label="树公司"
                    value={companyId || undefined}
                    options={user.companyIds.map((value) => ({ value, label: value }))}
                    onChange={setCompanyId}
                    className="account-tree-company"
                  />
                  {companyId ? (
                    <AccountTree key={companyId} companyId={companyId} />
                  ) : (
                    <EmptyState description="请先选择公司" />
                  )}
                </div>
              )}
            </div>
          ) : (
            table
          )}
        </section>
      </div>
      {editing && type === 'rules' ? (
        <RuleEditor
          record={editing === 'new' ? undefined : editing}
          companyId={companyId}
          onClose={() => setEditing(undefined)}
        />
      ) : (
        editing && (
          <MasterEditor
            type={type}
            record={editing === 'new' ? undefined : editing}
            companyId={companyId}
            onClose={() => setEditing(undefined)}
          />
        )
      )}
      <Drawer
        title={`版本记录 · ${history?.name || ''}`}
        open={!!history}
        size={780}
        onClose={() => setHistory(undefined)}
      >
        {versions.error ? (
          <ErrorState error={versions.error} />
        ) : (
          <Table<MasterRecord>
            className="financial-table"
            rowKey="version"
            size="small"
            loading={versions.isFetching}
            dataSource={versions.data?.items || []}
            pagination={{
              current: historyPage,
              pageSize: 50,
              total: versions.data?.total || 0,
              onChange: setHistoryPage,
              showSizeChanger: false,
            }}
            columns={[
              { title: '版本', dataIndex: 'version', width: 70 },
              { title: '名称', dataIndex: 'name' },
              { title: '变更原因', dataIndex: 'reason' },
              { title: '生效时间', dataIndex: 'effectiveFrom', render: formatTime },
            ]}
            expandable={{ expandedRowRender: (record) => <DescriptionsData record={record} /> }}
          />
        )}
      </Drawer>
    </>
  );
}
function DescriptionsData({ record }: { record: MasterRecord }) {
  return (
    <div>
      {Object.entries(record.data).map(([key, value]) => (
        <div className="manifest-row" key={key}>
          <span className="key">{key}</span>
          <PlainValue value={value} />
        </div>
      ))}
    </div>
  );
}
