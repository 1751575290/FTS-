import { useState } from 'react';
import { Button } from 'antd';
import { palette } from './expensePalette';
import { FinancialChart } from '../../components/FinancialChart';
import { formatPercentage as decimal } from '../../components/format';
import type { ExpenseRow } from './expenseTypes';

export function CompositionBars({
  rows,
  months,
  categoryOf,
  paired,
  totals,
  expenseRates,
  onTotal,
  title,
  share,
  percentageLabels,
  onSource,
}: {
  rows: ExpenseRow[];
  totals?: ExpenseRow[];
  expenseRates?: ReadonlyMap<string, string | null>;
  onTotal?: (row: ExpenseRow) => void;
  months: string[];
  paired?: { names: readonly string[]; stackOf: (r: ExpenseRow) => string };
  categoryOf?: (row: ExpenseRow) => string;
  title: string;
  share: boolean;
  percentageLabels?: boolean;
  onSource: (r: ExpenseRow) => void;
}) {
  const groups = new Map<string | null, Map<string, ExpenseRow>>();
  for (const row of rows) {
    if (!row.period) continue;
    const byMonth = groups.get(row.dimension) ?? new Map<string, ExpenseRow>();
    const bucket = paired ? paired.stackOf(row) + row.period : categoryOf ? categoryOf(row) : row.period;
    byMonth.set(bucket, row);
    groups.set(row.dimension, byMonth);
  }
  const [focus, setFocus] = useState<string[] | null>(null);
  const items = Array.from(groups, ([name, values], i) => ({
    name: name ?? '未分类',
    values,
    color: palette[i % palette.length],
  }));
  const byMonth = new Map(totals?.map((row) => [row.period, row]));
  const lineLabel = expenseRates ? '费用率（右轴）' : (totals?.[0]?.dimension ?? '费用') + '占比（右轴）';
  const lineValues = months.map((m) => (expenseRates ? expenseRates.get(m) : byMonth.get(m)?.share));
  const hasLine = lineValues.some((value) => value != null);
  const names = items.map((item) => item.name);
  if (hasLine) names.push(lineLabel);
  const selected = focus?.filter((n) => names.includes(n));
  const active = selected?.length ? selected : names;
  const visible = items.filter((item) => active.includes(item.name));
  const line = hasLine && active.includes(lineLabel);
  function select(name: string, multiple: boolean) {
    if (!multiple) return setFocus(active.length === 1 && active[0] === name ? null : [name]);
    const next = active.includes(name) ? active.filter((n) => n !== name) : [...active, name];
    setFocus(next.length && next.length < names.length ? next : null);
  }
  // Each monthly stack follows server order. A series represents a position within
  // that stack, so the category at that position may vary from month to month.
  const ordered = new Map<string, ExpenseRow[]>();
  const colors = new Map(visible.map((item) => [item.name, item.color]));
  if (paired)
    for (const row of rows) {
      if (!row.period || !colors.has(row.dimension ?? '未分类')) continue;
      const key = paired.stackOf(row) + row.period;
      const bucket = ordered.get(key) ?? [];
      bucket.push(row);
      ordered.set(key, bucket);
    }
  const seriesItems = (paired?.names ?? ['expense']).flatMap((stack) =>
    visible.map((item, rank) => ({ ...item, stack, rank })),
  );
  const getRow = (s: number, i: number) => {
    const item = seriesItems[s];
    if (!item) return undefined;
    return paired ? ordered.get(item.stack + months[i])?.[item.rank] : item.values.get(months[i]);
  };
  const bars = seriesItems.map(({ name, stack, color }, s) => ({
    name,
    type: 'bar',
    stack,
    ...(paired ? { barGap: '12%', barCategoryGap: '32%' } : {}),
    barMaxWidth: categoryOf ? 90 : 48,
    itemStyle: { color },
    label: percentageLabels
      ? {
          show: true,
          position: 'inside',
          fontSize: 11,
          formatter: ({ value }: { value: number }) =>
            value == null || Math.abs(value) < 5 ? '' : Number(value.toFixed(1)) + '%',
        }
      : undefined,
    labelLayout: { hideOverlap: true },
    data: months.map((_, i) => {
      const row = getRow(s, i);
      const value = share ? row?.share : row?.value;
      if (row?.status !== 'READY' || value == null) return null;
      const category = row.dimension ?? '未分类';
      return paired
        ? { value: Number(value), name: category, itemStyle: { color: colors.get(category) } }
        : Number(value);
    }),
  }));
  const series = line
    ? [
        ...bars,
        {
          name: lineLabel,
          type: 'line',
          yAxisIndex: 1,
          symbol: 'circle',
          symbolSize: 6,
          itemStyle: { color: '#222', borderColor: '#fff', borderWidth: 1.5 },
          lineStyle: { width: 2, color: '#222' },
          data: lineValues.map((v) => (v == null ? null : Number(v))),
        },
      ]
    : bars;

  const pct = (row: ExpenseRow) => (row.share == null ? '—' : decimal(row.share) + '%');
  const labelStyle = { color: '#868d96', fontSize: 12 };
  const unit = rows[0].unit;
  return (
    <>
      {paired && (
        <div className="small">
          <strong>左柱固定成本　右柱变动成本</strong>
          　两柱合计 100%，各科目占比均按当月固定与变动成本合计计算。混合与未分类成本另见月度构成。
        </div>
      )}
      <div className="small muted">
        {rows[0].currency} · {unit}
        {share && ' · 构成占比（%）'}　单击只看一项，再点恢复全部，Ctrl / ⌘ 多选。点击柱段查看明细。
        {expenseRates
          ? hasLine
            ? '费用率为当月四项期间费用合计 ÷ 当月营业收入。'
            : '当前范围暂无可计算的费用率。'
          : hasLine && '折线表示该类费用占当月四项费用合计的比例。'}
        {share &&
          (paired
            ? '负值保留符号，合计为零或金额缺失时占比留空。'
            : '柱段按本列构成占比展示，无法计算时留空。')}
      </div>
      <div className="expense-legend" role="group" aria-label="构成图例">
        <Button
          type="text"
          size="small"
          onClick={() => setFocus(null)}
          aria-pressed={active.length === names.length}
        >
          全部
        </Button>
        {names.map((name, i) => (
          <Button
            type="text"
            size="small"
            key={name}
            title={name}
            aria-label={'只看' + name}
            aria-pressed={active.includes(name)}
            onClick={(e) => select(name, e.ctrlKey || e.metaKey)}
          >
            <span style={{ backgroundColor: items[i]?.color ?? '#222' }} />
            <span className="expense-legend-name">{name}</span>
          </Button>
        ))}
      </div>
      <FinancialChart
        label={title + '柱状图'}
        onPoint={(s, i) => {
          const row = getRow(s, i);
          if (row) onSource(row);
          else if (s === visible.length && line) {
            const total = byMonth.get(months[i]);
            if (total) onTotal?.(total);
          }
        }}
        option={{
          grid: { top: 28, bottom: months.length > 14 ? 96 : 48, left: 85, right: line ? 76 : 25 },
          tooltip: {
            trigger: 'item',
            confine: true,
            renderMode: 'richText',
            formatter: ({ seriesIndex: s, dataIndex: i }: { seriesIndex: number; dataIndex: number }) => {
              const row = getRow(s, i);
              const total = byMonth.get(months[i]);
              return [
                paired
                  ? months[i] + ' · ' + seriesItems[s].stack
                  : categoryOf
                    ? rows[0].period + ' · ' + months[i]
                    : months[i],
                row &&
                  [row.dimension ?? '未分类', decimal(row.value) + ' ' + unit, '占比 ' + pct(row)].join('  '),
                expenseRates && '费用率  ' + (lineValues[i] == null ? '—' : decimal(lineValues[i]) + '%'),
                total &&
                  [
                    total.dimension + '合计',
                    decimal(total.value) + ' ' + unit,
                    '占四项费用 ' + pct(total),
                  ].join('  '),
              ]
                .filter(Boolean)
                .join('\n');
            },
          },
          xAxis: {
            type: 'category',
            data: months,
            axisTick: { show: false },
            axisLine: { lineStyle: { color: '#e4e7eb' } },
            axisLabel: { ...labelStyle, hideOverlap: true },
          },
          yAxis: [
            {
              type: 'value',
              splitLine: { lineStyle: { color: '#edf0f3', type: 'dashed' } },
              axisLabel: {
                ...labelStyle,
                formatter: (n: number) =>
                  share
                    ? n + '%'
                    : Math.abs(n) >= 10000
                      ? Number((n / 10000).toFixed(3)) + '万'
                      : n.toLocaleString('zh-CN'),
              },
            },
            ...(line
              ? [
                  {
                    type: 'value',
                    position: 'right',
                    splitLine: { show: false },
                    axisLabel: { ...labelStyle, formatter: '{value}%' },
                  },
                ]
              : []),
          ],
          dataZoom: months.length > 14 ? [{ type: 'slider', bottom: 20, height: 17, endValue: 11 }] : [],
          series,
        }}
      />
    </>
  );
}
