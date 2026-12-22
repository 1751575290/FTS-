import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Alert, Button, Checkbox, Drawer, Popover, Table, Tag } from 'antd';
import { DownloadOutlined, ReloadOutlined, SettingOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { DataQuery, DataResult, DataRow, ExportJob, Field } from '../../api/types';
import { EmptyState, ErrorState, PageHeader } from '../../components/States';
import { formatDecimal, isDecimalType } from '../../components/format';
import { buildQuery, stateFromQuery, useBrowserState, type BrowserState } from './queryState';
import { useWorkspacePageState } from '../../app/WorkspacePageState';
import { topbarHeight } from '../../styles/workspaceTheme';
import { useUser } from '../auth/session';
import { FilterBar } from './FilterBar';
import { SourceDrawer } from './SourceDrawer';
import { SavedViews } from '../views/SavedViews';
import { ExportDialog } from './ExportDialog';
import { InvestmentProjectTabs } from '../analytics/InvestmentProjectTabs';
import { DataFieldGuide } from './DataFieldGuide';
import { PendingImportNotice } from '../imports/PendingImportNotice';
import { metricNames } from '../analytics/analyticsTypes';
import { RevenueReconciliation, sourceFields } from './RevenueReconciliation';

export function DataBrowser({
  datasetId,
  title = '数据明细',
  fields: datasetFields,
  module,
  initialQuery,
  navigation,
}: {
  datasetId: string;
  title?: string;
  fields: Field[];
  module?: string;
  initialQuery?: Partial<DataQuery>;
  navigation?: ReactNode;
}) {
  const user = useUser();
  const client = useQueryClient();
  const location = useLocation();
  const { remember } = useWorkspacePageState();
  const restored = (
    location.state as { workspaceRows?: { userId: string; datasetId: string; state: BrowserState } } | null
  )?.workspaceRows;
  const [state, dispatch] = useBrowserState(
    `${user.id}:${datasetId}`,
    datasetFields,
    initialQuery,
    restored?.userId === user.id && restored.datasetId === datasetId ? restored.state : undefined,
  );
  const request = useMemo(() => buildQuery(state), [state]);
  useEffect(() => {
    if (!module || location.pathname !== `/${module}`) return;
    const params = new URLSearchParams(location.search);
    params.set('tab', 'data');
    params.set('dataset', datasetId);
    params.set('query', JSON.stringify(request));
    params.delete('scope');
    remember(location.pathname, {
      href: `${location.pathname}?${params}`,
      state: { ...location.state, workspaceRows: { userId: user.id, datasetId, state } },
    });
  }, [
    module,
    location.pathname,
    location.search,
    location.state,
    datasetId,
    user.id,
    request,
    state,
    remember,
  ]);
  const [sourceRow, setSourceRow] = useState<DataRow>();
  const [exportId, setExportId] = useState<string>();
  const [totalsOpen, setTotalsOpen] = useState(false);
  const [projects, setProjects] = useState<DataRow[]>([]);
  const [activeProject, setActiveProject] = useState('');
  const projectDetails = ['investment_position', 'fund_project'].includes(datasetId);
  const result = useQuery({
    queryKey: ['rows', datasetId, request],
    queryFn: ({ signal }) =>
      api<DataResult>(`/datasets/${encodeURIComponent(datasetId)}/query`, {
        method: 'POST',
        body: JSON.stringify(request),
        signal,
      }),
  });
  // Capture the displayed immutable versions at click time without pinning later live refreshes.
  const exportVersions = result.data?.versionIds ?? request.versionIds;
  const exportRows = useMutation({
    mutationFn: (query: DataQuery) =>
      api<ExportJob>('/exports', {
        method: 'POST',
        body: JSON.stringify({ dataset: datasetId, query }),
      }),
    onSuccess: (job) => {
      setExportId(job.id);
      void client.invalidateQueries({ queryKey: ['exports'] });
    },
  });
  const sourceMetric = request.revenueSource?.metric;
  const rawFields = result.data?.columns || [];
  const fields = sourceMetric ? sourceFields(sourceMetric, rawFields) : rawFields;
  const isContributionField = (key: string) =>
    !!sourceMetric && ['metricContribution', 'sourceKind'].includes(key);
  const visibleFields = state.columns.length
    ? fields.filter((field) => isContributionField(field.key) || state.columns.includes(field.key))
    : fields;
  const totals = result.data?.totals || {};
  const totalFields = fields.filter((field) => Object.hasOwn(totals, field.key));
  const version =
    typeof result.data?.version === 'string'
      ? result.data.version
      : result.data?.version
        ? JSON.stringify(result.data.version)
        : '—';
  const readiness = result.data?.readiness as { status?: string; message?: string } | undefined;
  const hasPinnedVersions = state.versionIds !== undefined;
  const refreshButton = (
    <Button
      icon={<ReloadOutlined />}
      onClick={() => {
        void result.refetch();
        void client.invalidateQueries({ queryKey: ['imports', 'pending-notice'] });
      }}
    >
      刷新数据
    </Button>
  );
  return (
    <div className="data-browser">
      {module === 'revenue' ? (
        <PageHeader
          eyebrow="FINANCIAL ANALYSIS"
          title="收入、成本、毛利管理"
          description="指标、图表与明细使用同一筛选范围和数据版本。"
          extra={refreshButton}
        />
      ) : (
        <header className="data-browser-heading">
          <div>
            <h1>{title}</h1>
            <p>
              {state.releaseId || hasPinnedVersions ? '固定版本' : '当前生效版本'} ·
              逐条查询与核对，保留每条记录的来源
            </p>
          </div>
          {refreshButton}
        </header>
      )}
      {navigation}
      {(state.releaseId || hasPinnedVersions) && (
        <Alert
          showIcon
          type="info"
          title={
            sourceMetric
              ? `${metricNames[sourceMetric] || '指标'}来源 · ${state.releaseId ? '已发布快照' : '已固定数据与规则版本'}`
              : state.releaseId
                ? `已发布快照 · ${state.releaseId}`
                : '分析下钻 · 已固定源数据版本'
          }
          description={
            hasPinnedVersions && !state.versionIds?.length ? (
              '未选择任何源数据版本，查询与导出保持空范围。'
            ) : sourceMetric ? (
              <RevenueReconciliation metric={sourceMetric} groups={result.data?.totalsByCurrency} />
            ) : (
              '查询与导出继续使用同一组不可变版本。'
            )
          }
          style={{ marginBottom: 14 }}
        />
      )}
      {module && module !== 'revenue' && (
        <SavedViews
          module={module}
          configuration={{ dataset: datasetId, query: request, columns: state.columns }}
          accepts={(view) => view.configuration.dataset === datasetId}
          onRestore={(configuration) =>
            dispatch({
              type: 'restore',
              value: stateFromQuery(
                configuration.query as DataQuery,
                (configuration.columns as string[]) || [],
              ),
            })
          }
        />
      )}
      {!!state.linkedFilters?.length && (
        <div className="applied-bar">
          <span>已应用精确条件</span>
          {state.linkedFilters.map((filter, index) => (
            <Tag
              key={index}
              closable
              onClose={() =>
                dispatch({
                  type: 'restore',
                  value: {
                    ...state,
                    linkedFilters: state.linkedFilters?.filter((_, position) => position !== index),
                  },
                })
              }
            >
              {datasetFields.find((field) => field.key === filter.field)?.label ||
                (
                  { projectGroup: '游戏项目编码（前5位）', projectCode: '地区项目编码' } as Record<
                    string,
                    string
                  >
                )[filter.field] ||
                filter.field}{' '}
              {filter.operator} {filter.value === null ? '空值' : String(filter.value)}
            </Tag>
          ))}
        </div>
      )}
      <FilterBar
        searchFields={datasetFields.filter((field) => field.type === 'string')}
        draft={state.draft}
        applied={state.applied}
        onChange={(value) => dispatch({ type: 'draft', value })}
        onApply={() => dispatch({ type: 'apply' })}
        onReset={() => dispatch({ type: 'reset' })}
        busy={false}
      />
      {state.searchNotice && (
        <Alert type="warning" showIcon title={state.searchNotice} style={{ marginBottom: 16 }} />
      )}
      {!result.error && projectDetails && (
        <InvestmentProjectTabs
          dataset={datasetId}
          rows={projects}
          active={activeProject}
          fields={fields}
          onChange={setActiveProject}
          onSource={setSourceRow}
          onClose={(id) => {
            const next = projects.filter((row) => row.id !== id);
            setProjects(next);
            if (activeProject === id) setActiveProject(next.at(-1)?.id || '');
          }}
        />
      )}
      {module && result.data?.total === 0 && !state.releaseId && !hasPinnedVersions && (
        <PendingImportNotice module={module} dataset={datasetId} />
      )}
      {result.error ? (
        <ErrorState error={result.error} retry={() => result.refetch()} />
      ) : (
        <section className="surface">
          <div className="table-toolbar">
            <div className="table-title">
              明细记录
              <span className="count-badge">
                {result.data ? `共 ${result.data.total.toLocaleString('zh-CN')} 条` : '正在加载'}
              </span>
              <Tag>{state.releaseId ? '发布快照' : hasPinnedVersions ? '固定源版本' : '已生效数据'}</Tag>
            </div>
            <div className="table-toolbar-actions">
              <DataFieldGuide dataset={datasetId} fields={datasetFields} />
              {module !== 'revenue' && (
                <Button onClick={() => setTotalsOpen(true)} disabled={!result.data}>
                  筛选合计
                </Button>
              )}
              <Popover
                trigger="click"
                title="显示字段"
                placement="bottomRight"
                content={
                  <Checkbox.Group
                    style={{ display: 'grid', gap: 9, maxHeight: 350, overflow: 'auto' }}
                    value={visibleFields.map((field) => field.key)}
                    options={fields.map((field) => ({
                      value: field.key,
                      label: field.label,
                      disabled: isContributionField(field.key),
                    }))}
                    onChange={(value) =>
                      dispatch({
                        type: 'columns',
                        value: value.length ? (value as string[]) : [fields[0].key],
                      })
                    }
                  />
                }
              >
                <Button icon={<SettingOutlined />}>显示列</Button>
              </Popover>
              <Button
                icon={<DownloadOutlined />}
                onClick={() => {
                  if (exportVersions !== undefined)
                    exportRows.mutate({ ...request, versionIds: exportVersions });
                }}
                loading={exportRows.isPending}
                disabled={!result.data || result.isFetching || exportVersions === undefined}
              >
                导出明细
              </Button>
            </div>
          </div>
          <Table<DataRow>
            className="financial-table"
            size="small"
            rowKey="id"
            loading={result.isFetching}
            dataSource={result.data?.items || []}
            locale={{ emptyText: <EmptyState /> }}
            scroll={{ x: 'max-content' }}
            sticky={{ offsetHeader: topbarHeight, offsetScroll: 0 }}
            pagination={{
              current: state.page,
              pageSize: state.pageSize,
              total: result.data?.total || 0,
              showSizeChanger: true,
              pageSizeOptions: [50, 100],
              showTotal: (total) => `共 ${total.toLocaleString('zh-CN')} 条`,
            }}
            onChange={(pagination, _filters, sorter, extra) => {
              if (extra.action === 'paginate')
                dispatch({
                  type: 'page',
                  value: { page: pagination.current || 1, pageSize: pagination.pageSize || 50 },
                });
              else if (extra.action === 'sort') {
                const sort = Array.isArray(sorter) ? sorter[0] : sorter;
                dispatch({
                  type: 'sort',
                  value: sort.order
                    ? [{ field: String(sort.columnKey), direction: sort.order === 'ascend' ? 'asc' : 'desc' }]
                    : [],
                });
              }
            }}
            columns={[
              {
                key: 'ordinal',
                title: '序号',
                fixed: 'left',
                width: 66,
                align: 'right',
                render: (_: unknown, _row: DataRow, index: number) => (
                  <span className="numeric muted">
                    {((result.data?.page ?? state.page) - 1) * (result.data?.pageSize ?? state.pageSize) +
                      index +
                      1}
                  </span>
                ),
              },
              ...visibleFields.map((field) => ({
                key: field.key,
                title: field.label,
                width: isDecimalType(field.type) ? 170 : 150,
                align: isDecimalType(field.type) ? ('right' as const) : ('left' as const),
                sorter: !isContributionField(field.key),
                sortOrder:
                  state.sort.find((sort) => sort.field === field.key)?.direction === 'asc'
                    ? ('ascend' as const)
                    : state.sort.find((sort) => sort.field === field.key)?.direction === 'desc'
                      ? ('descend' as const)
                      : null,
                render: (_: unknown, row: DataRow) => {
                  const value = row.values[field.key];
                  return isDecimalType(field.type) ? (
                    <span className={`numeric ${String(value).startsWith('-') ? 'negative' : ''}`}>
                      {formatDecimal(value)}
                    </span>
                  ) : value === null || value === undefined || value === '' ? (
                    <span className="muted">—</span>
                  ) : (
                    String(value)
                  );
                },
              })),
              {
                key: 'source',
                title: '数据追溯',
                fixed: 'right',
                width: projectDetails ? 190 : 98,
                render: (_: unknown, row: DataRow) => (
                  <>
                    {projectDetails && (
                      <Button
                        type="link"
                        size="small"
                        onClick={() => {
                          setProjects((current) =>
                            current.some((item) => item.id === row.id) ? current : [...current, row],
                          );
                          setActiveProject(row.id);
                        }}
                      >
                        项目详情
                      </Button>
                    )}
                    <Button type="link" size="small" onClick={() => setSourceRow(row)}>
                      查看来源
                    </Button>
                  </>
                ),
              },
            ]}
            summary={() =>
              result.data && totalFields.length ? (
                <Table.Summary.Row>
                  <Table.Summary.Cell index={0}>合计</Table.Summary.Cell>
                  {visibleFields.map((field, index) => (
                    <Table.Summary.Cell
                      key={field.key}
                      index={index + 1}
                      align={isDecimalType(field.type) ? 'right' : 'left'}
                    >
                      <span className="numeric">
                        {Object.hasOwn(totals, field.key) ? formatDecimal(totals[field.key]) : ''}
                      </span>
                    </Table.Summary.Cell>
                  ))}
                  <Table.Summary.Cell index={visibleFields.length + 1} />
                </Table.Summary.Row>
              ) : null
            }
          />
          <div className="table-footnote">
            每行对应一条已生效记录；序号随筛选与排序变化，原表行号可在「查看来源」核对。空值显示「—」，零值显示「0.00」。
          </div>
        </section>
      )}
      <Drawer title="完整筛选范围合计" open={totalsOpen} onClose={() => setTotalsOpen(false)} size={640}>
        <p className="small muted">
          共 {result.data?.total.toLocaleString('zh-CN') || '0'} 条记录 ·
          合计覆盖完整筛选范围，按币种与单位独立展示。
        </p>
        {result.data?.totalsByCurrency?.length ? (
          result.data.totalsByCurrency.map((group, index) => (
            <section
              className="row-total-group"
              key={`${group.kind}:${group.currency}:${group.unit}:${index}`}
            >
              <h3>
                {group.currency || '币种待确认'} · {group.unit || '单位待确认'} ·{' '}
                {group.kind === 'REPORTING' ? '报表金额' : '原币金额'}
              </h3>
              {Object.entries(group.totals).map(([field, amount]) => (
                <div className="row-total-value" key={field}>
                  <span>{fields.find((item) => item.key === field)?.label || field}</span>
                  <span className="numeric">{formatDecimal(amount)}</span>
                </div>
              ))}
            </section>
          ))
        ) : totalFields.length ? (
          <section className="row-total-group">
            {totalFields.map((field) => (
              <div className="row-total-value" key={field.key}>
                <span>{field.label}</span>
                <span className="numeric">{formatDecimal(totals[field.key])}</span>
              </div>
            ))}
          </section>
        ) : (
          <EmptyState description="当前范围暂无可合计字段" />
        )}
        <p className="small muted">报表金额与原币金额分开列示，不同币种或单位不合并计算。</p>
        <div className="row-version-note">
          <strong>数据版本</strong>
          <p>{version}</p>
          <span>
            {readiness?.message ||
              (readiness?.status === 'READY' ? '当前数据已就绪' : '完整性以服务端结果为准')}
          </span>
        </div>
      </Drawer>
      {exportRows.error && <ErrorState error={exportRows.error} />}
      <SourceDrawer dataset={datasetId} row={sourceRow} onClose={() => setSourceRow(undefined)} />
      <ExportDialog jobId={exportId} onClose={() => setExportId(undefined)} />
    </div>
  );
}
