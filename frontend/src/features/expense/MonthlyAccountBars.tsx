import { Tooltip } from 'antd';
import { formatPercentage } from '../../components/format';
import { formatExpenseAmount } from './expenseData';
import type { ExpenseRow } from './expenseTypes';

export function monthlyColumnLabel(dimension: string, single: boolean) {
  if (!single) return;
  if (dimension === 'projectName') return '游戏项目';
  if (dimension === 'expenseAccountLevel3') return '三级科目';
  if (dimension === 'departmentName' || dimension.startsWith('departmentLevel')) return '部门';
  if (dimension === 'counterpartyName') return '供应商／客商';
}
export function MonthlyAccountBars({
  label,
  rows,
  months,
  showAmount,
  onSource,
}: {
  label: string;
  rows: ExpenseRow[];
  months: string[];
  showAmount: boolean;
  onSource: (row: ExpenseRow) => void;
}) {
  const month = months[0];
  const items = rows
    .filter((r) => r.period === month)
    .map((row) => {
      const share = row.status === 'READY' ? row.share : null;
      return { row, share, n: share == null ? 0 : Number(share) };
    });
  const left = Math.min(0, ...items.map((i) => i.n));
  const right = Math.max(0, ...items.map((i) => i.n));
  const scale = 100 / (right - left || 1);
  const origin = -left * scale;
  const unit = rows[0].currency + ' · ' + rows[0].unit;
  return (
    <section className="expense-account-chart" aria-label={label + '月度构成'}>
      <div className="expense-account-head">
        <strong>{month}</strong>
        <div role="group" aria-label={label + '占比图例'}>
          <span>
            <i />
            正占比
          </span>
          <span>
            <i className="is-negative" />
            负占比
          </span>
        </div>
        <span className="small muted">{unit}　占比按当月专项净额计算，点击竖柱查看明细。</span>
      </div>
      <div className="expense-account-scroll" key={month}>
        <div
          className="expense-account-columns"
          style={{ minWidth: items.length * (showAmount ? 140 : 106) }}
        >
          {!items.length && <p className="muted">该月暂无明细</p>}
          {items.map(({ row, n, share }) => {
            const name = row.dimension ?? '未分类';
            const pct = share == null ? '占比不可用' : formatPercentage(share) + '%';
            const amount =
              row.status === 'READY' && row.value != null
                ? formatExpenseAmount(row.value) + ' ' + row.unit
                : '数据缺失';
            const tip = [month, name, pct, amount].join(' · ');
            return (
              <Tooltip key={JSON.stringify(row.dimension)} title={tip}>
                <button
                  className="expense-account-column"
                  type="button"
                  aria-label={tip}
                  onClick={() => onSource(row)}
                >
                  <span className="expense-account-track" aria-hidden="true">
                    <i style={{ bottom: origin + '%' }} />
                    {n !== 0 && (
                      <b
                        className={n < 0 ? 'is-negative' : ''}
                        style={{
                          bottom: origin + Math.min(0, n) * scale + '%',
                          height: Math.abs(n) * scale + '%',
                        }}
                      />
                    )}
                    <strong
                      style={
                        n < 0 ? { top: 100 - origin - n * scale + '%' } : { bottom: origin + n * scale + '%' }
                      }
                    >
                      {pct}
                    </strong>
                  </span>
                  <span className="expense-account-label">{name}</span>
                  {showAmount && <span>{amount}</span>}
                </button>
              </Tooltip>
            );
          })}
        </div>
      </div>
    </section>
  );
}
