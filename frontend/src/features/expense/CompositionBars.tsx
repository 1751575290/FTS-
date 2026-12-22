import { FinancialChart } from '../../components/FinancialChart';
import { formatPercentage as decimal } from '../../components/format';
import type { ExpenseRow } from './expenseTypes';

export function CompositionBars({
  rows,
  months,
  title,
  share,
  onSource,
}: {
  rows: ExpenseRow[];
  months: string[];
  title: string;
  share: boolean;
  onSource: (r: ExpenseRow) => void;
}) {
  const groups = new Map<string | null, Map<string, ExpenseRow>>();
  for (const row of rows) {
    if (!row.period) continue;
    const byMonth = groups.get(row.dimension) ?? new Map<string, ExpenseRow>();
    byMonth.set(row.period, row);
    groups.set(row.dimension, byMonth);
  }
  const entries = Array.from(groups);
  const unit = share ? '%' : rows[0].unit;
  const series = entries.map(([name, values], index) => ({
    name: name ?? '未分类',
    type: 'bar',
    stack: 'expense',
    barMaxWidth: 52,
    itemStyle: {
      color:
        'hsl(' +
        ((26 + index * 137.5) % 360) +
        ', ' +
        (index % 2 ? 40 : 55) +
        '%, ' +
        (index % 3 === 0 ? 50 : 62) +
        '%)',
    },
    data: months.map((month) => {
      const row = values.get(month);
      const value = share ? row?.share : row?.value;
      return row?.status === 'READY' && value != null ? Number(value) : null;
    }),
  }));
  const rowAt = (s: number, i: number) => entries[s][1].get(months[i]);
  return (
    <>
      <div className="small muted">
        {rows[0].currency} · {unit}　点击图例筛选科目，点击柱段查看明细。
        {share ? '占比按当月该类费用合计计算，无法计算的占比留空。' : '负数显示在零轴下方。'}
      </div>
      <FinancialChart
        label={title + '柱状图'}
        onPoint={(s, i) => {
          const r = rowAt(s, i);
          if (r) onSource(r);
        }}
        option={{
          grid: { top: 28, bottom: months.length > 14 ? 100 : 64, left: 85, right: 24 },
          legend: { type: 'scroll', bottom: 6, itemWidth: 12, itemHeight: 9, textStyle: { fontSize: 12 } },
          tooltip: {
            trigger: 'item',
            confine: true,
            renderMode: 'richText',
            formatter: ({ seriesIndex, dataIndex }: { seriesIndex: number; dataIndex: number }) => {
              const row = rowAt(seriesIndex, dataIndex);
              return row
                ? [
                    row.period,
                    row.dimension ?? '未分类',
                    decimal(row.value) + ' ' + row.unit,
                    row.share == null ? '占比不可用' : decimal(row.share) + '%',
                  ].join('  ')
                : '';
            },
          },
          xAxis: { type: 'category', data: months, axisLabel: { hideOverlap: true } },
          yAxis: {
            type: 'value',
            axisLabel: { formatter: (n: number) => (share ? n + '%' : n.toLocaleString('zh-CN')) },
          },
          dataZoom: months.length > 14 ? [{ type: 'slider', bottom: 42, height: 17, endValue: 11 }] : [],
          series,
        }}
      />
    </>
  );
}
