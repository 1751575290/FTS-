import { useState, type Key } from 'react';
import { Alert, Button, Checkbox, Select, Space, Table, Tabs, Tag, Tooltip } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { Dataset, Page } from '../../api/types';
import { ErrorState, PageHeader } from '../../components/States';
import { formatTime } from '../../components/format';
import { canWrite, useUser } from '../auth/session';
import { businessModules, versionStatus, type DataVersion } from './versionTypes';
import { VersionActionDialog } from './VersionActionDialog';
import { VersionHistoryDrawer } from './VersionHistoryDrawer';

export function DataManagement() {
  const user = useUser();
  const client = useQueryClient();
  const tabs = businessModules.filter((module) => user.modules.includes(module.key));
  const [module, setModule] = useState(tabs[0]?.key || '');
  const [filters, setFilters] = useState<{ dataset?: string; companyId?: string; includeDeleted: boolean }>({
    includeDeleted: false,
  });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Key[]>([]);
  const [deleting, setDeleting] = useState<DataVersion[]>();
  const [detail, setDetail] = useState<string>();
  const [notice, setNotice] = useState('');
  const catalog = useQuery({
    queryKey: ['datasets'],
    queryFn: ({ signal }) => api<Dataset[]>('/datasets', { signal }),
  });
  const params = new URLSearchParams({
    module,
    includeDeleted: String(filters.includeDeleted),
    page: String(page),
    pageSize: '20',
  });
  if (filters.dataset) params.set('dataset', filters.dataset);
  if (filters.companyId) params.set('companyId', filters.companyId);
  const list = useQuery({
    queryKey: ['data-versions', module, filters, page],
    enabled: !!module,
    queryFn: ({ signal }) => api<Page<DataVersion>>(`/data-versions?${params}`, { signal }),
  });
  const updateFilters = (next: typeof filters) => {
    setFilters(next);
    setPage(1);
    setSelected([]);
  };
  const changed = (message: string) => {
    setNotice(message);
    setDeleting(undefined);
    setDetail(undefined);
    setSelected([]);
    void client.invalidateQueries();
  };
  const rows = list.data?.items || [];
  return (
    <section className="version-management" aria-label="数据版本管理">
      <PageHeader
        eyebrow="SYSTEM SETTINGS"
        title="数据管理"
        description="按业务数据表保留每次导入和恢复的版本，支持查看历史明细、恢复和删除。"
        extra={
          <Button
            icon={<ReloadOutlined />}
            onClick={() => {
              setSelected([]);
              void list.refetch();
            }}
          >
            刷新
          </Button>
        }
      />
      {notice && (
        <Alert
          showIcon
          type="success"
          title={notice}
          closable
          onClose={() => setNotice('')}
          style={{ marginBottom: 12 }}
        />
      )}
      <Tabs
        activeKey={module}
        items={tabs}
        onChange={(next) => {
          setModule(next);
          updateFilters({ includeDeleted: false });
        }}
      />
      <div className="version-filter-bar">
        <label>
          数据表
          <Select
            aria-label="数据表"
            value={filters.dataset}
            placeholder="全部数据表"
            allowClear
            onChange={(dataset) => updateFilters({ ...filters, dataset })}
            style={{ width: 260 }}
            options={(catalog.data || [])
              .filter((dataset) => dataset.module === module)
              .map((dataset) => ({ value: dataset.id, label: dataset.name }))}
          />
        </label>
        <label>
          公司
          <Select
            aria-label="版本公司"
            value={filters.companyId}
            placeholder="全部公司"
            allowClear
            showSearch
            optionFilterProp="label"
            onChange={(companyId) => updateFilters({ ...filters, companyId })}
            style={{ width: 180 }}
            options={user.companyIds.map((id) => ({
              value: id,
              label: user.companies?.find((company) => company.id === id)?.name || id,
            }))}
          />
        </label>
        <Checkbox
          checked={filters.includeDeleted}
          onChange={(e) => updateFilters({ ...filters, includeDeleted: e.target.checked })}
        >
          显示已删除版本
        </Checkbox>
        <Button onClick={() => updateFilters({ includeDeleted: false })}>重置</Button>
      </div>
      {catalog.error && <ErrorState error={catalog.error} />}
      {list.error && <ErrorState error={list.error} />}
      <div className="table-title">
        <Space>
          <strong>版本记录</strong>
          <span className="muted">共 {list.data?.total || 0} 个版本</span>
        </Space>
        {canWrite(user) && (
          <Button
            danger
            disabled={!selected.length}
            onClick={() => setDeleting(rows.filter((row) => selected.includes(row.id)))}
          >
            批量删除（{selected.length}）
          </Button>
        )}
      </div>
      <Table<DataVersion>
        size="small"
        rowKey="id"
        loading={list.isFetching}
        dataSource={rows}
        scroll={{ x: 1250 }}
        sticky
        rowSelection={
          canWrite(user)
            ? {
                selectedRowKeys: selected,
                onChange: setSelected,
                getCheckboxProps: (row) => ({ disabled: !row.canDelete }),
              }
            : undefined
        }
        pagination={{
          current: page,
          pageSize: 20,
          total: list.data?.total || 0,
          showSizeChanger: false,
          onChange: (next) => {
            setPage(next);
            setSelected([]);
          },
        }}
        columns={[
          {
            title: '版本号',
            dataIndex: 'versionNumber',
            width: 85,
            render: (value) => <strong>V{value}</strong>,
          },
          { title: '数据表', dataIndex: 'datasetName', width: 170 },
          { title: '版本发布日期', dataIndex: 'publishedAt', width: 175, render: formatTime },
          { title: '版本发布人', dataIndex: 'publishedByName', width: 120 },
          {
            title: '数据量',
            dataIndex: 'rowCount',
            align: 'right',
            width: 90,
            render: (value) => `${value.toLocaleString()} 条`,
          },
          {
            title: '公司范围',
            width: 180,
            render: (_, row) => (
              <Tooltip title={row.companies.map((c) => `${c.name}（${c.id}）`).join('、')}>
                <span>
                  {row.companies.length > 1
                    ? `${row.companies[0].name} 等 ${row.companies.length} 家`
                    : row.companies[0]?.name}
                </span>
              </Tooltip>
            ),
          },
          {
            title: '期间范围',
            width: 155,
            render: (_, row) => (
              <Tooltip title={row.periods.join('、')}>
                <span>
                  {row.periods.length > 1
                    ? `${row.periods[0]} ～ ${row.periods.at(-1)}`
                    : row.periods[0] || '参考数据'}
                </span>
              </Tooltip>
            ),
          },
          {
            title: '变更方式',
            dataIndex: 'operation',
            width: 95,
            render: (value) => (value === 'RESTORE' ? '历史恢复' : '数据导入'),
          },
          {
            title: '状态',
            dataIndex: 'status',
            width: 110,
            render: (value: DataVersion['status'], row) => (
              <Tooltip
                title={
                  row.deletionReason || (value === 'PARTIAL' ? '部分公司或期间已被后续版本更新' : undefined)
                }
              >
                <Tag color={value === 'ACTIVE' ? 'success' : value === 'PARTIAL' ? 'warning' : undefined}>
                  {versionStatus[value]}
                </Tag>
              </Tooltip>
            ),
          },
          {
            title: '操作',
            key: 'actions',
            fixed: 'right',
            width: 175,
            render: (_, row) => (
              <Space size={4}>
                <Button type="link" size="small" onClick={() => setDetail(row.id)}>
                  查看明细
                </Button>
                {canWrite(user) && (
                  <Tooltip
                    title={
                      row.canDelete
                        ? ''
                        : row.status === 'DELETED'
                          ? '该版本已删除'
                          : '仍在生效的版本不能删除'
                    }
                  >
                    <Button
                      type="link"
                      danger
                      size="small"
                      disabled={!row.canDelete}
                      onClick={() => setDeleting([row])}
                    >
                      删除
                    </Button>
                  </Tooltip>
                )}
              </Space>
            ),
          },
        ]}
      />
      {!tabs.length && <Alert type="info" title="尚未分配业务数据模块权限" />}
      {detail && (
        <VersionHistoryDrawer
          key={detail}
          id={detail}
          onClose={() => setDetail(undefined)}
          onChanged={changed}
        />
      )}
      {deleting && (
        <VersionActionDialog versions={deleting} onClose={() => setDeleting(undefined)} onSuccess={changed} />
      )}
    </section>
  );
}
