import { useLayoutEffect, useRef } from 'react';
import { init, use, type EChartsCoreOption } from 'echarts/core';
import { BarChart, LineChart, PieChart, TreemapChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent, DataZoomComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import { financialChartTheme } from '../styles/chartTheme';

use([
  BarChart,
  LineChart,
  PieChart,
  TreemapChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  SVGRenderer,
]);

export function FinancialChart({
  label,
  option,
  onPoint,
  height = 395,
}: {
  label: string;
  option: EChartsCoreOption;
  onPoint: (series: number, index: number, datum: unknown) => void;
  height?: number;
}) {
  const container = useRef<HTMLDivElement>(null);
  const click = useRef(onPoint);
  useLayoutEffect(() => {
    click.current = onPoint;
  }, [onPoint]);
  useLayoutEffect(() => {
    const el = container.current!;
    if (!el.clientWidth) return;
    const chart = init(el, financialChartTheme, { renderer: 'svg' });
    chart.setOption({ animation: false, ...option });
    chart.on('click', (p) => {
      if (p.componentType === 'series') click.current(p.seriesIndex ?? 0, p.dataIndex, p.data);
    });
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(el);
    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [option]);
  return <div ref={container} role="img" aria-label={label} style={{ height, width: '100%', minWidth: 0 }} />;
}
