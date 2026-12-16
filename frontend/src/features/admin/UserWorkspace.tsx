import { useState } from 'react';
import { Alert, Button, Result, Table, Tag } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { api, apiUrl } from '../../api/client';
import type { Page } from '../../api/types';
import { EmptyState, ErrorState, PageHeader } from '../../components/States';
import { useUser } from '../auth/session';
import { canManageUsers, moduleNames, roleNames, type AccountSummary } from './adminTypes';
import { UserEditor } from './UserEditor';
export function UserWorkspace() {
  const user = useUser();
  const allowed = canManageUsers(user);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<AccountSummary | 'new'>();
  const [saved, setSaved] = useState(false);
  const query = useQuery({
    queryKey: ['admin-users', page],
    queryFn: ({ signal }) =>
      api<Page<AccountSummary>>(apiUrl('/admin/users', { page, pageSize: 50 }), { signal }),
    enabled: allowed,
  });
  if (!allowed) return <Result status="403" title="仅系统管理员可管理用户" />;
  return (
    <>
      <PageHeader
        eyebrow="ACCESS MANAGEMENT"
        title="用户与权限"
        description="按角色、公司和模块共同授权。列表仅包含当前账号可完整管理范围内的用户。"
        extra={
          <Button
            type="primary"
            onClick={() => {
              setSaved(false);
              setEditing('new');
            }}
          >
            新增用户
          </Button>
        }
      />
      {saved && <Alert type="success" showIcon title="用户与授权已保存" style={{ marginBottom: 16 }} />}
      {query.error ? (
        <ErrorState error={query.error} retry={() => query.refetch()} />
      ) : (
        <section className="surface">
          <Table<AccountSummary>
            className="financial-table"
            size="small"
            rowKey="id"
            dataSource={query.data?.items || []}
            loading={query.isFetching}
            scroll={{ x: 1000 }}
            pagination={{
              current: page,
              pageSize: 50,
              total: query.data?.total || 0,
              onChange: setPage,
              showSizeChanger: false,
            }}
            locale={{ emptyText: <EmptyState description="当前管理范围暂无用户" /> }}
            columns={[
              { title: '账号', dataIndex: 'username', width: 175 },
              { title: '显示名称', dataIndex: 'displayName', width: 135 },
              {
                title: '状态',
                dataIndex: 'enabled',
                width: 80,
                render: (enabled) => (
                  <Tag color={enabled ? 'green' : undefined}>{enabled ? '启用' : '停用'}</Tag>
                ),
              },
              {
                title: '角色',
                dataIndex: 'roles',
                render: (roles: string[]) =>
                  roles.map((role) => <Tag key={role}>{roleNames[role] || role}</Tag>),
              },
              {
                title: '公司范围',
                dataIndex: 'companyIds',
                render: (values: string[]) => values.join('、') || '未授权',
              },
              {
                title: '模块范围',
                dataIndex: 'modules',
                render: (values: string[]) =>
                  values.map((value) => moduleNames[value] || value).join('、') || '未授权',
              },
              {
                title: '操作',
                width: 100,
                fixed: 'right',
                render: (_, account) => (
                  <Button
                    type="link"
                    size="small"
                    onClick={() => {
                      setSaved(false);
                      setEditing(account);
                    }}
                  >
                    编辑授权
                  </Button>
                ),
              },
            ]}
          />
        </section>
      )}
      {editing && (
        <UserEditor
          account={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(undefined)}
          onSaved={() => setSaved(true)}
        />
      )}
    </>
  );
}
