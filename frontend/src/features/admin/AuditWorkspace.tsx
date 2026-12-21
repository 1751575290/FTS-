import { useState } from 'react';
import { Button, Drawer, Input, Result, Select, Table, Tag } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { api, apiUrl } from '../../api/client';
import type { Page } from '../../api/types';
import { EmptyState, ErrorState, PageHeader } from '../../components/States';
import { formatTime } from '../../components/format';
import { useUser } from '../auth/session';
import { canReadAudit, moduleNames } from './adminTypes';
interface AuditEvent {
  id: string;
  actorId: string;
  action: string;
  module: string;
  companyId: string | null;
  companyIds?: string[];
  targetType: string;
  targetId: string;
  occurredAt: string;
  details: unknown;
}
const importActions: Record<string, string> = {
  IMPORT_UPLOADED: '上传批次',
  IMPORT_APPLIED: '批次生效',
  IMPORT_RETURNED: '打回批次',
};
export function AuditWorkspace() {
  const [params, setParams] = useSearchParams();
  const importId = params.get('importId') || '';
  return (
    <AuditEvents
      key={importId}
      importId={importId}
      clearBatch={() => {
        const next = new URLSearchParams(params);
        next.delete('importId');
        setParams(next);
      }}
    />
  );
}
function AuditEvents({ importId, clearBatch }: { importId: string; clearBatch: () => void }) {
  const user = useUser();
  const allowed = canReadAudit(user);
  const [draft, setDraft] = useState({
    companyId: '',
    module: importId ? 'imports' : '',
    action: '',
    importId,
  });
  const [scope, setScope] = useState(draft);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<AuditEvent>();
  const query = useQuery({
    queryKey: ['audit', scope, page],
    queryFn: ({ signal }) =>
      api<Page<AuditEvent>>(apiUrl('/audit-events', { ...scope, page, pageSize: 50 }), { signal }),
    enabled: allowed,
    refetchOnMount: 'always',
  });
  if (!allowed) return <Result status="403" title="当前角色无权查看审计记录" />;
  return (
    <>
      <PageHeader
        eyebrow="AUDIT TRAIL"
        title="操作审计"
        description="导入记录需核验批次的全部公司及所属业务模块权限。全局用户操作仅向有管理权限的账号展示。"
      />
      <section className="surface">
        <form
          className="filter-grid"
          onSubmit={(event) => {
            event.preventDefault();
            setScope({ ...draft });
            setPage(1);
          }}
        >
          <label className="filter-field">
            审计公司
            <Select
              aria-label="审计公司"
              allowClear
              value={draft.companyId || undefined}
              placeholder="全部授权公司"
              options={user.companyIds.map((value) => ({ value, label: value }))}
              onChange={(companyId) => setDraft({ ...draft, companyId: companyId || '' })}
            />
          </label>
          <label className="filter-field">
            审计模块
            <Select
              aria-label="审计模块"
              disabled={!!importId}
              allowClear
              value={draft.module || undefined}
              placeholder="全部授权模块"
              options={user.modules.map((value) => ({ value, label: moduleNames[value] || value }))}
              onChange={(module) => setDraft({ ...draft, module: module || '' })}
            />
          </label>
          <label className="filter-field">
            操作类型
            <Input
              aria-label="操作类型"
              value={draft.action}
              onChange={(event) => setDraft({ ...draft, action: event.target.value })}
              placeholder="精确操作编码"
            />
          </label>
          <Button type="primary" htmlType="submit">
            查询审计
          </Button>
        </form>
        <div className="applied-bar">
          <span>已应用</span>
          <Tag>{scope.companyId || '全部授权公司'}</Tag>
          <Tag>{moduleNames[scope.module] || '全部授权模块'}</Tag>
          <Tag>{scope.action || '全部操作'}</Tag>
          {importId && (
            <>
              <Tag>导入批次 {importId}</Tag>
              <Button type="link" size="small" onClick={clearBatch}>
                清除批次筛选
              </Button>
            </>
          )}
          {JSON.stringify(scope) !== JSON.stringify(draft) && (
            <span className="draft-indicator">条件已修改，请查询</span>
          )}
        </div>
      </section>
      {query.error ? (
        <ErrorState error={query.error} retry={() => query.refetch()} />
      ) : (
        <section className="surface" style={{ marginTop: 18 }}>
          <Table<AuditEvent>
            className="financial-table"
            size="small"
            rowKey="id"
            loading={query.isFetching}
            dataSource={query.data?.items || []}
            locale={{ emptyText: <EmptyState description="此授权范围暂无审计记录" /> }}
            pagination={{
              current: page,
              pageSize: 50,
              total: query.data?.total || 0,
              onChange: setPage,
              showSizeChanger: false,
            }}
            scroll={{ x: 1100 }}
            columns={[
              { title: '发生时间', dataIndex: 'occurredAt', render: formatTime, width: 175 },
              { title: '操作人', dataIndex: 'actorId', width: 180 },
              {
                title: '操作类型',
                dataIndex: 'action',
                width: 180,
                render: (value: string) => importActions[value] || value,
              },
              { title: '模块', dataIndex: 'module', render: (value: string) => moduleNames[value] || value },
              {
                title: '公司',
                dataIndex: 'companyId',
                render: (value, event) => event.companyIds?.join('、') || value || '全局操作',
              },
              {
                title: '目标类型',
                dataIndex: 'targetType',
                render: (value) => (value === 'import' ? '导入批次' : value),
              },
              { title: '目标编码', dataIndex: 'targetId' },
              {
                title: '依据',
                width: 125,
                fixed: 'right',
                render: (_, event) => (
                  <Button type="link" size="small" onClick={() => setSelected(event)}>
                    查看审计依据
                  </Button>
                ),
              },
            ]}
          />
        </section>
      )}
      <Drawer open={!!selected} onClose={() => setSelected(undefined)} title="审计事件依据" size={640}>
        <p>
          {selected?.action} · {selected?.targetType}
        </p>
        <pre className="evidence-json">{JSON.stringify(selected, null, 2)}</pre>
      </Drawer>
    </>
  );
}
