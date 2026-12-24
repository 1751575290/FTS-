import { useEffect, useState, type ReactNode } from 'react';
import './revenue.css';
import { ReloadOutlined } from '@ant-design/icons';
import { RevenueProjects } from './RevenueInsights';
import { isSingleMonth, revenuePeriodLabel } from './revenuePeriodLabel';
import { Alert, Button } from 'antd';
import { hashKey, useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { DataQuery, Dataset } from '../../api/types';
import { ErrorState, PageHeader } from '../../components/States';
import { useUser } from '../auth/session';
import { SavedViews } from '../views/SavedViews';
import { AnalyticsFilters, AnalyticsSort } from './AnalyticsFilters';
import { AnalysisTopics } from './AnalysisTopics';
import { revenueDimensions } from './revenueDimensions';
import { AnalysisMetrics } from './AnalysisMetrics';
import { revenueSource } from './revenueSource';
import { RevenueMetricCards } from './RevenueMetricCards';
import { PendingImportNotice } from '../imports/PendingImportNotice';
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
  revenue: '收入、成本、毛利管理',
  expense: '费用管理',
  investment: '投资管理',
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
  navigation,
}: {
  module: string;
  datasets: Dataset[];
  initialQuery?: Partial<DataQuery>;
  initialState?: AnalyticsState;
  onDrilldown: (dataset: string, query: DataQuery, analysis: AnalyticsState) => void;
  onExitSnapshot?: () => void;
  onStateChange?: (state: AnalyticsState) => void;
  navigation?: ReactNode;
}) {
  const user = useUser();
  const storageKey = `fts:analysis:${user.id}:${module}:${initialQuery?.releaseId || 'draft'}`;
  const dimensionsFor = (metricIds: string[], focus = 'all') => {
    const fields = (
      datasets.find((dataset) => dataset.id === primaryDataset(module, metricIds))?.fields || []
    ).filter((field) => dimensionTypes.has(field.type));
    return module === 'revenue' ? revenueDimensions(fields, focus) : fields;
  };
  const normalizeState = (state: AnalyticsState): AnalyticsState => {
    if (module !== 'revenue') return state;
    // Legacy analysis tabs stored a subset of metrics. The unified dashboard
    // always loads all four cards while retaining the selected card and source scope.
    const metricIds = metricOptions.revenue.map((metric) => metric.key);
    const available = dimensionsFor(metricIds);
    const dimension = available.some((field) => field.key === state.applied.dimension)
      ? state.applied.dimension
      : available.find((field) => field.key === 'period')?.key || available[0]?.key || '';
    const activeMetric =
      state.activeMetric || (state.applied.metricIds.length === 1 ? state.applied.metricIds[0] : 'all');
    const savedComparison = state.applied.comparison;
    const comparison =
      state.comparisonDisabled || (activeMetric === 'all' && savedComparison === 'none')
        ? 'none'
        : savedComparison === 'previous-period' && isSingleMonth(state.applied)
          ? 'previous-period'
          : 'previous-year';
    return {
      ...state,
      applied: {
        ...state.applied,
        metricIds,
        dimension,
        comparison,
        dimensionSort:
          state.applied.dimensionSort === 'none'
            ? 'none'
            : comparison === 'none' && ['change', 'changeRate'].includes(state.applied.dimensionSort || '')
              ? 'value'
              : state.applied.dimensionSort || 'value',
        ...(state.applied.dimensionSort === 'none'
          ? { dimensionOrder: undefined }
          : activeMetric === 'all' && { dimensionOrder: state.applied.dimensionOrder ?? 'desc' }),
        dimensionSortMetric:
          activeMetric === 'all'
            ? (metricIds.find((key) => key === state.applied.dimensionSortMetric) ?? 'revenue')
            : activeMetric,
        ...(dimension !== 'projectName' && { expandedProjects: undefined }),
        ...(!state.applied.periodMode &&
          !state.applied.periodFrom &&
          !state.applied.periodTo &&
          !state.applied.releaseId &&
          state.applied.versionIds === undefined && { periodMode: 'latest-year' as const }),
      },
      activeMetric,
      chartMode: dimension === 'period' ? 'trend' : 'breakdown',
    };
  };
  const initial = (): AnalyticsState => {
    if (initialState) return normalizeState(initialState);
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
      ...(module === 'revenue' && { dimensionSort: 'value' as const, dimensionSortMetric: 'revenue' }),
      ...(module === 'revenue' &&
        !initialQuery?.periodFrom &&
        !initialQuery?.periodTo &&
        !initialQuery?.releaseId &&
        initialQuery?.versionIds === undefined && { periodMode: 'latest-year' as const }),
      ...initialQuery,
    };
    try {
      const stored = JSON.parse(sessionStorage.getItem(storageKey) || 'null') as {
        applied: AnalyticsQuery;
        mode: string;
        chartMode: string;
        activeMetric?: string;
        comparisonDisabled?: boolean;
        preferenceVersion?: number;
      } | null;
      if (
        stored &&
        Array.isArray(stored.applied?.metricIds) &&
        stored.applied.metricIds.length > 0 &&
        stored.applied.metricIds.every((key) => metricOptions[module].some((option) => option.key === key)) &&
        (module === 'revenue' ||
          dimensionsFor(stored.applied.metricIds).some((field) => field.key === stored.applied.dimension))
      ) {
        // Retire hidden preferences on ordinary entry; explicit drilldown/release scopes
        // retain their original conditions and remain visible in the applied summary.
        const retireFilters =
          module === 'revenue' && !stored.applied.releaseId && stored.applied.versionIds === undefined;
        return normalizeState({
          ...stored,
          applied: {
            ...stored.applied,
            ...(retireFilters && { currency: undefined }),
            ...(retireFilters && (stored.preferenceVersion || 0) < 5 && { comparison: 'none' }),
            ...initialQuery,
          },
        });
      }
    } catch {
      /* Invalid local preferences do not prevent analysis. */
    }
    return {
      applied: fallback,
      mode: 'chart',
      chartMode: module === 'revenue' && fallback.dimension === 'period' ? 'trend' : 'breakdown',
    };
  };
  const [stored] = useState(initial);
  const [draft, setDraft] = useState(stored.applied);
  const [applied, setApplied] = useState(stored.applied);
  // Distinguish an explicit opt-out from the overview's initial "none" so the
  // first card still defaults to last year, without undoing a user's cancellation.
  const [comparisonDisabled, setComparisonDisabled] = useState(!!stored.comparisonDisabled);
  const [mode, setMode] = useState(stored.mode);
  const [resetRevision, setResetRevision] = useState(0);
  const [manualChartMode, setChartMode] = useState(stored.chartMode);
  const chartMode =
    module === 'revenue' ? (applied.dimension === 'period' ? 'trend' : 'breakdown') : manualChartMode;
  const [activeMetric, setActiveMetric] = useState(
    stored.activeMetric &&
      (stored.activeMetric === 'all' || stored.applied.metricIds.includes(stored.activeMetric))
      ? stored.activeMetric
      : stored.applied.metricIds.length === 1
        ? stored.applied.metricIds[0]
        : 'all',
  );
  const dimensions = dimensionsFor(draft.metricIds, activeMetric);
  const restoredDimension = dimensionsFor(draft.metricIds).find((field) => field.key === draft.dimension);
  if (restoredDimension && !dimensions.some((field) => field.key === draft.dimension))
    dimensions.push(restoredDimension);
  const comparisonFor = (metric: string, scope: AnalyticsQuery) =>
    !comparisonDisabled && ['revenue', 'cost', 'grossProfit', 'grossMargin'].includes(metric)
      ? applied.comparison === 'previous-period' && isSingleMonth(scope)
        ? 'previous-period'
        : 'previous-year'
      : 'none';
  const selectMetric = (metric: string) => {
    const available = dimensionsFor(applied.metricIds, metric);
    const projects = metric === 'grossProfit' || metric === 'grossMargin';
    const chooseDimension = (value: string) =>
      value === 'none'
        ? 'none'
        : projects && !['projectName', 'projectRegion'].includes(value)
          ? available.find((field) => field.key === 'projectName')?.key || value
          : available.some((field) => field.key === value)
            ? value
            : available[0]?.key || value;
    const dimension = chooseDimension(applied.dimension);
    const patch = {
      dimension,
      comparison: comparisonFor(metric, filterApplied),
      dimensionSort:
        applied.dimensionSort === 'none'
          ? ('none' as const)
          : metric === 'all'
            ? ('value' as const)
            : applied.dimensionSort || ('value' as const),
      ...(applied.dimensionSort === 'none'
        ? { dimensionOrder: undefined }
        : metric === 'all' && { dimensionOrder: 'desc' as const }),
      dimensionSortMetric: metric === 'all' ? 'revenue' : metric,
      ...(dimension !== 'projectName' && { expandedProjects: undefined }),
    };
    setActiveMetric(metric);
    if (
      patch.dimension !== applied.dimension ||
      patch.comparison !== applied.comparison ||
      patch.dimensionSort !== applied.dimensionSort ||
      ('dimensionOrder' in patch && patch.dimensionOrder !== applied.dimensionOrder) ||
      patch.dimensionSortMetric !== applied.dimensionSortMetric
    ) {
      setApplied({ ...applied, ...patch });
      setDraft({ ...draft, ...patch, dimension: chooseDimension(draft.dimension) });
    }
  };
  useEffect(() => {
    try {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({ applied, mode, chartMode, activeMetric, comparisonDisabled, preferenceVersion: 5 }),
      );
    } catch {
      /* In-memory navigation remains usable. */
    }
  }, [storageKey, applied, mode, chartMode, activeMetric, comparisonDisabled]);
  useEffect(() => {
    onStateChange?.({ applied, mode, chartMode, activeMetric, comparisonDisabled });
  }, [applied, mode, chartMode, activeMetric, comparisonDisabled, onStateChange]);
  const { expandedProjects, ...scope } = applied;
  const result = useQuery<AnalyticsResult>({
    queryKey: ['analytics', module, scope, expandedProjects] as const,
    // Keep the scroll container mounted only while toggling regions in the same project view.
    placeholderData: (previous, query) => {
      if (module !== 'revenue' || scope.dimension !== 'projectName' || !query) return;
      const [, previousModule, previousScope] = query.queryKey;
      if (previousModule === module && hashKey([previousScope]) === hashKey([scope])) return previous;
    },
    queryFn: ({ signal }) =>
      api<AnalyticsResult>(`/analytics/${module}/query`, {
        method: 'POST',
        body: JSON.stringify(applied),
        signal,
      }),
    enabled: !!applied.dimension && !!applied.metricIds.length,
  });
  const data = result.data;
  const resolveFilterPeriods = (query: AnalyticsQuery) =>
    query.periodMode === 'latest-year' &&
    !query.periodFrom &&
    !query.periodTo &&
    data?.scope.periodFrom &&
    data.scope.periodTo
      ? { ...query, periodFrom: data.scope.periodFrom, periodTo: data.scope.periodTo }
      : query;
  const filterDraft = resolveFilterPeriods(draft);
  const filterApplied = resolveFilterPeriods(applied);
  const sourceQuery = (
    datasetId: string,
    row?: AnalysisRecord,
    field = applied.dimension,
    previous = false,
    cardMetric?: string,
  ): DataQuery | undefined => {
    if (!data) return;
    const dataset = datasets.find((candidate) => candidate.id === datasetId);
    if (!dataset) return;
    const forCard = !!cardMetric;
    const metric =
      module === 'expense' && datasetId === 'revenue_cost'
        ? 'revenue'
        : cardMetric || row?.metric || activeMetric;
    const rules = previous
      ? data.comparisonRuleVersions || []
      : forCard
        ? data.metricRuleVersions || data.ruleVersions
        : data.ruleVersions;
    if (row && field === 'period' && dataset.partitionFields?.includes('asOfDate')) field = 'asOfDate';
    const scope = forCard ? data.metricScope || data.scope : data.scope;
    const versionIds = (
      previous
        ? data.comparisonSourceVersions || []
        : forCard
          ? data.metricSourceVersions || data.sourceVersions
          : data.sourceVersions
    )
      .filter((version) => version.dataset === datasetId)
      .map((version) => version.versionId);
    if ((previous || !applied.releaseId) && !versionIds.length) return;
    const filters = [...applied.filters];
    if (row && (row.dimensionFilters?.length || field === 'projectRegion' || field === 'linkedCost')) {
      if (
        !row.dimensionFilters?.length ||
        row.dimensionFilters.some(
          (filter) =>
            !(datasetId === 'revenue_cost' && ['projectGroup', 'projectCode'].includes(filter.field)) &&
            !dataset.fields?.some((candidate) => candidate.key === filter.field),
        )
      )
        return;
      filters.push(...row.dimensionFilters);
    } else if (row && dataset.fields?.some((candidate) => candidate.key === field))
      filters.push({
        field,
        operator: 'eq',
        value: previous && field === 'period' ? row.comparison?.dimension : row.dimension,
      });
    const sourceUnit =
      row?.sourceUnit !== undefined ? row.sourceUnit : row?.unit === '%' ? undefined : row?.unit;
    if (sourceUnit !== undefined && dataset.fields?.some((candidate) => candidate.key === 'unit'))
      filters.push({ field: 'unit', operator: 'eq', value: sourceUnit });
    const reportingCurrencyField = ['amountCurrency', 'currency'].find((key) =>
      dataset.fields?.some((candidate) => candidate.key === key),
    );
    if (row?.currency === null && reportingCurrencyField)
      filters.push({ field: reportingCurrencyField, operator: 'eq', value: null });
    return {
      companyIds: scope.companyIds,
      ...(datasetId === 'revenue_cost' &&
        metric !== 'all' && { revenueSource: revenueSource(metric, rules) }),
      ...(!dataset.partitionFields?.includes('asOfDate') && {
        periodFrom: previous ? data.comparisonScope?.periodFrom : scope.periodFrom,
        periodTo: previous ? data.comparisonScope?.periodTo : scope.periodTo,
      }),
      currency: row ? row.currency || undefined : applied.currency,
      ...(!previous && applied.releaseId && { releaseId: applied.releaseId }),
      ...(previous
        ? { versionIds }
        : applied.versionIds !== undefined
          ? { versionIds: applied.versionIds }
          : !applied.releaseId && { versionIds }),
      filters,
      sort: [],
      page: 1,
      pageSize: 50,
    };
  };
  const drill = (
    datasetId: string,
    row?: AnalysisRecord,
    field = applied.dimension,
    previous = false,
    cardMetric?: string,
  ) => {
    const query = sourceQuery(datasetId, row, field, previous, cardMetric);
    if (query) onDrilldown(datasetId, query, { applied, mode, chartMode, activeMetric, comparisonDisabled });
  };
  const exportOptions = datasets
    .filter((dataset) => dataset.module === module)
    .flatMap((dataset) => {
      // Only offer datasets represented by the displayed analysis, including its pinned snapshot versions.
      if (!data?.sourceVersions.some((version) => version.dataset === dataset.id)) return [];
      const query = sourceQuery(dataset.id);
      return query ? [{ dataset: dataset.id, label: dataset.name, query }] : [];
    });
  const rowDrill = (row: AnalysisRecord, field?: string, previous = false) =>
    drill(
      metricOptions[module].find((metric) => metric.key === row.metric)?.dataset ||
        primaryDataset(module, applied.metricIds),
      row,
      field,
      previous,
    );
  const change = (query: AnalyticsQuery) => {
    const available = dimensionsFor(query.metricIds);
    setDraft({
      ...query,
      ...(module === 'revenue' && { periodMode: 'selected' }),
      dimension: available.some((field) => field.key === query.dimension)
        ? query.dimension
        : available.find((field) => field.key === 'period')?.key || available[0]?.key || '',
      ...(query.dimension !== 'projectName' && { expandedProjects: undefined }),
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
    if (module === 'revenue' && restored.comparison === 'previous-period' && !isSingleMonth(restored))
      restored.comparison = 'previous-year';
    setDraft(restored);
    setApplied(restored);
    setComparisonDisabled(restored.comparison === 'none');
    setMode(preferences.mode === 'table' ? 'table' : 'chart');
    setChartMode(preferences.chartMode === 'trend' ? 'trend' : 'breakdown');
    setActiveMetric(
      metricIds.includes(preferences.activeMetric)
        ? preferences.activeMetric
        : metricIds.length === 1
          ? metricIds[0]
          : 'all',
    );
  };
  const reset = () => {
    const metricIds =
      module !== 'revenue' && applied.versionIds !== undefined
        ? applied.metricIds
        : metricOptions[module].map((metric) => metric.key);
    const fields = dimensionsFor(metricIds);
    const dimension = fields.find((field) => field.key === 'period')?.key || fields[0]?.key || '';
    // Resetting presentation must never exit a release or expand even an empty version pin.
    const fixedScope = applied.releaseId || applied.versionIds !== undefined;
    const next: AnalyticsQuery = {
      companyIds: [],
      filters: [],
      ...(fixedScope && {
        companyIds: applied.companyIds,
        periodFrom: applied.periodFrom,
        periodTo: applied.periodTo,
        currency: applied.currency,
        filters: applied.filters,
        releaseId: applied.releaseId,
        versionIds: applied.versionIds,
        asOfDate: applied.asOfDate,
      }),
      sort: [],
      page: 1,
      pageSize: 100,
      metricIds,
      dimension,
      comparison: 'none',
      ...(module === 'revenue' && {
        periodMode: fixedScope ? ('selected' as const) : ('latest-year' as const),
        dimensionSort: 'value',
        dimensionSortMetric: 'revenue',
      }),
    };
    setDraft(next);
    setApplied(next);
    setActiveMetric('all');
    setComparisonDisabled(false);
    setResetRevision((revision) => revision + 1);
  };
  const { metricIds, dimension, comparison, asOfDate, ...query } = applied;
  return (
    <div className={module === 'revenue' ? 'revenue-analysis-workspace' : undefined}>
      <PageHeader
        eyebrow={module === 'revenue' ? undefined : 'FINANCIAL ANALYSIS'}
        title={titles[module]}
        description={
          module === 'investment'
            ? '投资与基金快照分别展示；按截止日读取各主体最近快照，损益单独按期间统计。'
            : module === 'revenue'
              ? undefined
              : '指标、图表与明细使用同一筛选范围和数据版本。'
        }
        extra={
          <>
            <Button
              icon={module === 'revenue' ? <ReloadOutlined /> : undefined}
              loading={result.isFetching}
              onClick={() => result.refetch()}
            >
              刷新分析
            </Button>
          </>
        }
      />
      {navigation}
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
          className="analytics-snapshot-alert"
        />
      )}
      {module !== 'revenue' && (
        <SavedViews
          module={module}
          configuration={{
            query,
            metricIds,
            dimension,
            comparison,
            widgetPreferences: { workspace: 'analytics', mode, chartMode, asOfDate, activeMetric },
          }}
          accepts={(view) => !view.configuration.dataset && Array.isArray(view.configuration.metricIds)}
          onRestore={restore}
        />
      )}
      {module !== 'revenue' && (
        <AnalysisTopics module={module} datasets={datasets} draft={draft} onChange={change} />
      )}
      <AnalyticsFilters
        module={module}
        draft={filterDraft}
        applied={filterApplied}
        metricPeriod={
          module === 'revenue' && data ? revenuePeriodLabel(data.metricScope || data.scope) : undefined
        }
        dimensions={dimensions}
        onChange={change}
        onApply={() => {
          const next =
            module === 'revenue'
              ? {
                  ...filterDraft,
                  periodMode: 'selected' as const,
                  comparison: comparisonFor(activeMetric, filterDraft),
                  ...(filterDraft.dimension !== 'projectName' && { expandedProjects: undefined }),
                }
              : { ...draft };
          setDraft(next);
          setApplied(next);
        }}
        onReset={reset}
      />
      {module === 'revenue' &&
        data &&
        !data.sourceVersions.length &&
        !applied.releaseId &&
        applied.versionIds === undefined &&
        data.readiness.status !== 'READY' && <PendingImportNotice module="revenue" dataset="revenue_cost" />}
      {!applied.dimension && (
        <Alert
          type="warning"
          showIcon
          title="当前指标所需数据集尚未授权或尚未配置维度"
          className="analytics-missing-dimension-alert"
        />
      )}
      {result.error ? (
        <ErrorState error={result.error} retry={() => result.refetch()} />
      ) : (
        <>
          {module !== 'revenue' && data && !!data.readiness.reasons.length && (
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
              className="analytics-readiness-alert"
            />
          )}
          {module === 'revenue' ? (
            <RevenueMetricCards
              data={data}
              datasets={datasets}
              busy={result.isFetching}
              activeMetric={activeMetric}
              onSelect={selectMetric}
              onSource={(dataset, metric) => drill(dataset, undefined, applied.dimension, false, metric)}
            />
          ) : (
            <AnalysisMetrics data={data} datasets={datasets} busy={result.isFetching} onSource={drill} />
          )}
          <AnalysisResults
            sortControls={
              module === 'revenue' && (
                <AnalyticsSort
                  pendingDimension={draft.dimension !== applied.dimension}
                  combined={activeMetric === 'all'}
                  query={filterDraft}
                  patch={(patch) => {
                    if (draft.dimension === applied.dimension) setApplied((prev) => ({ ...prev, ...patch }));
                    setDraft((prev) => ({ ...prev, ...patch }));
                  }}
                />
              )
            }
            key={resetRevision}
            data={data}
            datasets={datasets}
            applied={applied}
            module={module}
            busy={result.isFetching}
            mode={mode}
            chartMode={chartMode}
            setMode={setMode}
            setChartMode={setChartMode}
            projectPanel={
              module === 'revenue' &&
              applied.dimension === 'period' &&
              activeMetric === 'all' &&
              data?.cardProjects?.rows.length ? (
                <RevenueProjects
                  data={data}
                  onDrill={(row) => drill('revenue_cost', row, 'projectName', false, row.metric)}
                />
              ) : undefined
            }
            onDrill={rowDrill}
            exportOptions={exportOptions}
            activeMetric={module === 'revenue' ? activeMetric : 'all'}
            onMetricSelect={module === 'revenue' ? selectMetric : undefined}
            onComparisonChange={(comparison) => {
              setComparisonDisabled(comparison === 'none');
              const update = (query: AnalyticsQuery) => ({
                ...query,
                comparison,
                ...(comparison === 'none' &&
                  ['change', 'changeRate'].includes(query.dimensionSort || '') && {
                    dimensionSort: 'value' as const,
                  }),
              });
              setApplied(update(applied));
              setDraft(update(draft));
            }}
            onProjectsChange={(expandedProjects) => {
              setApplied({ ...applied, expandedProjects });
              setDraft({
                ...draft,
                expandedProjects: draft.dimension === 'projectName' ? expandedProjects : undefined,
              });
            }}
            sourceQuery={(row) => sourceQuery('revenue_cost', row)}
            onCostSource={(query) =>
              onDrilldown('revenue_cost', query, {
                applied,
                mode,
                chartMode,
                activeMetric,
                comparisonDisabled,
              })
            }
          />
          {module !== 'revenue' && data && <AnalysisEvidence data={data} />}
        </>
      )}
    </div>
  );
}
