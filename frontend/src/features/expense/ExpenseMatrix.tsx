import { Tooltip } from 'antd';
import { formatPercentage } from '../../components/format';
import { formatExpenseAmount } from './expenseData';
import type { ExpenseRow } from './expenseTypes';

export function ExpenseMatrix({
  rows,
  months,
  categoryOf,
  expenseRates,
  title,
  share,
  onSource,
}: {
  rows: ExpenseRow[];
  months: string[];
  categoryOf?: (row: ExpenseRow) => string;
  expenseRates?: ReadonlyMap<string, string | null>;
  title: string;
  share: boolean;
  onSource: (row: ExpenseRow) => void;
}) {
  const accounts = new Map<string | null, Map<string, ExpenseRow>>();
  for (const row of rows) {
    if (!row.period) continue;
    const values = accounts.get(row.dimension) ?? new Map<string, ExpenseRow>();
    values.set(categoryOf ? categoryOf(row) : row.period, row);
    accounts.set(row.dimension, values);
  }
  const singleYear = !categoryOf && months[0]?.slice(0, 4) === months.at(-1)?.slice(0, 4);
  return (
    <>
      <div className="expense-matrix-key small muted">
        {rows[0].currency} · {rows[0].unit}
        {share && ' · 构成占比（%）'}
        　颜色越深，占本列合计的比例绝对值越大　
        <span>橙色为正</span>　<span>蓝色为负</span>　— 无数据　点击数字查看明细
      </div>
      <div className="expense-matrix">
        <table aria-label={categoryOf || title.endsWith('月度构成') ? title : title + '月度构成'}>
          <thead>
            <tr>
              <th scope="col">
                {singleYear ? months[0]?.slice(0, 4) + '年 · ' : ''}
                {rows[0] && title === '四项期间费用月度构成' ? '费用类别' : '二级科目'}
              </th>
              {months.map((m) => (
                <th key={m} scope="col">
                  {singleYear ? m.slice(5) + '月' : m}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from(accounts, ([account, values]) => (
              <tr key={JSON.stringify(account)}>
                <th scope="row">{account ?? '未分类'}</th>
                {months.map((m) => {
                  const row = values.get(m);
                  if (!row || row.status !== 'READY' || row.value == null)
                    return <td key={m}>{row ? '待确认' : '—'}</td>;
                  const amount = formatExpenseAmount(row.value);
                  const pct = row.share == null ? '占比不可用' : formatPercentage(row.share) + '%';
                  const tip = [
                    categoryOf ? m : '',
                    account ?? '未分类',
                    row.period,
                    amount + ' ' + row.unit,
                    pct,
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  const v = Number(row.share);
                  const backgroundColor = v
                    ? 'rgba(' +
                      (v < 0 ? '71,147,214' : '255,135,32') +
                      ',' +
                      (0.035 + 0.62 * Math.sqrt(Math.min(1, Math.abs(v) / 100))) +
                      ')'
                    : undefined;
                  return (
                    <td key={m}>
                      <Tooltip title={tip}>
                        <button
                          type="button"
                          aria-label={tip}
                          style={{ backgroundColor }}
                          onClick={() => onSource(row)}
                        >
                          {share ? pct : amount}
                        </button>
                      </Tooltip>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          {expenseRates && (
            <tfoot>
              <tr>
                <th scope="row" title="当月四项期间费用合计 ÷ 当月营业收入">
                  费用率
                </th>
                {months.map((m) => {
                  const value = expenseRates.get(m);
                  return <td key={m}>{value == null ? '—' : formatPercentage(value) + '%'}</td>;
                })}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </>
  );
}
