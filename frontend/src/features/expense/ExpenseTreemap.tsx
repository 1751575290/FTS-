import { FinancialChart } from '../../components/FinancialChart';
import { formatPercentage } from '../../components/format';
import { formatExpenseAmount } from './expenseData';
import type { ExpenseRow } from './expenseTypes';

import { palette } from './expensePalette';

const ink = '#171717';
const swatches = [
  [palette[0], ink],
  [palette[1], '#fff'],
  [palette[2], ink],
  [palette[3], ink],
  [palette[4], '#fff'],
  [palette[7], ink],
  ['#566b7c', '#fff'],
  ['#e5a36b', ink],
  [palette[5], ink],
  ['#94521d', '#fff'],
  ['#b1bfc9', ink],
  ['#70665e', '#fff'],
];
const percent = (row: ExpenseRow) => (row.share == null ? '—' : formatPercentage(row.share) + '%');

export function ExpenseTreemap({
  rows,
  categoryOf,
  title,
  share,
  total,
  onSource,
}: {
  rows: ExpenseRow[];
  categoryOf?: (row: ExpenseRow) => string;
  title: string;
  share: boolean;
  total?: ExpenseRow;
  onSource: (row: ExpenseRow) => void;
}) {
  const { period, currency, unit } = rows[0];
  // Assign contrasting fills to the largest tiles without changing source or list order.
  const weights = rows.map((row) => (row.status === 'READY' && row.value != null ? Number(row.value) : 0));
  const fills = new Map(
    weights
      .map((value, index) => ({ value, index }))
      .filter((d) => d.value > 0)
      .sort((a, b) => b.value - a.value)
      .map(({ index }, rank) => [index, swatches[rank % swatches.length]]),
  );
  const items = rows.map((row, index) => {
    const ready = row.status === 'READY' && row.value != null;
    const amount = ready ? formatExpenseAmount(row.value) + ' ' + unit : '—';
    const name = [categoryOf?.(row), row.dimension ?? '未分类'].filter(Boolean).join(' · ');
    const value = weights[index];
    const [color, textColor] = fills.get(index) ?? [value < 0 ? '#b23b38' : '#adb4bd', '#fff'];
    return { row, index, name, value, amount, color, textColor, pct: percent(row) };
  });
  const largest = Math.max(...items.map((item) => Math.abs(item.value)));
  const data = items
    .filter((item) => item.value !== 0)
    .map(({ index, name, value, amount, color, textColor, pct }) => ({
      index,
      name,
      value: Math.abs(value),
      itemStyle: { color },
      label: {
        color: textColor,
        rich: { amount: { color: textColor, fontSize: 17, fontWeight: 600, lineHeight: 29 } },
        show: Math.abs(value) >= largest * 0.015,
        formatter: () =>
          [name, Math.abs(value) >= largest * 0.07 && '{amount|' + amount + '}', share ? pct : '']
            .filter(Boolean)
            .join('\n'),
      },
    }));
  return (
    <>
      <div className="expense-tree-caption">
        <strong>
          {period}　{currency} · {unit}
        </strong>
        {total && (
          <span>
            {total.dimension}合计{' '}
            <b>
              {formatExpenseAmount(total.value)} {unit}
            </b>
            　占四项费用 {percent(total)}
          </span>
        )}
        <span>
          面积按金额绝对值分配，点击方块或科目查看明细。
          {items.some((i) => i.value < 0) && '红色为负数，占比保留原符号。'}
        </span>
      </div>
      <div className="expense-tree">
        {data.length ? (
          <FinancialChart
            label={title + '构成图'}
            height={395}
            onPoint={(_s, _i, datum) => {
              if (
                datum &&
                typeof datum === 'object' &&
                'index' in datum &&
                typeof datum.index === 'number' &&
                rows[datum.index]
              )
                onSource(rows[datum.index]);
            }}
            option={{
              tooltip: {
                confine: true,
                renderMode: 'richText',
                formatter: ({ data }: { data?: { index: number } }) => {
                  const item = data && items[data.index];
                  return item
                    ? [item.name, item.amount, (categoryOf ? '类内占比 ' : '占比 ') + item.pct].join('\n')
                    : '';
                },
              },
              series: [
                {
                  type: 'treemap',
                  top: 0,
                  bottom: 0,
                  left: 0,
                  right: 0,
                  roam: false,
                  nodeClick: false,
                  breadcrumb: { show: false },
                  visibleMin: 1,
                  itemStyle: { borderColor: '#fff', borderWidth: 1, gapWidth: 2, borderRadius: 4 },
                  label: {
                    show: true,
                    position: 'insideTopLeft',
                    padding: 8,
                    fontSize: 13,
                    lineHeight: 23,
                    overflow: 'truncate',
                  },
                  labelLayout: { hideOverlap: true },
                  data,
                },
              ],
            }}
          />
        ) : (
          <div className="muted">当月没有可绘制的非零金额</div>
        )}
        <div className="expense-tree-list">
          <aside className="expense-tree-strip" aria-hidden="true">
            {data.map((item) => (
              <span key={item.index} style={{ flex: item.value, backgroundColor: item.itemStyle.color }} />
            ))}
          </aside>
          <div>
            <strong>二级科目</strong>
            <span>金额（{unit}）</span>
            {share && <span>{categoryOf ? '类内占比' : '占比'}</span>}
          </div>
          {items.map((item) => (
            <button
              type="button"
              key={item.index}
              onClick={() => onSource(item.row)}
              aria-label={[item.name, item.amount, item.pct].join(' ')}
              title={item.name}
            >
              <span>
                <i style={{ background: item.color }} />
                {item.name}
              </span>
              <b>{item.row.status === 'READY' ? formatExpenseAmount(item.row.value) : '—'}</b>
              {share && <span>{item.pct}</span>}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
