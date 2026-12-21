import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Button, Radio, Select, Table, Tag } from 'antd';
import type { DataQuery, Dataset } from '../../api/types';
import { EmptyState } from '../../components/States';
import { formatDecimal } from '../../components/format';
import { AnalysisChart } from './AnalysisChart';
import { RevenueCoverage } from './RevenueInsights';
import { RevenueOverviewChart } from './RevenueOverviewChart';
import { ExportAction, type ExportOption } from '../datasets/ExportAction';
import { RevenueLossProjects } from './RevenueLossProjects';
import { CostStructureTrend } from './CostStructureTrend';
import { RevenueMarginAnalysis } from './RevenueMarginAnalysis';
import { revenueDimensions } from './revenueDimensions';
import { revenuePeriodLabel } from './revenuePeriodLabel';
import {
  metricNames,
  breakdownMetricNames,
  primaryDataset,
  statusLabels,
  type AnalysisRecord,
  type AnalyticsQuery,
  type AnalyticsResult,
} from './analyticsTypes';
const tableComponents = {
  table: (props: React.ComponentProps<'table'>) => <table {...props} aria-label="分析等价表格" />,
};
export function AnalysisResults({
  data,
  datasets,
  applied,
  module,
  busy,
  mode,
  chartMode,
  setMode,
  setChartMode,
  onDrill,
  exportOptions = [],
  activeMetric = 'all',
  onMetricSelect,
  projectPanel,
  secondary = false,
  sourceQuery,
}: {
  data?: AnalyticsResult;
  datasets: Dataset[];
  applied: AnalyticsQuery;
  module: string;
  busy: boolean;
  mode: string;
  chartMode: string;
  setMode: (mode: string) => void;
  setChartMode: (mode: string) => void;
  onDrill: (row: AnalysisRecord, field?: string, previous?: boolean) => void;
  exportOptions?: ExportOption[];
  activeMetric?: string;
  onMetricSelect?: (metric: string) => void;
  projectPanel?: ReactNode;
  secondary?: boolean;
  sourceQuery?: (row: AnalysisRecord) => DataQuery | undefined;
}) {
  const title = secondary ? '期间趋势分析' : '分析结果';
  const [metricChoice, setMetricChoice] = useState({ card: activeMetric, value: 'follow' });
  useEffect(() => {
    setMetricChoice({ card: activeMetric, value: 'follow' });
  }, [activeMetric]);
  const choice =
    metricChoice.card === activeMetric &&
    (metricChoice.value === 'follow' || applied.metricIds.includes(metricChoice.value))
      ? metricChoice.value
      : 'follow';
  const displayedMetric = choice === 'follow' ? activeMetric : choice;
  const amountBar = module === 'revenue' && ['revenue', 'cost', 'grossProfit'].includes(displayedMetric);
  const resultNames = chartMode === 'trend' ? metricNames : breakdownMetricNames;
  const selectedMetrics = displayedMetric === 'all' ? applied.metricIds : [displayedMetric];
  const chartRows = ((chartMode === 'trend' ? data?.series : data?.breakdowns) || []).filter((row) =>
    selectedMetrics.includes(row.metric),
  );
  const tableRows = ((chartMode === 'trend' ? data?.series : data?.table) || []).filter((row) =>
    selectedMetrics.includes(row.metric),
  );
  const months =
    module === 'revenue' && chartMode === 'trend'
      ? chartRows
          .filter((r) => r.status === 'READY' && r.dimension)
          .map((r) => r.dimension!)
          .sort()
      : [];
  const last = months.at(-1);
  const span = last
    ? (Number(last.slice(0, 4)) - Number(months[0].slice(0, 4))) * 12 +
      Number(last.slice(-2)) -
      Number(months[0].slice(-2)) +
      1
    : 0;
  return (
    <section className="surface data-panel" aria-label={title}>
      <div className="table-toolbar">
        <div className="table-title">
          {module === 'revenue'
            ? chartMode === 'trend'
              ? '月度趋势'
              : applied.dimension === 'none'
                ? '范围汇总'
                : '分组对比'
            : title}
          {module === 'revenue' && (
            <span className="small muted">
              {' '}
              · {displayedMetric === 'all' ? '综合对比' : metricNames[displayedMetric]}
            </span>
          )}
          <Tag>
            {module === 'revenue' && data?.readiness.missingCoverage?.length
              ? '期间不完整'
              : data
                ? statusLabels[data.readiness.status] || data.readiness.status
                : '等待查询'}
          </Tag>
        </div>
        <div className="table-toolbar-actions">
          <>
            <Select
              className="panel-select"
              aria-label={`${title}指标`}
              value={onMetricSelect ? (activeMetric === 'all' ? 'follow' : activeMetric) : choice}
              options={[
                { value: 'follow', label: '全部指标' },
                ...applied.metricIds.map((value) => ({ value, label: metricNames[value] })),
              ]}
              onChange={(value) => {
                if (onMetricSelect) onMetricSelect(value === 'follow' ? 'all' : value);
                else setMetricChoice({ card: activeMetric, value });
              }}
            />
            <ExportAction compact options={exportOptions} disabled={busy} />
          </>
          <Radio.Group
            name={secondary ? 'trend-display-mode' : 'analysis-display-mode'}
            aria-label={secondary ? '趋势展示形式' : '展示形式'}
            value={mode}
            onChange={(event) => setMode(event.target.value)}
            options={[
              { value: 'chart', label: secondary ? '趋势图' : '图表' },
              { value: 'table', label: secondary ? '趋势明细' : '等价表格' },
            ]}
            optionType="button"
          />
          {!secondary && module !== 'revenue' && (
            <Radio.Group
              name="analysis-series-mode"
              aria-label="分析形态"
              value={chartMode}
              onChange={(event) => setChartMode(event.target.value)}
              options={[
                { value: 'breakdown', label: '维度构成' },
                { value: 'trend', label: '期间趋势' },
              ]}
              optionType="button"
            />
          )}
        </div>
      </div>
      {module === 'revenue' && data && !!data.readiness.reasons.length && <RevenueCoverage data={data} />}
      {chartMode === 'breakdown' &&
        data?.metrics
          .filter((m) => selectedMetrics.includes(m.key) && m.dimensionNotice)
          .map((m) => <Alert type="info" showIcon key={m.key} title={m.dimensionNotice} />)}
      {data?.readiness.groupsTruncated && (
        <Alert
          type="warning"
          showIcon
          title="图表分组已截断；指标仍为完整筛选范围合计。完整明细可下钻查询并导出。"
        />
      )}
      {mode === 'chart' &&
      module === 'revenue' &&
      ['revenue', 'cost', 'grossMargin'].every((metric) => selectedMetrics.includes(metric)) ? (
        <div className={projectPanel ? (span > 5 ? 'revenue-stacked' : 'revenue-duo') : undefined}>
          <RevenueOverviewChart
            periodLabel={revenuePeriodLabel(data?.scope)}
            rows={chartRows.filter((row) => row.metric !== 'grossProfit')}
            dimension={chartMode === 'trend' ? 'period' : applied.dimension}
            trend={chartMode === 'trend'}
            onSelect={(row) => onDrill(row, chartMode === 'trend' ? 'period' : applied.dimension)}
          />
          {projectPanel}
        </div>
      ) : mode === 'chart' ? (
        <AnalysisChart
          rows={chartRows}
          names={resultNames}
          trend={chartMode === 'trend' && !amountBar}
          horizontal={amountBar || (module === 'revenue' && applied.dimension !== 'period')}
          compare={module === 'revenue' && applied.comparison !== 'none'}
          onSelect={(row, previous) =>
            onDrill(row, chartMode === 'trend' ? 'period' : applied.dimension, previous)
          }
        />
      ) : (
        <Table<AnalysisRecord>
          components={
            secondary
              ? { table: (props) => <table {...props} aria-label="期间趋势分析表格" /> }
              : tableComponents
          }
          className="financial-table"
          size="small"
          rowKey={(row) =>
            JSON.stringify([
              row.metric,
              row.dimensionKey ?? row.dimension,
              row.currency,
              row.unit,
              row.sourceUnit,
            ])
          }
          dataSource={tableRows}
          loading={busy}
          pagination={false}
          locale={{ emptyText: <EmptyState description="当前条件无分析分组" /> }}
          scroll={{ x: 840 }}
          columns={[
            { title: '指标', dataIndex: 'metric', render: (key: string) => resultNames[key] || key },
            {
              title:
                chartMode === 'trend'
                  ? '期间'
                  : (module === 'revenue'
                      ? revenueDimensions(
                          datasets.find((dataset) => dataset.id === 'revenue_cost')?.fields || [],
                          displayedMetric,
                        ).find((field) => field.key === applied.dimension)?.label
                      : undefined) ||
                    datasets
                      .find((dataset) => dataset.id === primaryDataset(module, applied.metricIds))
                      ?.fields?.find((field) => field.key === applied.dimension)?.label ||
                    '维度',
              dataIndex: 'dimension',
              render: (value) => value ?? <span className="muted">空值</span>,
            },
            { title: '币种', dataIndex: 'currency', render: (value) => value || '—' },
            { title: '单位', dataIndex: 'unit', render: (value) => value || '—' },
            ...(data?.table.some((row) => row.sourceUnit !== undefined && row.sourceUnit !== row.unit) ||
            data?.series.some((row) => row.sourceUnit !== undefined && row.sourceUnit !== row.unit)
              ? [
                  {
                    title: '来源单位',
                    dataIndex: 'sourceUnit',
                    render: (value: string | null | undefined) => value || '—',
                  },
                ]
              : []),
            {
              title: '数值',
              dataIndex: 'value',
              align: 'right',
              render: (value) => <span className="numeric">{formatDecimal(value)}</span>,
            },
            ...(module === 'revenue'
              ? [
                  {
                    title: '贡献占比（%）',
                    key: 'share',
                    align: 'right' as const,
                    render: (_: unknown, row: AnalysisRecord) =>
                      row.shareStatus === 'READY'
                        ? formatDecimal(row.share)
                        : row.shareStatus
                          ? statusLabels[row.shareStatus] || row.shareStatus
                          : '—',
                  },
                  ...(applied.comparison !== 'none'
                    ? [
                        {
                          title: '基期数值',
                          key: 'prior',
                          align: 'right' as const,
                          render: (_: unknown, row: AnalysisRecord) => formatDecimal(row.comparison?.value),
                        },
                        {
                          title: '变动额／百分点',
                          key: 'change',
                          align: 'right' as const,
                          render: (_: unknown, row: AnalysisRecord) => formatDecimal(row.comparison?.change),
                        },
                        {
                          title: '变动率（%）',
                          key: 'changeRate',
                          align: 'right' as const,
                          render: (_: unknown, row: AnalysisRecord) =>
                            formatDecimal(row.comparison?.changeRate),
                        },
                        {
                          title: '比较状态',
                          key: 'comparisonStatus',
                          render: (_: unknown, row: AnalysisRecord) =>
                            statusLabels[row.comparison?.status || 'PENDING'],
                        },
                      ]
                    : []),
                ]
              : []),
            { title: '状态', dataIndex: 'status', render: (value: string) => statusLabels[value] || value },
            {
              title: '追溯',
              render: (_, row) => (
                <>
                  <Button
                    type="link"
                    size="small"
                    onClick={() => onDrill(row, chartMode === 'trend' ? 'period' : applied.dimension)}
                  >
                    查看来源明细
                  </Button>
                  {row.comparison?.status === 'READY' && !!data?.comparisonSourceVersions?.length && (
                    <Button
                      type="link"
                      size="small"
                      onClick={() => onDrill(row, chartMode === 'trend' ? 'period' : applied.dimension, true)}
                    >
                      查看基期明细
                    </Button>
                  )}
                </>
              ),
            },
          ]}
        />
      )}
      {module !== 'revenue' && (
        <div className="table-footnote">
          {mode === 'chart' && '悬停数据点后，点击提示框中的「查看来源明细」可下钻。'}
          图形用于比较形态；精确数值以表格中的小数字符串为准。不同币种、单位和快照粒度分开展示，不在浏览器合计。
          {data?.metrics.some((metric) => metric.key === 'topConcentration') && (
            <div>
              最大单一被投方占比＝最大被投方账面价值÷同币种全部投资持仓；维度敞口占比＝各维度账面价值÷同币种全部投资持仓。均使用截止日最近快照，不生成历史快照趋势。
            </div>
          )}
        </div>
      )}
      {module === 'revenue' &&
        !secondary &&
        data &&
        displayedMetric === 'cost' &&
        applied.dimension === 'accountName' && (
          <CostStructureTrend
            key={JSON.stringify([applied, data.version])}
            data={data}
            applied={applied}
            onDrill={onDrill}
          />
        )}
      {module === 'revenue' &&
        !secondary &&
        data &&
        ['grossProfit', 'grossMargin'].includes(displayedMetric) &&
        ['projectName', 'projectRegion'].includes(applied.dimension) && (
          <>
            <RevenueLossProjects
              key={`loss:${data.version}:${applied.dimension}`}
              data={data}
              onDrill={(row) => onDrill(row)}
              sourceQuery={sourceQuery}
            />
            <RevenueMarginAnalysis
              key={`margin:${data.version}:${applied.dimension}`}
              data={data}
              comparison={applied.comparison}
              onDrill={(row, previous) => onDrill(row, applied.dimension, previous)}
              sourceQuery={sourceQuery}
              exportOptions={exportOptions}
            />
          </>
        )}
    </section>
  );
}
