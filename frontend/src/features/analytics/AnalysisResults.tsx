import { Alert, Button, Radio, Table, Tag } from 'antd';
import type { Dataset } from '../../api/types';
import { EmptyState } from '../../components/States';
import { formatDecimal } from '../../components/format';
import { AnalysisChart } from './AnalysisChart';
import {
  metricNames,
  breakdownMetricNames,
  primaryDataset,
  statusLabels,
  type AnalysisRecord,
  type AnalyticsQuery,
  type AnalyticsResult,
} from './analyticsTypes';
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
  onDrill: (row: AnalysisRecord, field?: string) => void;
}) {
  const resultNames = chartMode === 'trend' ? metricNames : breakdownMetricNames;
  return (
    <section className="surface">
      <div className="table-toolbar">
        <div className="table-title">
          分析结果
          <Tag>{data ? statusLabels[data.readiness.status] || data.readiness.status : '等待查询'}</Tag>
        </div>
        <div className="table-toolbar-actions">
          <Radio.Group
            name="analysis-display-mode"
            aria-label="展示形式"
            value={mode}
            onChange={(event) => setMode(event.target.value)}
            options={[
              { value: 'chart', label: '图表' },
              { value: 'table', label: '等价表格' },
            ]}
            optionType="button"
          />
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
        </div>
      </div>
      {data?.readiness.groupsTruncated && (
        <Alert
          type="warning"
          showIcon
          title="图表分组已截断；指标仍为完整筛选范围合计。完整明细可下钻查询并导出。"
        />
      )}
      {mode === 'chart' ? (
        <AnalysisChart
          rows={(chartMode === 'trend' ? data?.series : data?.breakdowns) || []}
          names={resultNames}
          trend={chartMode === 'trend'}
          onSelect={(row) => onDrill(row, chartMode === 'trend' ? 'period' : applied.dimension)}
        />
      ) : (
        <Table<AnalysisRecord>
          components={{
            table: (props: React.ComponentProps<'table'>) => <table {...props} aria-label="分析等价表格" />,
          }}
          className="financial-table"
          size="small"
          rowKey={(row) =>
            JSON.stringify([row.metric, row.dimension, row.currency, row.unit, row.sourceUnit])
          }
          dataSource={(chartMode === 'trend' ? data?.series : data?.table) || []}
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
                  : datasets
                      .find((dataset) => dataset.id === primaryDataset(module, applied.metricIds))
                      ?.fields?.find((field) => field.key === applied.dimension)?.label || '维度',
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
            { title: '状态', dataIndex: 'status', render: (value: string) => statusLabels[value] || value },
            {
              title: '追溯',
              render: (_, row) => (
                <Button
                  type="link"
                  size="small"
                  onClick={() => onDrill(row, chartMode === 'trend' ? 'period' : applied.dimension)}
                >
                  查看来源明细
                </Button>
              ),
            },
          ]}
        />
      )}
      <div className="table-footnote">
        图形用于比较形态；精确数值以表格中的小数字符串为准。不同币种、单位和快照粒度分开展示，不在浏览器合计。
        {data?.metrics.some((metric) => metric.key === 'topConcentration') && (
          <div>
            最大单一被投方占比＝最大被投方账面价值÷同币种全部投资持仓；维度敞口占比＝各维度账面价值÷同币种全部投资持仓。均使用截止日最近快照，不生成历史快照趋势。
          </div>
        )}
      </div>
    </section>
  );
}
