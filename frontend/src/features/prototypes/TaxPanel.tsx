import { useState, type ReactNode } from 'react';
import { Alert, Button, Input, Select, Space, Tooltip } from 'antd';
import { DownloadOutlined, ReloadOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import { useUser } from '../auth/session';
import type { DataQuery } from '../../api/types';
import { EmptyState, ErrorState, LoadingState } from '../../components/States';
import { ExportAction } from '../datasets/ExportAction';
import { queryTaxDemo, taxDemoCsv } from './taxDemo';
import type { TaxDataset, TaxResult } from './taxData';

export interface TaxPanelScope {
  mode: 'demo' | 'actual';
  dataset: TaxDataset;
  query: DataQuery;
  versionIds: string[];
}
export function TaxPanel({
  title,
  scope,
  initial,
  metrics = [],
  children,
  exportLabel = '导出当前图表来源',
}: {
  title: string;
  scope: TaxPanelScope;
  initial: TaxResult;
  metrics?: { value: string; label: string }[];
  children: (result: TaxResult, setPage: (page: number) => void) => ReactNode;
  exportLabel?: string;
}) {
  const user = useUser();
  const [metric, setMetric] = useState<string>();
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [page, setPage] = useState(initial.page);
  const query: DataQuery = {
    ...scope.query,
    versionIds: scope.mode === 'actual' ? scope.versionIds : undefined,
    page,
    filters: [
      ...scope.query.filters,
      ...(metric ? [{ field: 'metric', operator: 'eq' as const, value: metric }] : []),
      ...(search
        ? [
            {
              field: scope.dataset === 'tax_case' ? 'description' : 'category',
              operator: 'contains' as const,
              value: search,
            },
          ]
        : []),
    ],
  };
  const changed = !!metric || !!search || page !== initial.page;
  const remote = useQuery({
    queryKey: ['tax-panel', user.id, scope.dataset, query],
    queryFn: ({ signal }) =>
      api<TaxResult>(`/tax/${scope.dataset}/query`, { method: 'POST', body: JSON.stringify(query), signal }),
    enabled: scope.mode === 'actual' && changed,
  });
  const result = !changed
    ? initial
    : scope.mode === 'demo'
      ? queryTaxDemo(scope.dataset, query)
      : remote.data;
  const busy = scope.mode === 'actual' && changed && remote.isFetching;
  const download = () => {
    if (!result || result.chartTruncated) return;
    const url = URL.createObjectURL(
      new Blob([taxDemoCsv(result.chartRows)], { type: 'text/csv;charset=utf-8' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${title}_演示数据_非真实.csv`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <section className="surface data-panel" aria-label={title}>
      <div className="table-toolbar panel-toolbar">
        <h3>{title}</h3>
        <Space wrap className="panel-tools">
          {!!metrics.length && (
            <Select
              aria-label="图表指标"
              className="panel-select"
              value={metric || ''}
              options={[{ value: '', label: '全部指标' }, ...metrics]}
              onChange={(value) => {
                setMetric(value || undefined);
                setPage(1);
              }}
            />
          )}
          <Input.Search
            aria-label="当前区块筛选"
            className="panel-search"
            placeholder={scope.dataset === 'tax_case' ? '筛选事项' : '筛选分类／地区'}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onSearch={(value) => {
              setSearch(value.trim());
              setPage(1);
            }}
            allowClear
          />
          <Tooltip title="重置当前区块筛选">
            <Button
              type="text"
              aria-label="重置当前区块筛选"
              icon={<ReloadOutlined />}
              onClick={() => {
                setMetric(undefined);
                setDraft('');
                setSearch('');
                setPage(initial.page);
              }}
            />
          </Tooltip>
          {scope.mode === 'demo' ? (
            <Tooltip title="导出当前区块演示明细">
              <Button
                type="text"
                aria-label="导出当前区块演示明细"
                icon={<DownloadOutlined />}
                disabled={!result?.total || result.chartTruncated}
                onClick={download}
              />
            </Tooltip>
          ) : (
            <ExportAction
              compact
              label={exportLabel}
              disabled={busy || !!remote.error || !result?.total}
              options={[{ dataset: scope.dataset, label: title, query }]}
            />
          )}
        </Space>
      </div>
      <div className="panel-body">
        {busy ? (
          <LoadingState />
        ) : changed && remote.error && scope.mode === 'actual' ? (
          <ErrorState error={remote.error} retry={() => remote.refetch()} />
        ) : (
          result &&
          (result.total ? (
            <>
              {result.chartTruncated && (
                <Alert type="info" title="当前区块超过图表上限，请继续筛选；明细与导出保留完整范围" />
              )}
              {children(result, setPage)}
            </>
          ) : (
            <EmptyState description="当前区块筛选范围没有记录" />
          ))
        )}
      </div>
    </section>
  );
}
