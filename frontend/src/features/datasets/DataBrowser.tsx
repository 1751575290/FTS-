import { useMemo, useState } from 'react';
import { Alert, Button, Checkbox, Popover, Table, Tag, Tooltip } from 'antd';
import { DownloadOutlined, ReloadOutlined, SettingOutlined } from '@ant-design/icons';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { DataQuery, DataResult, DataRow, ExportJob, Field } from '../../api/types';
import { EmptyState, ErrorState, PageHeader } from '../../components/States';
import { formatDecimal, isDecimalType } from '../../components/format';
import { buildQuery, stateFromQuery, useBrowserState } from './queryState';
import { useUser } from '../auth/session';
import { FilterBar } from './FilterBar';
import { SourceDrawer } from './SourceDrawer';
import { SavedViews } from '../views/SavedViews';
import { ExportDialog } from './ExportDialog';

export function DataBrowser({
  datasetId,
  title = '数据明细',
  fields: datasetFields,
  module,
  initialQuery,
}: {
  datasetId: string;
  title?: string;
  fields: Field[];
  module?: string;
  initialQuery?: Partial<DataQuery>;
}) {
  const user = useUser();
  const [state, dispatch] = useBrowserState(`${user.id}:${datasetId}`, datasetFields, initialQuery);
  const request = useMemo(() => buildQuery(state), [state]);
  const [sourceRow, setSourceRow] = useState<DataRow>();
  const [exportId, setExportId] = useState<string>();
  const result = useQuery({
    queryKey: ['rows', datasetId, request],
    queryFn: ({ signal }) =>
      api<DataResult>(`/datasets/${encodeURIComponent(datasetId)}/query`, {
        method: 'POST',
        body: JSON.stringify(request),
        signal,
      }),
  });
  const exportRows = useMutation({
    mutationFn: () =>
      api<ExportJob>('/exports', {
        method: 'POST',
        body: JSON.stringify({ dataset: datasetId, query: request }),
      }),
    onSuccess: (job) => setExportId(job.id),
  });
  const fields = result.data?.columns || [];
  const visibleFields = state.columns.length
    ? fields.filter((field) => state.columns.includes(field.key))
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
  return (
    <>
      <PageHeader
        eyebrow="DATA WORKSPACE"
        title={title}
        description={
          state.releaseId || hasPinnedVersions
            ? '查询已固定版本，保留每一行的来源与处理记录。'
            : '查询当前生效版本，保留每一行的来源与处理记录。'
        }
        extra={
          <Button icon={<ReloadOutlined />} onClick={() => result.refetch()}>
            刷新数据
          </Button>
        }
      />
      {(state.releaseId || hasPinnedVersions) && (
        <Alert
          showIcon
          type="info"
          title={state.releaseId ? `已发布快照 · ${state.releaseId}` : '分析下钻 · 已固定源数据版本'}
          description={
            hasPinnedVersions && !state.versionIds?.length
              ? '未选择任何源数据版本，查询与导出保持空范围。'
              : '查询与导出继续使用同一组不可变版本。'
          }
          style={{ marginBottom: 14 }}
        />
      )}
      {module && (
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
              {datasetFields.find((field) => field.key === filter.field)?.label || filter.field}{' '}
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
      <div className="metric-band">
        <div className="metric">
          <div className="metric-label">当前筛选记录</div>
          <div className="metric-value">{result.data ? result.data.total.toLocaleString('zh-CN') : '—'}</div>
          <div className="metric-sub">全量筛选结果 · 服务端统计</div>
        </div>
        {(result.data?.totalsByCurrency?.length ? [] : totalFields.slice(0, 2)).map((field) => (
          <div className="metric" key={field.key}>
            <div className="metric-label">{field.label} · 合计</div>
            <Tooltip title={formatDecimal(totals[field.key])}>
              <div className="metric-value compact numeric">{formatDecimal(totals[field.key])}</div>
            </Tooltip>
            <div className="metric-sub">报表币种口径 · 不自动折算</div>
          </div>
        ))}
        <div className="metric">
          <div className="metric-label">数据版本</div>
          <Tooltip title={version}>
            <div className="metric-value compact">{version.length > 24 ? '多分区生效版本' : version}</div>
          </Tooltip>
          <div className="metric-sub">
            {readiness?.message ||
              (readiness?.status === 'READY' ? '当前数据已就绪' : '完整性以服务端结果为准')}
          </div>
        </div>
      </div>
      {result.data?.totalsByCurrency?.length ? (
        <section className="surface" style={{ marginBottom: 18 }}>
          <div className="surface-heading">
            <h2>完整筛选范围合计</h2>
            <span className="section-note">按币种与单位独立展示</span>
          </div>
          <div className="surface-body">
            {result.data.totalsByCurrency.map((group, index) => (
              <div className="manifest-row" key={`${group.kind}:${group.currency}:${group.unit}:${index}`}>
                <span style={{ minWidth: 180 }}>
                  {group.currency || '币种待确认'} · {group.unit || '单位待确认'} ·{' '}
                  {group.kind === 'REPORTING' ? '报表金额' : '原币金额'}
                </span>
                {Object.entries(group.totals).map(([field, amount]) => (
                  <span key={field}>
                    <span className="small muted">
                      {fields.find((item) => item.key === field)?.label || field}{' '}
                    </span>
                    <span className="numeric">{formatDecimal(amount)}</span>
                  </span>
                ))}
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {result.error ? (
        <ErrorState error={result.error} retry={() => result.refetch()} />
      ) : (
        <section className="surface">
          <div className="table-toolbar">
            <div className="table-title">
              明细记录
              <Tag>{state.releaseId ? '发布快照' : hasPinnedVersions ? '固定源版本' : '已生效数据'}</Tag>
            </div>
            <div className="table-toolbar-actions">
              <Popover
                trigger="click"
                title="显示字段"
                placement="bottomRight"
                content={
                  <Checkbox.Group
                    style={{ display: 'grid', gap: 9, maxHeight: 350, overflow: 'auto' }}
                    value={state.columns.length ? state.columns : fields.map((field) => field.key)}
                    options={fields.map((field) => ({ value: field.key, label: field.label }))}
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
                onClick={() => exportRows.mutate()}
                loading={exportRows.isPending}
                disabled={!result.data}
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
              ...visibleFields.map((field) => ({
                key: field.key,
                title: field.label,
                width: isDecimalType(field.type) ? 170 : 150,
                align: isDecimalType(field.type) ? ('right' as const) : ('left' as const),
                sorter: true,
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
                width: 98,
                render: (_: unknown, row: DataRow) => (
                  <Button type="link" size="small" onClick={() => setSourceRow(row)}>
                    查看来源
                  </Button>
                ),
              },
            ]}
            summary={() =>
              result.data && totalFields.length ? (
                <Table.Summary.Row>
                  {visibleFields.map((field, index) => (
                    <Table.Summary.Cell
                      key={field.key}
                      index={index}
                      align={isDecimalType(field.type) ? 'right' : 'left'}
                    >
                      <span className="numeric">
                        {Object.hasOwn(totals, field.key)
                          ? formatDecimal(totals[field.key])
                          : index === 0
                            ? '筛选合计'
                            : ''}
                      </span>
                    </Table.Summary.Cell>
                  ))}
                  <Table.Summary.Cell index={visibleFields.length} />
                </Table.Summary.Row>
              ) : null
            }
          />
          <div className="table-footnote">
            空值以「—」显示，零值以「0.00」显示。合计来自完整筛选范围；报表金额与原币金额分组展示；不同币种或单位不合并计算。
          </div>
        </section>
      )}
      {exportRows.error && <ErrorState error={exportRows.error} />}
      <SourceDrawer dataset={datasetId} row={sourceRow} onClose={() => setSourceRow(undefined)} />
      <ExportDialog jobId={exportId} onClose={() => setExportId(undefined)} />
    </>
  );
}
