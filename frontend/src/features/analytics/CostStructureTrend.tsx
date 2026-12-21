import { revenueSource } from './revenueSource';
import { useState } from 'react';
import { Alert, Button, Segmented, Select, Spin, Table } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import { ErrorState } from '../../components/States';
import { AnalysisChart } from './AnalysisChart';
import { ExportAction } from '../datasets/ExportAction';
import { formatDecimal } from '../../components/format';
import { statusLabels } from './analyticsTypes';
import type { AnalysisRecord, AnalyticsQuery, AnalyticsResult } from './analyticsTypes';

export function CostStructureTrend({
  data,
  applied,
  onDrill,
}: {
  data: AnalyticsResult;
  applied: AnalyticsQuery;
  onDrill: (row: AnalysisRecord, field?: string) => void;
}) {
  const [selected, setSelected] = useState<string>();
  const [mode, setMode] = useState('chart');
  const categories = [
    ...new Set(data.breakdowns.filter((row) => row.metric === 'cost').map((row) => row.dimension)),
  ];
  const selectedCategory = selected === undefined ? undefined : (JSON.parse(selected) as string | null);
  const versionIds = data.sourceVersions
    .filter((version) => version.dataset === 'revenue_cost')
    .map((version) => version.versionId);
  const query: AnalyticsQuery = {
    ...applied,
    companyIds: data.scope.companyIds,
    periodFrom: data.scope.periodFrom,
    periodTo: data.scope.periodTo,
    periodMode: 'selected',
    versionIds,
    metricIds: ['cost'],
    dimension: 'period',
    comparison: 'none',
    dimensionSort: 'value',
    dimensionSortMetric: 'cost',
    filters: [
      ...applied.filters,
      ...(selected === undefined
        ? []
        : [
            {
              field: 'accountName',
              operator: 'eq' as const,
              value: selectedCategory!,
            },
          ]),
    ],
  };
  const result = useQuery({
    queryKey: ['cost-structure-trend', query],
    queryFn: ({ signal }) =>
      api<AnalyticsResult>('/analytics/revenue/query', {
        method: 'POST',
        body: JSON.stringify(query),
        signal,
      }),
    enabled: versionIds.length > 0,
  });
  const consistent =
    result.data &&
    JSON.stringify([...result.data.ruleVersions].sort((a, b) => a.versionId.localeCompare(b.versionId))) ===
      JSON.stringify([...data.ruleVersions].sort((a, b) => a.versionId.localeCompare(b.versionId)));
  const drill = (row: AnalysisRecord) =>
    onDrill(
      {
        ...row,
        dimensionFilters: [
          ...(selected === undefined
            ? []
            : [{ field: 'accountName', operator: 'eq' as const, value: selectedCategory! }]),
          { field: 'period', operator: 'eq', value: row.dimension },
        ],
      },
      'linkedCost',
    );
  return (
    <section className="cost-linked-trend" aria-label="成本构成联动趋势">
      <div className="table-toolbar">
        <h3>成本构成联动趋势</h3>
        <div className="table-toolbar-actions">
          <Segmented
            aria-label="成本趋势展示形式"
            value={mode}
            onChange={setMode}
            options={[
              { label: '趋势图', value: 'chart' },
              { label: '月度明细', value: 'table' },
            ]}
          />
          <ExportAction
            compact
            options={[
              {
                dataset: 'revenue_cost',
                label: selected === undefined ? '当前范围成本来源' : '所选科目成本来源',
                query: {
                  companyIds: query.companyIds,
                  periodFrom: query.periodFrom,
                  periodTo: query.periodTo,
                  currency: query.currency,
                  releaseId: query.releaseId,
                  filters: query.filters,
                  sort: query.sort,
                  versionIds,
                  page: 1,
                  pageSize: 100,
                  revenueSource: revenueSource('cost', data.ruleVersions),
                },
              },
            ]}
            disabled={!consistent || result.isFetching}
          />
        </div>
      </div>
      <p className="small muted">
        图表、来源明细和导出仅包含当前筛选范围的营业成本，保留原始金额和指标贡献。
      </p>
      <div className="cost-trend-filters">
        <label className="cost-trend-field">
          <span>成本科目</span>
          <Select
            aria-label="选择成本构成"
            placeholder="全部成本"
            allowClear
            showSearch
            optionFilterProp="label"
            value={selected}
            onChange={setSelected}
            options={categories.map((name) => ({ value: JSON.stringify(name), label: name ?? '未归属科目' }))}
          />
        </label>
        <span className="small muted">
          {data.scope.periodFrom || '起始不限'} ～ {data.scope.periodTo || '截止不限'}
        </span>
      </div>
      {!versionIds.length ? (
        <p className="small muted">当前范围暂无可用成本数据</p>
      ) : result.error ? (
        <ErrorState error={result.error} retry={() => result.refetch()} />
      ) : result.isPending ? (
        <Spin />
      ) : !consistent ? (
        <Alert type="warning" title="规则版本已变化，请刷新主分析后重新选择构成项" />
      ) : mode === 'chart' ? (
        <AnalysisChart
          rows={result.data?.series || []}
          names={{ cost: '成本月度趋势' }}
          trend
          onSelect={drill}
        />
      ) : (
        <Table<AnalysisRecord>
          size="small"
          pagination={false}
          rowKey={(row) => JSON.stringify([row.dimension, row.currency, row.sourceUnit])}
          dataSource={result.data?.series || []}
          columns={[
            { title: '期间', dataIndex: 'dimension' },
            { title: '币种／单位', render: (_, row) => `${row.currency} · ${row.unit}` },
            { title: '成本金额', align: 'right', render: (_, row) => formatDecimal(row.value) },
            { title: '状态', render: (_, row) => statusLabels[row.status] || row.status },
            {
              title: '追溯',
              render: (_, row) => (
                <Button type="link" size="small" onClick={() => drill(row)}>
                  查看该月来源明细
                </Button>
              ),
            },
          ]}
        />
      )}
    </section>
  );
}
