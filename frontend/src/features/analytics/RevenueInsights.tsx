import { Button, Popover, Progress, Tooltip } from 'antd';
import { ArrowRightOutlined, InfoCircleOutlined } from '@ant-design/icons';
import { analysisDimensionLabel, type AnalysisRecord, type AnalyticsResult } from './analyticsTypes';
import { formatDecimal } from '../../components/format';
import { revenuePeriodLabel } from './revenuePeriodLabel';

export function financeValue(value: string | null | undefined) {
  return formatDecimal(value).replace(/(\.\d{2,}?)0+$/, '$1');
}

export function RevenueCoverage({ data }: { data: AnalyticsResult }) {
  const { reasons, missingCoverage = [] } = data.readiness;
  const months = new Set(missingCoverage.map((item) => item.period));
  const gaps = months.size;
  const additional = reasons.length > missingCoverage.length;
  const { periodFrom, periodTo } = data.scope;
  const ticks =
    periodFrom && periodTo && periodFrom.slice(0, 4) === periodTo.slice(0, 4)
      ? Array.from(
          { length: Number(periodTo.slice(5)) - Number(periodFrom.slice(5)) + 1 },
          (_, i) => periodFrom.slice(0, 5) + String(Number(periodFrom.slice(5)) + i).padStart(2, '0'),
        )
      : [];
  const present = new Set(data.series.filter((row) => row.status === 'READY').map((row) => row.dimension));
  return (
    <div className="coverage-band">
      <Popover
        placement="bottomLeft"
        trigger="click"
        title="数据完整性"
        content={
          <div className="revenue-coverage-detail">
            {reasons.map((reason) => (
              <p key={reason}>{reason.replaceAll('revenue_cost', '收入成本明细')}</p>
            ))}
          </div>
        }
      >
        <Button className="revenue-coverage" size="small" type="text" icon={<InfoCircleOutlined />}>
          {gaps
            ? '缺 ' + gaps + ' 个月数据' + (additional ? '，另有待确认项' : '，仅展示完整月份')
            : '有 ' + reasons.length + ' 项待确认'}
          <span>查看详情</span>
        </Button>
      </Popover>
      {gaps > 0 && ticks.length > 1 && (
        <div className="coverage-calendar" aria-label="月份覆盖">
          {ticks.map((date) => {
            const available = !months.has(date) && present.has(date);
            return (
              <span
                key={date}
                title={date + (months.has(date) ? ' 缺少必需数据' : available ? ' 有数据' : ' 暂无可用指标')}
                className={available ? 'has-data' : ''}
              >
                {Number(date.slice(-2))}月
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function RevenueProjects({
  data,
  onDrill,
}: {
  data: AnalyticsResult;
  onDrill: (row: AnalysisRecord) => void;
}) {
  const projects = data.cardProjects;
  if (!projects?.rows.length) return null;
  const unit = projects.rows[0].unit;
  return (
    <section className="revenue-projects" aria-label="项目收入贡献">
      <h3>
        项目收入贡献 <span>{revenuePeriodLabel(data.metricScope || data.scope)}</span>
      </h3>
      <div className="contribution-head">
        <span>项目 / 收入占比</span>
        <span>收入（{unit}）</span>
        <span>毛利（{unit}）</span>
      </div>
      {projects.rows.map((row) => {
        const name = analysisDimensionLabel(row);
        const bar = row.share != null && Number(row.share) >= 0 && Number(row.share) <= 100;
        return (
          <div
            className="contribution-item"
            key={row.dimensionKey ?? JSON.stringify([row.dimension, row.currency, row.sourceUnit])}
          >
            <div className="contribution-values">
              <span className="contribution-name" title={name}>
                {name}
              </span>
              <Button
                type="link"
                aria-label={name + '收入来源'}
                className="numeric"
                onClick={() => onDrill(row)}
              >
                {financeValue(row.value)}
              </Button>
              {row.profit === null ? (
                <span className="muted small">{row.costPresent ? '待确认' : '未列成本'}</span>
              ) : (
                <Button
                  type="link"
                  aria-label={name + '毛利来源'}
                  className="numeric"
                  onClick={() => onDrill({ ...row, metric: 'grossProfit' })}
                >
                  {financeValue(row.profit)}
                </Button>
              )}
            </div>
            <div className="contribution-track">
              {bar && (
                <Progress
                  size={{ height: 6 }}
                  percent={Number(row.share)}
                  showInfo={false}
                  strokeColor="#fc761d"
                  strokeLinecap="round"
                />
              )}
              <span className="numeric">
                {row.share == null ? '占比未定义' : financeValue(row.share) + '%'}
              </span>
            </div>
          </div>
        );
      })}
      <div className="contribution-note">
        <Tooltip title="按本期营业收入排序。未列成本表示该项目没有同币种、同单位的成本行，未归属成本不分摊。">
          <span tabIndex={0}>
            <InfoCircleOutlined /> {projects.count > 5 ? '收入前 5 项' : '按营业收入排序'}
          </span>
        </Tooltip>
        <span>
          点击金额查来源 <ArrowRightOutlined />
        </span>
      </div>
    </section>
  );
}
