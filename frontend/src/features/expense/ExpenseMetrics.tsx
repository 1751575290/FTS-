import { metricHint } from '../AccountGuide';
import { Tooltip } from 'antd';
import { ArrowDownOutlined, ArrowUpOutlined, QuestionCircleOutlined, RightOutlined } from '@ant-design/icons';
import { formatPercentage } from '../../components/format';
import { formatExpenseAmount } from './expenseData';
import type { ExpenseResult, ExpenseCard } from './expenseTypes';
import type { DataQuery } from '../../api/types';

export function ExpenseMetrics({
  data,
  category,
  onCategory,
  period,
  onSource,
}: {
  data: ExpenseResult;
  category?: string;
  onCategory?: (key?: string) => void;
  period: string;
  onSource: (query: DataQuery, dataset: 'expense' | 'revenue_cost') => void;
}) {
  const cards: ExpenseCard[] = [...data.metrics, data.rate];
  return (
    <div className="expense-metrics" aria-label="费用指标卡">
      {cards.map((metric) => {
        const ratio = metric.key === 'expenseRatio';
        const source = ratio ? data.denominatorQuery : metric.sourceQuery;
        const share = metric.share == null ? null : Number(metric.share);
        const color = share != null && share < 0 ? '36,115,157' : '255,122,26';
        const backgroundColor = share
          ? `rgba(${color}, ${Math.min(0.38, 0.03 + Math.abs(share) * 0.005)})`
          : undefined;
        const explanation = metric.reasons.join('；') || metric.definition;
        return (
          <div className="expense-metric" key={metric.key} style={{ backgroundColor }}>
            {onCategory && !ratio && (
              <button
                className="expense-card-pick"
                aria-label={metric.key === 'expense' ? '查看费用总览' : '查看' + metric.label + '构成'}
                aria-pressed={metric.key === (category ?? 'expense')}
                onClick={() =>
                  onCategory(metric.key === 'expense' || metric.key === category ? undefined : metric.key)
                }
              />
            )}
            <div className="expense-card-title">
              <b>
                <i
                  style={{
                    backgroundColor: ratio
                      ? '#262626'
                      : metric.key === 'expense'
                        ? '#ff7919'
                        : `rgb(${color})`,
                  }}
                />
                {metric.label}
              </b>
              <span>{period}</span>
            </div>
            <div className="expense-card-number">
              <strong>
                {metric.value == null
                  ? '—'
                  : ratio
                    ? `${formatPercentage(metric.value)}%`
                    : formatExpenseAmount(metric.value)}
              </strong>
              {!ratio && metric.unit && (
                <span title={metric.currency ?? undefined}>
                  {metric.currency === 'CNY' ? metric.unit : `${metric.currency || ''} ${metric.unit}`}
                </span>
              )}
              {metric.share !== undefined && (
                <Tooltip title="该项费用 ÷ 同期期间费用合计。合计非正或数据不可比时不计算。">
                  <span className="expense-share">
                    占比 {metric.share == null ? '—' : formatPercentage(metric.share) + '%'}
                  </span>
                </Tooltip>
              )}
            </div>
            {ratio ? (
              <Tooltip title={explanation}>
                <div className="expense-rate-note">
                  {metric.status === 'READY'
                    ? '期间费用合计 ÷ 同期营业收入'
                    : metric.status === 'UNDEFINED'
                      ? '营业收入合计为零，费用率无法计算'
                      : metric.reasons[0] || '缺少可比收入'}
                </div>
              </Tooltip>
            ) : (
              ['previous-year', 'previous-period'].map((mode) => {
                const c = metric.comparisons?.[mode];
                const change = c?.change;
                const down = change?.startsWith('-');
                const moving = change != null && /[1-9]/.test(change);
                return (
                  <div key={mode} className="expense-change">
                    <span>{mode === 'previous-year' ? '同比' : '月环比'}</span>
                    <Tooltip
                      title={
                        c?.periodFrom
                          ? [
                              `${c.currentPeriodFrom} 至 ${c.currentPeriodTo} 对比 ${c.periodFrom} 至 ${c.periodTo}`,
                              c.reason,
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          : '缺少可比数据'
                      }
                    >
                      <span className={moving ? (down ? 'cost-change-down' : 'cost-change-up') : ''}>
                        {c?.status === 'READY' ? (
                          <>
                            {c.reason && <span style={{ color: '#ad5800' }}>⚠ </span>}
                            {moving && (down ? <ArrowDownOutlined /> : <ArrowUpOutlined />)}
                            {formatExpenseAmount(change)} /{' '}
                            {c.changeRate == null ? '基期为零' : `${formatPercentage(c.changeRate)}%`}
                          </>
                        ) : (
                          c?.reason || '缺少可比数据'
                        )}
                      </span>
                    </Tooltip>
                  </div>
                );
              })
            )}
            <div className="expense-card-footer">
              <Tooltip title={[explanation, metricHint(metric.key)].filter(Boolean).join(' ')}>
                <button type="button">
                  <QuestionCircleOutlined /> 指标口径
                </button>
              </Tooltip>
              {source && (
                <button
                  type="button"
                  aria-label={ratio ? '收入成本明细来源' : metric.label + '查看来源'}
                  onClick={() => onSource(source, ratio ? 'revenue_cost' : 'expense')}
                >
                  {ratio ? '查看收入来源' : '查看来源'} <RightOutlined />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
