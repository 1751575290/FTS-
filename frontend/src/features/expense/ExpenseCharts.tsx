import { plotTheme } from '../../styles/chartTheme';
import { useLayoutEffect, useRef, useState } from 'react';
import { Alert, Button, Pagination } from 'antd';
import { Bar, Column, DualAxes } from '@ant-design/plots';
import dayjs from 'dayjs';
import { ExpenseMatrix } from './ExpenseMatrix';
import { monthlyColumnLabel, MonthlyAccountBars } from './MonthlyAccountBars';
import { CompositionBars } from './CompositionBars';
import { ExpenseTreemap } from './ExpenseTreemap';
import { EmptyState } from '../../components/States';
import { formatPercentage } from '../../components/format';
import { expenseGroup, formatExpenseAmount } from './expenseData';
import type { ExpenseResult, ExpenseRow, ExpenseSection } from './expenseTypes';

import { palette } from './expensePalette';
export function overviewMonths(section: ExpenseSection) {
  const { periodFrom, periodTo } = section.query;
  if (!periodFrom || !periodTo)
    return [...new Set(section.monthly.map((row) => row.period).filter((m) => m != null))].sort();
  const first = dayjs(periodFrom);
  return Array.from({ length: dayjs(periodTo).diff(first, 'month') + 1 }, (_, i) =>
    first.add(i, 'month').format('YYYY-MM'),
  );
}

function ratePoints(series: ExpenseResult['rateSeries'], key: string) {
  let segment = 0;
  return series
    .filter((row) => expenseGroup(row) === key && row.value != null)
    .sort((a, b) => a.dimension.localeCompare(b.dimension))
    .map((row, i, rows) => {
      if (i && dayjs(row.dimension).diff(dayjs(rows[i - 1].dimension), 'month') !== 1) segment++;
      return { period: row.dimension, rate: Number(row.value), rawRate: row.value, segment: String(segment) };
    });
}

function amountTick(value: number) {
  const v = Number(value);
  const unit = Math.abs(v) >= 1e8 ? 1e8 : Math.abs(v) >= 1e4 ? 1e4 : 1;
  return (
    (v / unit).toLocaleString('zh-CN', { maximumFractionDigits: 4 }) +
    (unit === 1e8 ? '亿' : unit === 1e4 ? '万' : '')
  );
}

