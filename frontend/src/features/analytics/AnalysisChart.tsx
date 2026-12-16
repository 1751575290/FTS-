import { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, AriaComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import type { AnalysisRecord } from './analyticsTypes';
import { formatDecimal } from '../../components/format';
import { EmptyState } from '../../components/States';
echarts.use([BarChart, LineChart, GridComponent, TooltipComponent, AriaComponent, SVGRenderer]);
function ChartGroup({
  rows,
  label,
  trend,
  onSelect,
}: {
  rows: AnalysisRecord[];
  label: string;
  trend: boolean;
  onSelect: (row: AnalysisRecord) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!root.current || !root.current.clientWidth) return;
    const chart = echarts.init(root.current, undefined, { renderer: 'svg' });
    chart.setOption({
      aria: { enabled: true },
      animation: false,
      color: ['#637ec1'],
      grid: { top: 20, left: 80, right: 25, bottom: 70 },
      tooltip: {
        trigger: 'item',
        renderMode: 'richText',
        formatter: (params: { dataIndex: number }) => {
          const row = rows[params.dataIndex];
          return `${row.dimension ?? '空值'}\n${formatDecimal(row.value)} ${row.currency || ''} ${row.unit || ''}`;
        },
      },
      xAxis: {
        type: 'category',
        data: rows.map((row) => row.dimension ?? '空值'),
        axisLabel: { rotate: rows.length > 6 ? 30 : 0, width: 110, overflow: 'truncate' },
      },
      yAxis: {
        type: 'value',
        axisLabel: { formatter: (value: number) => value.toLocaleString('zh-CN', { notation: 'compact' }) },
        splitLine: { lineStyle: { color: '#edf0f4' } },
      },
      series: [{ type: trend ? 'line' : 'bar', data: rows.map((row) => row.value), barMaxWidth: 48 }],
    });
    chart.on('click', (params) => {
      if (typeof params.dataIndex === 'number') onSelect(rows[params.dataIndex]);
    });
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(root.current);
    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [rows, trend, onSelect]);
  return (
    <div className="analysis-chart-group">
      <h3>{label}</h3>
      <div
        ref={root}
        role="img"
        aria-label={`${label}，精确数值和键盘下钻请使用等价表格`}
        style={{ height: 290 }}
      />
    </div>
  );
}
export function AnalysisChart({
  rows,
  names,
  trend,
  onSelect,
}: {
  rows: AnalysisRecord[];
  names: Record<string, string>;
  trend: boolean;
  onSelect: (row: AnalysisRecord) => void;
}) {
  const groups = new Map<string, AnalysisRecord[]>();
  rows
    .filter((row) => row.value !== null && row.status === 'READY')
    .forEach((row) => {
      const key = JSON.stringify([row.metric, row.currency, row.unit, row.sourceUnit]);
      groups.set(key, [...(groups.get(key) || []), row]);
    });
  return groups.size ? (
    <div className="analysis-charts">
      {[...groups.entries()].map(([key, values]) => (
        <ChartGroup
          key={key}
          rows={values}
          label={`${names[values[0].metric] || values[0].metric} · ${values[0].currency || '币种待确认'} · ${values[0].unit || '单位待确认'}${values[0].sourceUnit !== undefined && values[0].sourceUnit !== values[0].unit ? ` · 来源${values[0].sourceUnit || '单位待确认'}` : ''}`}
          trend={trend}
          onSelect={onSelect}
        />
      ))}
    </div>
  ) : (
    <EmptyState description="当前条件没有可绘制的数据，请查看指标状态与口径说明" />
  );
}
