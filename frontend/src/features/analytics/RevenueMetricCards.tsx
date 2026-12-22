import { metricHint } from '../AccountGuide';
import { Alert, Button, Tag, Tooltip, Popover, theme } from 'antd';
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  CheckCircleFilled,
  QuestionCircleOutlined,
  RightOutlined,
} from '@ant-design/icons';
import { useId } from 'react';
import type { Dataset } from '../../api/types';
import { formatDecimal, formatPercentage } from '../../components/format';
import { metricNames, statusLabels, type AnalyticsResult, type MetricComparison } from './analyticsTypes';
import { isSingleMonth, revenuePeriodLabel } from './revenuePeriodLabel';

function signedDecimal(value: string | null | undefined, percentage = false) {
  if (value == null) return '—';
  return `${!value.startsWith('-') && /[1-9]/.test(value) ? '+' : ''}${percentage ? formatPercentage(value) : formatDecimal(value)}`;
}
function ComparisonChange({
  comparison,
  ratio,
  unit,
}: {
  comparison: MetricComparison | undefined;
  ratio: boolean;
  unit: string | null;
}) {
  const { token } = theme.useToken();
  if (!comparison || comparison.status !== 'READY')
    return comparison?.reason?.split('，缺失范围：')[0] || '缺少可比数据';
  if (comparison.change == null) return '缺少可比数据';
  const direction = !/[1-9]/.test(comparison.change) ? 0 : comparison.change.startsWith('-') ? -1 : 1;
  return (
    <span
      className="revenue-change-direction"
      style={{
        color:
          direction > 0
            ? token.colorSuccessText
            : direction < 0
              ? token.colorErrorText
              : token.colorTextSecondary,
      }}
    >
      {direction > 0 && <ArrowUpOutlined aria-label="上升" />}
      {direction < 0 && <ArrowDownOutlined aria-label="下降" />}
      {ratio ? (
        <span>{signedDecimal(comparison.change, true)}%</span>
      ) : (
        <span className="revenue-change-values">
          <span>
            {signedDecimal(comparison.change)} {unit || ''}
          </span>
          <span>
            {comparison.changeRate == null
              ? '基期为零，变动率未定义'
              : `${signedDecimal(comparison.changeRate, true)}%`}
          </span>
        </span>
      )}
    </span>
  );
}
function comparisonDescription(mode: string, comparison: MetricComparison | undefined, unit: string | null) {
  const label = mode === 'previous-year' ? '同比：上年同期' : '月环比：截止月对上月';
  if (!comparison?.periodFrom || comparison.status !== 'READY')
    return `${label}；${comparison?.reason || '缺少可比数据'}`;
  const format = unit === '%' ? formatPercentage : formatDecimal;
  return `${label}；本期 ${comparison.currentPeriodFrom || '未指定'} ～ ${comparison.currentPeriodTo || '未指定'}，${format(comparison.currentValue)}；基期 ${comparison.periodFrom} ～ ${comparison.periodTo}，${format(comparison.value)} ${unit || ''}`;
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
  const scope = data?.metricScope ?? data?.scope;
  const period = revenuePeriodLabel(scope);
  const comparisons = isSingleMonth(scope)
    ? [
        ['previous-year', '同比'],
        ['previous-period', '环比'],
      ]
    : [['previous-year', '同比']];
  return (
    <section aria-label="分析指标" aria-busy={busy} className="revenue-metric-section">
      {data?.companyCoverageNotice && (
        <Alert type="info" showIcon title={data.companyCoverageNotice} style={{ marginBottom: 8 }} />
      )}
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
                {period && <span className="revenue-card-period">{period}</span>}
              </span>
              <span className="metric-value compact numeric">
                <span title={metric.value ?? undefined}>
                  {metric.unit === '%' ? formatPercentage(metric.value) : formatDecimal(metric.value)}
                </span>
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
                    {group.currency || '—'} · {group.unit || '—'}：
                    {group.unit === '%' ? formatPercentage(group.value) : formatDecimal(group.value)}
                  </span>
                ))}
              {comparisons.map(([mode, label]) => {
                const comparison = metric.comparisons?.[mode];
                return (
                  <span
                    className="revenue-card-comparison small"
                    key={mode}
                    title={comparisonDescription(mode, comparison, metric.unit)}
                  >
                    <span>{label}</span>
                    <ComparisonChange
                      comparison={comparison}
                      ratio={metric.key === 'grossMargin'}
                      unit={metric.unit}
                    />
                  </span>
                );
              })}
            </Button>
            <span hidden id={`${descriptionId}-${metric.key}`}>
              {period && `${period}。`}
              {comparisons
                .map(([mode]) => comparisonDescription(mode, metric.comparisons?.[mode], metric.unit))
                .join('。')}
            </span>
            <div className="revenue-card-footer">
              <Tooltip
                title={[metric.definition, metricHint(metric.key)].filter(Boolean).join(' ')}
                trigger={['hover', 'focus']}
              >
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
