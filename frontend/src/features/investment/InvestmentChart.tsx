import { assetHint, components } from '../AccountGuide';
import { chartFontSize } from '../../styles/chartTheme';
import { FinancialChart } from '../../components/FinancialChart';
import { amount, topics, type Point, type Portfolio, type Topic } from './investmentData';
import { Empty } from 'antd';
import type { EChartsCoreOption } from 'echarts/core';

const palette = ['#eb7926', '#377983', '#525f7a', '#ca9747', '#996e93', '#7096be', '#839755', '#bc6552'];
type Hit = { seriesIndex: number; dataIndex: number };
export function InvestmentChart({
  group: g,
  topic,
  pct,
  rows,
  open,
}: {
  group: Portfolio;
  topic: Topic;
  pct: boolean;
  rows: Point[];
  open: (row: Point, inner?: boolean) => void;
}) {
  const mix = topic === 'mix',
    loss = topic === 'losses',
    profit = topic === 'profits';
  const concentration = !mix && !loss && !profit;
  const seriesRows = mix ? [g.accounts, g.assets] : [rows, ...components.map(() => rows)];
  const ratio = pct && !mix;
  const value = (p: Point) => (ratio ? p.share : p.value);
  const name = (p: Point) => p.label || p.id || '未分类';
  const hasShare = rows.some((p) => p.share != null);
  const hasAmounts = rows.some(
    (p) => value(p) != null || (profit && !pct && components.some(([key]) => p[key] != null)),
  );
  if (!hasAmounts || (mix && !hasShare))
    return (
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={
          rows.length && (ratio || mix) ? '当前口径无法计算占比，请查看下方金额明细' : '暂无已披露的金额'
        }
      />
    );
  const legend = (p: Point) => (pct ? amount(p.share, true) : amount(p.value));
  const tooltip = {
    trigger: 'item',
    confine: true,
    renderMode: 'richText',
    formatter: ({ seriesIndex: s, dataIndex: i }: Hit) => {
      const p = seriesRows[s][i];
      return [
        (mix && s === 1 ? (p.account || '未分类') + ' / ' : '') +
          name(p) +
          (p.company ? ' · ' + p.company : ''),
        (profit ? '年度利润影响  ' : '') + amount(p.value) + ' ' + g.unit + '   ' + amount(p.share, true),
        ...(profit ? components.map(([key, label]) => label + '  ' + amount(p[key])) : []),
        p.cumulative != null ? '累计 ' + amount(p.cumulative, true) : '',
      ]
        .filter(Boolean)
        .join('\n');
    },
  };
  const moneyAxis = {
    type: 'value',
    name: ratio ? '占比 (%)' : g.unit,
    axisLabel: { formatter: (n: number) => (ratio ? n + '%' : n.toLocaleString('zh-CN')) },
    splitLine: { lineStyle: { color: '#eee' } },
  };
  const bars = {
    type: 'bar',
    barMaxWidth: 42,
    data: rows.map((p) =>
      value(p) == null
        ? null
        : {
            value: Number(value(p)),
            itemStyle: { color: loss || Number(p.value) < 0 ? '#c63846' : '#f48029' },
          },
    ),
  };
  const categories = {
    type: 'category',
    data: rows.map((p) => (profit ? [name(p), assetHint(p.account)].filter(Boolean).join('\n') : name(p))),
    axisLabel: {
      width: loss ? 175 : profit ? 135 : 95,
      overflow: 'truncate',
      interval: 0,
      rotate: loss || rows.length < 6 ? 0 : 30,
    },
  };
  const option: EChartsCoreOption = mix
    ? {
        tooltip,
        series: seriesRows.map((points, i) => ({
          type: 'pie',
          radius: i ? ['51%', '73%'] : ['0%', '47%'],
          center: ['50%', '50%'],
          stillShowZeroSum: false,
          minShowLabelAngle: i ? 2 : 13,
          avoidLabelOverlap: true,
          labelLayout: { hideOverlap: true },
          label: {
            position: i ? 'outside' : 'inside',
            fontSize: chartFontSize,
            lineHeight: 18,
            color: i ? '#354355' : '#192535',
            opacity: 1,
            ...(!i && { backgroundColor: 'rgba(255,255,255,0.92)', borderRadius: 3, padding: [2, 5] }),
            formatter: ({ dataIndex: j }: Hit) => name(points[j]) + '\n' + legend(points[j]),
          },
          data: points.map((p, j) => ({
            name: name(p),
            value: p.value == null ? null : Number(p.value),
            itemStyle: {
              color: palette[(i ? g.accounts.findIndex((a) => a.account === p.account) : j) % palette.length],
              opacity: i ? 0.65 + (j % 3) * 0.14 : 1,
              borderColor: '#fff',
              borderWidth: 2,
            },
          })),
        })),
      }
    : {
        tooltip,
        grid: {
          left: loss ? 190 : 95,
          right: concentration ? 75 : 45,
          top: 52,
          bottom: loss ? 40 : rows.length > 10 ? 120 : 80,
        },
        xAxis: loss ? moneyAxis : categories,
        yAxis: loss
          ? { ...categories, inverse: true }
          : concentration
            ? [
                moneyAxis,
                {
                  type: 'value',
                  name: '累计占比',
                  min: 0,
                  max: 100,
                  axisLabel: { formatter: '{value}%' },
                  splitLine: { show: false },
                },
              ]
            : moneyAxis,
        dataZoom:
          !loss && rows.length > 10
            ? [{ type: 'slider', startValue: 0, endValue: 9, height: 20, bottom: 10, filterMode: 'filter' }]
            : [],
        legend: concentration || (profit && !pct) ? { top: 0, type: 'scroll' } : undefined,
        series: concentration
          ? [
              {
                ...bars,
                name: ratio ? '项目占比' : topic === 'holdings' ? '所持股权价值' : '账面价值',
                itemStyle: { color: '#f48029' },
              },
              {
                name: '累计占比',
                type: 'line',
                yAxisIndex: 1,
                itemStyle: { color: '#254e65' },
                symbolSize: 6,
                data: rows.map((p) => (p.cumulative == null ? null : Number(p.cumulative))),
              },
            ]
          : profit && !pct
            ? [
                {
                  ...bars,
                  name: '年度利润影响',
                  itemStyle: { color: '#f48029' },
                  data: rows.map((p) => (p.value == null ? null : { value: Number(p.value) })),
                },
                ...components.map(([key, label, color]) => ({
                  type: 'bar',
                  barMaxWidth: 32,
                  name: label,
                  itemStyle: { color },
                  data: rows.map((p) => (p[key] == null ? null : Number(p[key]))),
                })),
              ]
            : [bars],
      };
  return (
    <FinancialChart
      option={option}
      label={topics[topic]}
      height={loss ? Math.max(240, rows.length * 38 + 85) : 410}
      onPoint={(s, i) => open(seriesRows[s][i], mix && s === 0)}
    />
  );
}
