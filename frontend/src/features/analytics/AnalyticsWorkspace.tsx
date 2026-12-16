import { useEffect, useState } from 'react';
import { Alert, Button } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { DataQuery, Dataset } from '../../api/types';
import { ErrorState, PageHeader } from '../../components/States';
import { useUser } from '../auth/session';
import { SavedViews } from '../views/SavedViews';
import { AnalyticsFilters } from './AnalyticsFilters';
import { AnalysisMetrics } from './AnalysisMetrics';
import { AnalysisEvidence } from './AnalysisEvidence';
import { AnalysisResults } from './AnalysisResults';
import {
  metricOptions,
  primaryDataset,
  statusLabels,
  type AnalysisRecord,
  type AnalyticsQuery,
  type AnalyticsResult,
  type AnalyticsState,
} from './analyticsTypes';
const titles: Record<string, string> = {
  revenue: '收入与成本',
  expense: '费用分析',
  investment: '投资与基金',
};
const dimensionTypes = new Set(['string', 'text', 'date', 'period']);
export function AnalyticsWorkspace({
  module,
  datasets,
  initialQuery,
  initialState,
  onDrilldown,
  onExitSnapshot,
  onStateChange,
}: {
  module: string;
  datasets: Dataset[];
  initialQuery?: Partial<DataQuery>;
  initialState?: AnalyticsState;
  onDrilldown: (dataset: string, query: DataQuery, analysis: AnalyticsState) => void;
  onExitSnapshot?: () => void;
  onStateChange?: (state: AnalyticsState) => void;
}) {
  const user = useUser();
  const storageKey = `fts:analysis:${user.id}:${module}:${initialQuery?.releaseId || 'draft'}`;
  const dimensionsFor = (metricIds: string[]) =>
    (datasets.find((dataset) => dataset.id === primaryDataset(module, metricIds))?.fields || []).filter(
      (field) => dimensionTypes.has(field.type),
    );
  const initial = () => {
    if (initialState) return initialState;
    const metricIds = metricOptions[module].map((metric) => metric.key);
    const dimensions = dimensionsFor(metricIds);
    const fallback: AnalyticsQuery = {
      companyIds: [],
      filters: [],
      sort: [],
      page: 1,
      pageSize: 100,
      metricIds,
      dimension: dimensions.find((field) => field.key === 'period')?.key || dimensions[0]?.key || '',
      comparison: 'none',
      ...initialQuery,
    };
    try {
      const stored = JSON.parse(sessionStorage.getItem(storageKey) || 'null') as {
        applied: AnalyticsQuery;
        mode: string;
        chartMode: string;
      } | null;
      if (
        stored &&
        Array.isArray(stored.applied?.metricIds) &&
        stored.applied.metricIds.every((key) => metricOptions[module].some((option) => option.key === key)) &&
        dimensionsFor(stored.applied.metricIds).some((field) => field.key === stored.applied.dimension)
      )
        return { ...stored, applied: { ...stored.applied, ...initialQuery } };
    } catch {
      /* Invalid local preferences do not prevent analysis. */
    }
    return { applied: fallback, mode: 'chart', chartMode: 'breakdown' };
  };
  const [stored] = useState(initial);
  const [draft, setDraft] = useState(stored.applied);
  const [applied, setApplied] = useState(stored.applied);
  const [mode, setMode] = useState(stored.mode);
  const [chartMode, setChartMode] = useState(stored.chartMode);
  const dimensions = dimensionsFor(draft.metricIds);
  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({ applied, mode, chartMode }));
    } catch {
      /* In-memory navigation remains usable. */
    }
  }, [storageKey, applied, mode, chartMode]);
  useEffect(() => {
    onStateChange?.({ applied, mode, chartMode });
  }, [applied, mode, chartMode, onStateChange]);
  const result = useQuery({
    queryKey: ['analytics', module, applied],
    queryFn: ({ signal }) =>
      api<AnalyticsResult>(`/analytics/${module}/query`, {
        method: 'POST',
        body: JSON.stringify(applied),
        signal,
      }),
    enabled: !!applied.dimension && !!applied.metricIds.length,
  });
  const data = result.data;
  const drill = (datasetId: string, row?: AnalysisRecord, field = applied.dimension) => {
    if (!data) return;
    const dataset = datasets.find((candidate) => candidate.id === datasetId);
    if (!dataset) return;
    const versionIds = data.sourceVersions
      .filter((version) => version.dataset === datasetId)
      .map((version) => version.versionId);
    if (!applied.releaseId && !versionIds.length) return;
    const filters = [...applied.filters];
    if (row && dataset.fields?.some((candidate) => candidate.key === field))
      filters.push({ field, operator: 'eq', value: row.dimension });
    const sourceUnit =
      row?.sourceUnit !== undefined ? row.sourceUnit : row?.unit === '%' ? undefined : row?.unit;
    if (sourceUnit !== undefined && dataset.fields?.some((candidate) => candidate.key === 'unit'))
      filters.push({ field: 'unit', operator: 'eq', value: sourceUnit });
    const reportingCurrencyField = ['amountCurrency', 'currency'].find((key) =>
      dataset.fields?.some((candidate) => candidate.key === key),
    );
    if (row?.currency === null && reportingCurrencyField)
      filters.push({ field: reportingCurrencyField, operator: 'eq', value: null });
    onDrilldown(
      datasetId,
      {
        companyIds: data.scope.companyIds,
        ...(!dataset.partitionFields?.includes('asOfDate') && {
          periodFrom: data.scope.periodFrom,
          periodTo: data.scope.periodTo,
        }),
        currency: row ? row.currency || undefined : applied.currency,
        ...(applied.releaseId && { releaseId: applied.releaseId }),
        ...(applied.versionIds !== undefined
          ? { versionIds: applied.versionIds }
          : !applied.releaseId && { versionIds }),
        filters,
        sort: [],
        page: 1,
        pageSize: 50,
      },
      { applied, mode, chartMode },
    );
  };
  const rowDrill = (row: AnalysisRecord, field?: string) =>
    drill(
      metricOptions[module].find((metric) => metric.key === row.metric)?.dataset ||
        primaryDataset(module, applied.metricIds),
      row,
      field,
    );
  const change = (query: AnalyticsQuery) => {
    const available = dimensionsFor(query.metricIds);
    setDraft({
      ...query,
      dimension: available.some((field) => field.key === query.dimension)
        ? query.dimension
        : available.find((field) => field.key === 'period')?.key || available[0]?.key || '',
    });
  };
  const restore = (configuration: Record<string, unknown>) => {
    const metricIds = configuration.metricIds as string[];
    if (
      !metricIds?.length ||
      !metricIds.every((key) => metricOptions[module].some((metric) => metric.key === key))
    )
      throw new Error('视图指标已不适用，请重新配置');
    if (!dimensionsFor(metricIds).some((field) => field.key === configuration.dimension))
      throw new Error('视图维度已不适用，请重新配置');
    const preferences = (configuration.widgetPreferences || {}) as Record<string, string>;
    const restored = {
      ...(configuration.query as DataQuery),
      metricIds,
      dimension: String(configuration.dimension),
      comparison: String(configuration.comparison || 'none'),
      asOfDate: preferences.asOfDate || undefined,
    };
    setDraft(restored);
    setApplied(restored);
    setMode(preferences.mode === 'table' ? 'table' : 'chart');
    setChartMode(preferences.chartMode === 'trend' ? 'trend' : 'breakdown');
  };
  const { metricIds, dimension, comparison, asOfDate, ...query } = applied;
  return (
    <>
      <PageHeader
        eyebrow="FINANCIAL ANALYSIS"
        title={titles[module]}
        description={
          module === 'investment'
            ? '投资与基金快照分别展示；按截止日读取各主体最近快照，损益单独按期间统计。'
            : '指标、图表与明细使用同一筛选范围和数据版本。'
        }
        extra={
          <Button loading={result.isFetching} onClick={() => result.refetch()}>
            刷新分析
          </Button>
        }
      />
      {applied.releaseId && (
        <Alert
          type="info"
          showIcon
          title={`已发布快照 · ${applied.releaseId}`}
          action={
            <Button
              onClick={() => {
                const next = { ...applied, releaseId: undefined, versionIds: undefined };
                setDraft(next);
                setApplied(next);
                onExitSnapshot?.();
              }}
            >
              退出发布快照
            </Button>
          }
          description="使用发布时固定的数据与规则版本。同比、环比在未选择可比发布快照前保持待确认。"
          style={{ marginBottom: 16 }}
        />
      )}
      <SavedViews
        module={module}
        configuration={{
          query,
          metricIds,
          dimension,
          comparison,
          widgetPreferences: { workspace: 'analytics', mode, chartMode, asOfDate },
        }}
        accepts={(view) => !view.configuration.dataset && Array.isArray(view.configuration.metricIds)}
        onRestore={restore}
      />
      <AnalyticsFilters
        module={module}
        draft={draft}
        applied={applied}
        dimensions={dimensions}
        onChange={change}
        onApply={() => setApplied({ ...draft })}
      />
      {!applied.dimension && (
        <Alert
          type="warning"
          showIcon
          title="当前指标所需数据集尚未授权或尚未配置维度"
          style={{ marginTop: 18 }}
        />
      )}
      {result.error ? (
        <ErrorState error={result.error} retry={() => result.refetch()} />
      ) : (
        <>
          {data && !!data.readiness.reasons.length && (
            <Alert
              showIcon
              type="warning"
              title={statusLabels[data.readiness.status] || data.readiness.status}
              description={
                <ul>
                  {data.readiness.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              }
              style={{ marginTop: 18 }}
            />
          )}
          <AnalysisMetrics data={data} datasets={datasets} busy={result.isFetching} onSource={drill} />
          <AnalysisResults
            data={data}
            datasets={datasets}
            applied={applied}
            module={module}
            busy={result.isFetching}
            mode={mode}
            chartMode={chartMode}
            setMode={setMode}
            setChartMode={setChartMode}
            onDrill={rowDrill}
          />
          {data && <AnalysisEvidence data={data} />}
        </>
      )}
    </>
  );
}
