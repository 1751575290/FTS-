import { useState } from 'react';
import { Alert, Button, Select, Table, Tag } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api, apiUrl } from '../../api/client';
import type { DataQuery, Page } from '../../api/types';
import { EmptyState, ErrorState, LoadingState, PageHeader, PlainValue } from '../../components/States';
import { formatTime } from '../../components/format';
import { useUser } from '../auth/session';
import { DateField } from '../../components/DateField';
import { ReleaseAction } from './ReleaseAction';
import { ReleaseDetails } from './ReleaseDetails';
import type { Release, ReleaseChecklist } from './releaseTypes';

export function ReleaseWorkspace({ embedded = false }: { embedded?: boolean }) {
  const user = useUser();
  const canPublish = user.roles.some((role) => role === 'ADMIN' || role === 'REVIEWER');
  const [draft, setDraft] = useState({ companyId: embedded ? '' : user.companyIds[0] || '', period: '' });
  const [scope, setScope] = useState(draft);
  const [page, setPage] = useState(1);
  const [action, setAction] = useState<'publish' | Release>();
  const [detailId, setDetailId] = useState<string>();
  const enabled = !!scope.companyId && /^\d{4}-\d{2}$/.test(scope.period);
  const checklist = useQuery({
    queryKey: ['release-checklist', scope],
    queryFn: ({ signal }) => api<ReleaseChecklist>(apiUrl('/releases/checklist', scope), { signal }),
    enabled,
  });
  const history = useQuery({
    queryKey: ['releases', scope, page],
    queryFn: ({ signal }) =>
      api<Page<Release>>(apiUrl('/releases', { ...scope, page, pageSize: 50 }), { signal }),
    enabled,
  });
  const data = checklist.data;
  const checkedDataLink = (dataset: string, module: string) => {
    if (!data) return undefined;
    const partitions = data.currentVersions.partitions.filter(
      (partition) => partition.dataset === dataset && partition.companyId === data.companyId,
    );
    if (!partitions.length) return undefined;
    const query: DataQuery = {
      companyIds: [data.companyId],
      ...(partitions.some((partition) => !!partition.asOfDate)
        ? {}
        : { periodFrom: data.period, periodTo: data.period }),
      ...(data.status === 'LOCKED' && data.latestRelease
        ? { releaseId: data.latestRelease.id }
        : { versionIds: partitions.map((partition) => partition.versionId) }),
      filters: [],
      sort: [],
      page: 1,
      pageSize: 50,
    };
    return `/${module}?${new URLSearchParams({ tab: 'data', dataset, query: JSON.stringify(query) })}`;
  };
  return (
    <>
      {embedded ? (
        <Alert
          type="info"
          showIcon
          title="按公司和月份统一核对"
          description="请明确选择发布公司和期间。清单涵盖该公司本月配置的全部月结数据，发布后锁定该公司整月；历史快照保留，修订需按流程重开。"
        />
      ) : (
        <PageHeader
          eyebrow="MONTHLY CLOSE"
          title="月度发布"
          description="核对完整性、固定数据与规则版本，发布后锁定月份。"
        />
      )}
      <section className="surface">
        <form
          className="filter-grid"
          onSubmit={(event) => {
            event.preventDefault();
            setScope({ ...draft });
            setPage(1);
            if (enabled && draft.companyId === scope.companyId && draft.period === scope.period) {
              void checklist.refetch();
              void history.refetch();
            }
          }}
        >
          <label className="filter-field">
            发布公司
            <Select
              aria-label="发布公司"
              placeholder="请选择发布公司"
              value={draft.companyId || undefined}
              options={user.companyIds.map((value) => ({ value, label: value }))}
              onChange={(companyId) => setDraft({ ...draft, companyId })}
            />
          </label>
          <label className="filter-field">
            发布期间
            <DateField
              aria-label="发布期间"
              required
              value={draft.period}
              onChange={(period) => setDraft({ ...draft, period })}
            />
          </label>
          <Button type="primary" htmlType="submit" disabled={!draft.companyId || !draft.period}>
            检查月度完整性
          </Button>
        </form>
        <div className="applied-bar">
          <span>已检查范围</span>
          <Tag>{scope.companyId || '未选择公司'}</Tag>
          <Tag>{scope.period || '未选择期间'}</Tag>
          {draft.companyId !== scope.companyId || draft.period !== scope.period ? (
            <span className="draft-indicator">范围已修改，请重新检查</span>
          ) : null}
        </div>
      </section>
      {!enabled ? (
        <section className="surface surface-body">
          <EmptyState description="选择公司和期间后检查发布条件" />
        </section>
      ) : checklist.isPending ? (
        <LoadingState />
      ) : checklist.error ? (
        <ErrorState error={checklist.error} retry={() => checklist.refetch()} />
      ) : (
        data && (
          <>
            <section className="surface" style={{ marginTop: 18 }}>
              <div className="surface-heading">
                <h2>月度完整性清单</h2>
                <div className="heading-actions">
                  <Tag color={data.status === 'LOCKED' ? 'blue' : data.ready ? 'green' : 'gold'}>
                    {data.status === 'LOCKED' ? '本月已锁定' : data.ready ? '检查已就绪' : '待补齐条件'}
                  </Tag>
                  <Button
                    type="primary"
                    disabled={!canPublish || !data.ready || !data.expectedVersions || checklist.isFetching}
                    onClick={() => setAction('publish')}
                  >
                    发布并锁定本月
                  </Button>
                </div>
              </div>
              {!canPublish && (
                <p className="small muted surface-body">
                  当前角色可核对清单，发布与重开由审核发布员或管理员执行。
                </p>
              )}
              {!!data.blockingReasons.length && (
                <div className="surface-body">
                  <Alert
                    type="warning"
                    showIcon
                    title="当前不能发布"
                    description={
                      <ul>
                        {data.blockingReasons.map((reason) => (
                          <li key={reason}>{reason}</li>
                        ))}
                      </ul>
                    }
                  />
                </div>
              )}
              <Table
                className="financial-table"
                size="small"
                rowKey="id"
                pagination={false}
                dataSource={data.datasets}
                locale={{
                  emptyText: (
                    <EmptyState
                      description={
                        data.requirementsConfigured
                          ? '本月尚无待核对月结数据'
                          : '月度要求尚未配置，请配置 monthly-requirements 规则'
                      }
                    />
                  ),
                }}
                columns={[
                  {
                    title: '月结数据',
                    dataIndex: 'name',
                    render: (name, row) => (
                      <>
                        {name} {row.required !== undefined && <Tag>{row.required ? '必需' : '已有数据'}</Tag>}
                      </>
                    ),
                  },
                  {
                    title: '状态',
                    dataIndex: 'status',
                    render: (status) => (
                      <Tag color={status === 'READY' ? 'green' : 'gold'}>
                        {status === 'READY' ? '已就绪' : status}
                      </Tag>
                    ),
                  },
                  {
                    title: '已确认分区',
                    dataIndex: 'partitions',
                    render: (partitions: unknown[]) => partitions.length,
                  },
                  {
                    title: '核对',
                    render: (_, row) => {
                      const target = checkedDataLink(row.id, row.module);
                      return target ? (
                        <Link to={target}>查看数据</Link>
                      ) : (
                        <span className="muted">尚无可核对版本</span>
                      );
                    },
                  },
                ]}
              />
              <div className="surface-body">
                <div className="surface-heading" style={{ padding: '0 0 12px' }}>
                  <h3>规则与口径</h3>
                  {user.modules.includes('master') && <Link to="/master/rules">配置版本规则</Link>}
                </div>
                {data.missingRules.map((rule) => (
                  <div className="manifest-row" key={rule.key}>
                    <code>{rule.key}</code>
                    <Tag color="gold">{rule.status}</Tag>
                  </div>
                ))}
                {data.rules.map((rule) => (
                  <div className="manifest-row" key={rule.versionId}>
                    <span>{rule.companyId}</span>
                    <code>{rule.ruleKey}</code>
                    <Tag>v{rule.version}</Tag>
                  </div>
                ))}
                {!data.rules.length && !data.missingRules.length && (
                  <span className="small muted">尚无规则版本</span>
                )}
              </div>
            </section>
            <section className="surface">
              <div className="surface-heading">
                <h2>发布历史</h2>
                <span className="section-note">重开不改写旧快照</span>
              </div>
              {history.error ? (
                <ErrorState error={history.error} retry={() => history.refetch()} />
              ) : (
                <Table<Release>
                  className="financial-table"
                  size="small"
                  rowKey="id"
                  loading={history.isFetching}
                  dataSource={history.data?.items || []}
                  pagination={{
                    current: page,
                    pageSize: 50,
                    total: history.data?.total || 0,
                    onChange: setPage,
                    showSizeChanger: false,
                  }}
                  locale={{ emptyText: <EmptyState description="此公司期间尚无发布快照" /> }}
                  scroll={{ x: 900 }}
                  columns={[
                    { title: '发布期间', dataIndex: 'period', width: 110 },
                    { title: '发布时间', dataIndex: 'publishedAt', render: formatTime, width: 175 },
                    {
                      title: '状态',
                      dataIndex: 'status',
                      width: 120,
                      render: (status) => (
                        <Tag color={status === 'LOCKED' ? 'blue' : undefined}>
                          {status === 'LOCKED' ? '已发布 · 已锁定' : '历史快照'}
                        </Tag>
                      ),
                    },
                    { title: '发布说明', dataIndex: 'note', render: (value) => <PlainValue value={value} /> },
                    {
                      title: '操作',
                      width: 230,
                      render: (_, row) => (
                        <>
                          <Button type="link" size="small" onClick={() => setDetailId(row.id)}>
                            查看发布清单
                          </Button>
                          {row.status === 'LOCKED' && (
                            <Button
                              type="link"
                              size="small"
                              disabled={!canPublish}
                              onClick={() => setAction(row)}
                            >
                              重开本月
                            </Button>
                          )}
                        </>
                      ),
                    },
                  ]}
                />
              )}
            </section>
          </>
        )
      )}
      {action && data && (
        <ReleaseAction
          checklist={data}
          reopen={action === 'publish' ? undefined : action}
          onClose={() => setAction(undefined)}
        />
      )}
      {detailId && <ReleaseDetails id={detailId} onClose={() => setDetailId(undefined)} />}
    </>
  );
}
