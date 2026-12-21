import { Button, Tag, Tooltip, Popover } from 'antd';
import { useId } from 'react';
import type { Dataset } from '../../api/types';
import { financeValue as formatDecimal } from './RevenueInsights';
import { CheckCircleFilled, QuestionCircleOutlined, RightOutlined } from '@ant-design/icons';
import { metricNames, statusLabels, type AnalyticsResult, type MetricComparison } from './analyticsTypes';
import { revenuePeriodLabel } from './revenuePeriodLabel';

function comparisonText(comparison: MetricComparison | undefined, ratio: boolean) {
  if (!comparison || comparison.status !== 'READY') return comparison?.reason || '缺少可比数据';
  if (ratio) return `${formatDecimal(comparison.change)} 个百分点`;
  return comparison.changeRate == null
    ? '基期为零，变动率未定义'
    : `${formatDecimal(comparison.changeRate)}%`;
}
function comparisonDescription(mode: string, comparison: MetricComparison | undefined, unit: string | null) {
  const label = mode === 'previous-year' ? '同比：上年同期' : '月环比：截止月对上月';
  if (!comparison?.periodFrom) return `${label}；${comparison?.reason || '缺少可比数据'}`;
  return `${label}；本期 ${comparison.currentPeriodFrom || '未指定'} ～ ${comparison.currentPeriodTo || '未指定'}，${formatDecimal(comparison.currentValue)}；基期 ${comparison.periodFrom} ～ ${comparison.periodTo}，${formatDecimal(comparison.value)} ${unit || ''}`;
}

export function RevenueMetricCards({
  data,
  datasets,
  activeMetric,
  busy,
  onSelect,
  onSource,
}: {
  data?: AnalyticsResult;
  datasets: Dataset[];
  activeMetric: string;
  busy: boolean;
  onSelect: (metric: string) => void;
  onSource: (dataset: string, metric: string) => void;
}) {
  const descriptionId = useId();
  return (
    <section aria-label="分析指标" aria-busy={busy} className="revenue-metric-section">
      <div className="revenue-metric-grid">
        {data?.metrics.map((metric) => (
          <div
            key={metric.key}
            data-metric={metric.key}
            className={`revenue-metric-card${activeMetric === metric.key ? ' is-selected' : ''}`}
          >
            <Button
              className="revenue-metric-select"
              type="text"
              aria-label={`按${metricNames[metric.key] || metric.label}查看图表`}
              aria-pressed={activeMetric === metric.key}
              aria-describedby={`${descriptionId}-${metric.key}`}
              onClick={() => onSelect(activeMetric === metric.key ? 'all' : metric.key)}
            >
              <span className="metric-label">
                <span>{metricNames[metric.key] || metric.label}</span>
                {activeMetric === metric.key ? (
                  <CheckCircleFilled style={{ color: 'var(--accent)' }} />
                ) : null}
                {metric.status !== 'READY' && (
                  <Tag color="gold">{statusLabels[metric.status] || metric.status}</Tag>
                )}
              </span>
              <span className="visually-hidden">{revenuePeriodLabel(data?.metricScope || data?.scope)}</span>
              <span className="metric-value compact numeric">
                <span title={metric.value ?? undefined}>{formatDecimal(metric.value)}</span>
                <span className="revenue-metric-unit">
                  {metric.unit === '%'
                    ? '%'
                    : metric.currency === 'CNY'
                      ? metric.unit
                      : [metric.currency, metric.unit].filter(Boolean).join(' · ')}
                </span>
              </span>
              {metric.value === null &&
                metric.groups.map((group, index) => (
                  <span className="small numeric" key={index}>
                    {group.currency || '—'} · {group.unit || '—'}：{formatDecimal(group.value)}
                  </span>
                ))}
              {(
                [
                  ['previous-year', '同比'],
                  ['previous-period', '环比'],
                ] as const
              ).map(([mode, label]) => {
                const comparison = metric.comparisons?.[mode];
                return (
                  <span
                    className="revenue-card-comparison small"
                    key={mode}
                    title={comparisonDescription(mode, comparison, metric.unit)}
                  >
                    <span>{label}</span>
                    <span>{comparisonText(comparison, metric.key === 'grossMargin')}</span>
                  </span>
                );
              })}
            </Button>
            <span hidden id={`${descriptionId}-${metric.key}`}>
              {['previous-year', 'previous-period']
                .map((mode) => comparisonDescription(mode, metric.comparisons?.[mode], metric.unit))
                .join('。')}
            </span>
            <div className="revenue-card-footer">
              <Tooltip title={metric.definition} trigger={['hover', 'focus']}>
                <span className="small muted" tabIndex={0}>
                  <QuestionCircleOutlined /> 指标口径
                </span>
              </Tooltip>
              {metric.sourceDatasets.map((dataset) => (
                <Button
                  key={dataset}
                  type="link"
                  size="small"
                  aria-label={`${datasets.find((item) => item.id === dataset)?.name || dataset}来源`}
                  disabled={
                    !datasets.some((item) => item.id === dataset) ||
                    !(data?.metricSourceVersions || data?.sourceVersions)?.some(
                      (version) => version.dataset === dataset,
                    )
                  }
                  onClick={() => onSource(dataset, metric.key)}
                >
                  查看来源 <RightOutlined style={{ fontSize: 9 }} />
                </Button>
              ))}
            </div>
            {metric.reasons.length > 0 && (
              <Popover
                trigger="click"
                content={
                  <div className="revenue-coverage-detail">
                    {metric.reasons.map((r) => (
                      <p key={r}>{r}</p>
                    ))}
                  </div>
                }
              >
                <Button type="link" size="small">
                  查看 {metric.reasons.length} 项原因
                </Button>
              </Popover>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