export function ExpenseCharts({
  categoryTotals,
  onTotal,
  compositionBars,
  singleMonth,
  percentageLabels = true,
  lineLabel = '费用率',
  section,
  rateSeries,
  kind,
  compare,
  showValues,
  onSource,
}: {
  categoryTotals?: ExpenseRow[];
  onTotal?: (row: ExpenseRow) => void;
  lineLabel?: string;
  compositionBars?: boolean;
  singleMonth?: boolean;
  percentageLabels?: boolean;
  section: ExpenseSection;
  rateSeries: ExpenseResult['rateSeries'];
  kind: 'overview' | 'monthly' | 'bar' | 'composition';
  compare?: string;
  showValues: boolean;
  onSource: (row: ExpenseRow, previous?: string) => void;
}) {
  const source = useRef(onSource);
  const [pages, setPages] = useState<Record<string, number>>({});
  const [hidden, setHidden] = useState<Record<string, string[]>>({});
  useLayoutEffect(() => {
    source.current = onSource;
  }, [onSource]);
  const rows = kind === 'bar' ? section.rows : section.monthly;
  const keys = [...new Set(rows.map(expenseGroup))];
  if (!keys.length) return <EmptyState description="当前筛选范围没有记录；可调整月份、公司或专项" />;
  return (
    <>
      {keys.map((key) => {
        const allRows = rows.filter((row) => expenseGroup(row) === key);
        const columnLabel =
          kind === 'monthly' &&
          monthlyColumnLabel(section.dimension, !!singleMonth || overviewMonths(section).length === 1);
        if (columnLabel)
          return (
            <MonthlyAccountBars
              label={columnLabel}
              key={key}
              rows={allRows}
              months={overviewMonths(section)}
              showAmount={section.dimension === 'projectName' || showValues}
              onSource={onSource}
            />
          );
        if (kind === 'monthly' && section.id === 'special' && overviewMonths(section).length > 1)
          return (
            <CompositionBars
              key={key}
              title={section.title}
              rows={allRows}
              months={overviewMonths(section)}
              share
              percentageLabels={percentageLabels}
              onSource={onSource}
            />
          );
        if (kind === 'composition' && compositionBars && singleMonth)
          return (
            <ExpenseTreemap
              key={key}
              rows={allRows}
              title={section.title}
              share={showValues}
              total={categoryTotals?.find((row) => expenseGroup(row) === key)}
              onSource={onSource}
            />
          );
        const Composition = compositionBars ? CompositionBars : ExpenseMatrix;
        if (kind === 'composition')
          return (
            <Composition
              key={key}
              title={section.dimension === 'accountLevel1' ? '四项期间费用月度构成' : section.title}
              months={overviewMonths(section)}
              expenseRates={
                section.dimension === 'accountLevel1'
                  ? new Map(
                      rateSeries.filter((r) => expenseGroup(r) === key).map((r) => [r.dimension, r.value]),
                    )
                  : undefined
              }
              onTotal={onTotal}
              totals={categoryTotals?.filter((row) => expenseGroup(row) === key)}
              rows={allRows}
              share={showValues}
              onSource={onSource}
            />
          );
        const page = Math.min(pages[key] || 1, Math.max(1, Math.ceil(allRows.length / 30)));
        const selected = kind === 'bar' ? allRows.slice((page - 1) * 30, page * 30) : allRows;
        const usable = selected.filter((row) => row.status === 'READY' && row.value != null);
        const label = `${selected[0].currency} · ${selected[0].unit}`;
        const normalized =
          kind === 'monthly' &&
          usable.length === selected.length &&
          usable.every((row) => row.shareStatus === 'READY' && row.share != null);
        const points = usable.map((row) => ({
          category: row.dimension ?? '未填写／未分类',
          period: row.period,
          value: Number(normalized ? row.share : row.value),
          row,
          series: '本期',
        }));
        const categories = [...new Set(points.map((point) => point.category))];
        const rates = kind === 'overview' ? ratePoints(rateSeries, key) : [];
        const legendKey = JSON.stringify([key, section.id, categories, lineLabel]);
        const muted = hidden[legendKey] ?? [];
        const legendItems = categories.map((name, i) => ({ name, color: palette[i % palette.length] }));
        if (rates.length) legendItems.push({ name: lineLabel + '（右轴）', color: '#222' });
        const rateMark = {
          data: muted.includes(lineLabel + '（右轴）') ? [] : rates,
          yField: 'rate',
          scale: { y: { key: 'expenseRate', independent: false, nice: true } },
          axis: {
            y: {
              position: 'right' as const,
              title: lineLabel,
              grid: false,
              labelFormatter: (v: number) => `${Number(Number(v).toFixed(2))}%`,
            },
          },
        };
        const segmentColor = (d: { category: string }) =>
          palette[categories.indexOf(d.category) % palette.length];
        const bars = selected.flatMap((row) => [
          ...(row.status === 'READY' && row.value != null
            ? [
                {
                  category: row.dimension ?? '未填写／未分类',
                  value: Number(row.value),
                  row,
                  series: '本期',
                  previous: undefined,
                },
              ]
            : []),
          ...(compare && row.comparisons?.[compare]?.value != null
            ? [
                {
                  category: row.dimension ?? '未填写／未分类',
                  value: Number(row.comparisons[compare].value),
                  row,
                  series: compare === 'previous-year' ? '上年同期' : '上月同期',
                  previous: compare,
                },
              ]
            : []),
        ]);
        const axis = {
          x: { labelAutoHide: false, labelAutoRotate: false, labelAutoEllipsis: false, line: true },
          y: {
            line: true,
            labelFormatter: (value: number) =>
              normalized ? `${value}%` : formatExpenseAmount(String(value)),
          },
        };
        const onReady = ({
          chart,
        }: {
          chart: {
            on: (
              name: string,
              callback: (e: { data?: { data?: { row?: ExpenseRow; previous?: string } } }) => void,
            ) => void;
          };
        }) =>
          chart.on('element:click', (event) => {
            const p = event.data?.data;
            if (p?.row) source.current(p.row, p.previous);
          });
        return (
          <section key={key} aria-label={`${section.title} · ${label}`} className="expense-chart-group">
            {kind === 'bar' && allRows.length > 30 && (
              <Pagination
                size="small"
                current={page}
                pageSize={30}
                total={allRows.length}
                showSizeChanger={false}
                showTotal={(total) => `共 ${total} 组，图表每页30组；导出仍为全部筛选明细`}
                onChange={(value) => setPages({ ...pages, [key]: value })}
              />
            )}
            <div className="small muted">
              {label}
              {kind === 'overview' &&
                points.some((p) => p.value < 0) &&
                '　零轴下方表示该类费用当月净额为负，点击色块可查看明细。'}
              {lineLabel !== '费用率' && '　占比按当月四项期间费用合计计算'}
              {normalized ? ' · 月度构成占比' : ''}
            </div>
            {kind === 'monthly' && !normalized && (
              <div className="small muted">含负值、零合计或缺失数据，按实际金额展示，不强制归一为100%。</div>
            )}
            {selected.some((row) => row.status === 'PENDING') && (
              <Alert type="info" title="部分金额缺失，图中只绘制已就绪数据；请在分析明细中核对。" />
            )}
            {kind === 'overview' && legendItems.length > 0 && (
              <div className="expense-legend" role="group" aria-label="费用图例">
                {legendItems.map(({ name, color }) => (
                  <Button
                    type="text"
                    size="small"
                    key={name}
                    aria-pressed={!muted.includes(name)}
                    onClick={() =>
                      setHidden({
                        ...hidden,
                        [legendKey]: muted.includes(name)
                          ? muted.filter((item) => item !== name)
                          : [...muted, name],
                      })
                    }
                  >
                    <span style={{ backgroundColor: color }} />
                    {name}
                  </Button>
                ))}
              </div>
            )}
            <div role="img" aria-label={`${section.title}图表，明细表提供精确数值与键盘下钻`}>
              {kind === 'overview' ? (
                <DualAxes
                  theme={plotTheme}
                  xField="period"
                  height={350}
                  animate={false}
                  paddingLeft={85}
                  paddingRight={80}
                  paddingBottom={45}
                  scale={{ x: { domain: overviewMonths(section), paddingInner: 0.35 } }}
                  legend={false}
                  children={[
                    {
                      type: 'interval',
                      data: points.filter((point) => !muted.includes(point.category)),
                      yField: 'value',
                      colorField: 'category',
                      encode: { x: 'period', y: 'value', color: 'category' },
                      transform: [{ type: 'stackY' }],
                      style: { fill: segmentColor, maxWidth: 48, fillOpacity: 1 },
                      scale: {
                        color: {
                          domain: categories,
                          range: palette,
                          independent: true,
                        },
                      },
                      legend: false,
                      labels: showValues
                        ? [
                            {
                              text: (d: { row: ExpenseRow }) => formatExpenseAmount(d.row.value),
                              style: { fill: '#171717', stroke: '#fff', lineWidth: 3 },
                              transform: [{ type: 'overlapHide' }],
                            },
                          ]
                        : [],
                      axis: {
                        y: {
                          title: `费用金额（${selected[0].unit}）`,
                          labelFormatter: amountTick,
                        },
                      },
                      // stackY turns the y channel into a running total. Use the source row for each segment.
                      tooltip: {
                        items: [
                          (d: { category: string; row: ExpenseRow }) => ({
                            name: d.category,
                            color: segmentColor(d),
                            value:
                              `${formatExpenseAmount(d.row.value)} ${d.row.unit}` +
                              (lineLabel === '费用率'
                                ? ' · 占比 ' +
                                  (d.row.share == null ? '—' : formatPercentage(d.row.share) + '%')
                                : ''),
                          }),
                        ],
                      },
                    },
                    {
                      type: 'line',
                      ...rateMark,
                      encode: { x: 'period', y: 'rate', series: 'segment' },
                      legend: false,
                      style: { stroke: '#222', lineWidth: 2 },
                      tooltip: {
                        items: [
                          (d: { rawRate: string }) => ({
                            name: lineLabel,
                            color: '#222',
                            value: `${formatPercentage(d.rawRate)}%`,
                          }),
                        ],
                      },
                    },
                    {
                      type: 'point',
                      ...rateMark,
                      style: { r: 3.5, fill: '#222', stroke: '#fff', lineWidth: 1.5 },
                      legend: false,
                      tooltip: false,
                    },
                  ]}
                  onReady={onReady}
                />
              ) : kind === 'monthly' ? (
                <Column
                  theme={plotTheme}
                  data={points}
                  xField="period"
                  yField="value"
                  colorField="category"
                  stack
                  height={340}
                  animate={false}
                  paddingLeft={75}
                  paddingBottom={85}
                  scale={{
                    color: { range: palette },
                    x: { domain: [...new Set(points.map((p) => p.period))].sort() },
                  }}
                  axis={axis}
                  legend={{ color: { position: 'bottom' } }}
                  label={
                    showValues
                      ? {
                          text: (d: { row: ExpenseRow }) =>
                            normalized
                              ? `${formatPercentage(d.row.share)}%`
                              : formatExpenseAmount(d.row.value),
                          position: 'inside',
                          transform: [{ type: 'overlapHide' }],
                        }
                      : false
                  }
                  onReady={onReady}
                  tooltip={{
                    items: [
                      (d: { row: ExpenseRow }) => ({
                        name: d.row.dimension ?? '未填写',
                        value: `${formatExpenseAmount(d.row.value)} ${d.row.unit} · ${formatPercentage(d.row.share)}%`,
                      }),
                    ],
                  }}
                />
              ) : (
                <Bar
                  theme={plotTheme}
                  data={bars}
                  xField="category"
                  yField="value"
                  colorField="series"
                  group={!!compare}
                  height={Math.max(330, bars.length * 32 + 100)}
                  paddingLeft={200}
                  paddingRight={115}
                  paddingBottom={85}
                  animate={false}
                  scale={{ color: { range: [palette[0], palette[3]] } }}
                  axis={{
                    x: {
                      labelAutoEllipsis: false,
                      labelAutoHide: false,
                      labelWordWrap: true,
                      labelWordWrapWidth: 175,
                    },
                    y: { line: true, labelFormatter: (v: number) => formatExpenseAmount(String(v)) },
                  }}
                  legend={{ color: { position: 'bottom' } }}
                  label={
                    showValues
                      ? {
                          text: (d: { value: number }) => formatExpenseAmount(String(d.value)),
                          position: (d: { value: number }) => (d.value < 0 ? 'left' : 'right'),
                          style: {
                            fill: '#333',
                            textAlign: (d: { value: number }) => (d.value < 0 ? 'end' : 'start'),
                            dx: (d: { value: number }) => (d.value < 0 ? -8 : 8),
                          },
                          transform: [{ type: 'overlapHide' }],
                        }
                      : false
                  }
                  tooltip={{ items: [{ channel: 'y', name: '金额' }] }}
                  onReady={onReady}
                />
              )}
            </div>
          </section>
        );
      })}
    </>
  );
}
