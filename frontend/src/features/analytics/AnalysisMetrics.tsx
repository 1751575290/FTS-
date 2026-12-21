import { Button, Tag, Tooltip } from 'antd';
import type { Dataset } from '../../api/types';
import { formatDecimal } from '../../components/format';
import { metricNames, statusLabels, type AnalyticsResult } from './analyticsTypes';
export function AnalysisMetrics({
  data,
  datasets,
  busy,
  onSource,
}: {
  data?: AnalyticsResult;
  datasets: Dataset[];
  busy: boolean;
  onSource: (dataset: string) => void;
}) {
  return (
    <div className="metric-band analysis-metrics" aria-busy={busy}>
      {data?.metrics.map((metric) => (
        <div className="metric" key={metric.key}>
          <div className="metric-label">
            <Tooltip title={metric.definition}>
              <span tabIndex={0}>{metricNames[metric.key] || metric.label} ⓘ</span>
            </Tooltip>
            <Tag color={metric.status === 'READY' ? undefined : 'gold'}>
              {statusLabels[metric.status] || metric.status}
            </Tag>
          </div>
          <div className="metric-value compact numeric">{formatDecimal(metric.value)}</div>
          <div className="metric-sub">
            {metric.currency || '—'} · {metric.unit || '单位待确认'}
          </div>
          {metric.value === null &&
            metric.groups.map((group, index) => (
              <div className="small numeric" key={index}>
                {group.currency || '—'} · {group.unit || '—'}：{formatDecimal(group.value)}
              </div>
            ))}
          {metric.comparison.status !== 'NOT_REQUESTED' && (
            <div className="comparison-value small">
              {metric.comparison.status === 'READY' ? (
                <>
                  <div>基期 {formatDecimal(metric.comparison.value)}</div>
                  <div>
                    变动 {formatDecimal(metric.comparison.change)} · 变动率（%）
                    {formatDecimal(metric.comparison.changeRate)}
                  </div>
                </>
              ) : (
                <span>比较：{statusLabels[metric.comparison.status] || metric.comparison.status}</span>
              )}
            </div>
          )}
          {metric.reasons.map((reason) => (
            <div className="small muted" key={reason}>
              {reason}
            </div>
          ))}
          <div className="metric-source">
            {metric.sourceDatasets.map((dataset) => (
              <Button
                key={dataset}
                type="link"
                size="small"
                disabled={
                  !datasets.some((item) => item.id === dataset) ||
                  !data?.sourceVersions.some((version) => version.dataset === dataset)
                }
                onClick={() => onSource(dataset)}
              >
                {datasets.find((item) => item.id === dataset)?.name || dataset}来源
              </Button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
