import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { adaptor } from '@ant-design/plots/es/core/plots/dual-axes/adaptor';
import { DualAxes as DualAxesPlot } from '@ant-design/plots/es/core/plots/dual-axes';
import { mergeWithArrayCoverage } from '@ant-design/plots/es/core/utils/merge-with-array-coverage';
import { renderApp } from '../../test/render';
import { clickPlot, plots, showPlotTooltip } from '../../test/plotHarness';
import { RevenueOverviewChart } from './RevenueOverviewChart';
import { AnalysisChart } from './AnalysisChart';
import type { AnalysisRecord } from './analyticsTypes';

vi.mock('@ant-design/plots', async () => {
  const { PlotHarness } = await import('../../test/plotHarness');
  return { Column: PlotHarness, Line: PlotHarness, Bar: PlotHarness, DualAxes: PlotHarness };
});
const amount: AnalysisRecord = {
  metric: 'revenue',
  dimension: '2025-12',
  currency: 'CNY',
  unit: '元',
  sourceUnit: '元',
  value: '9007199254740993.01',
  status: 'READY',
};
const rows = [
  amount,
  { ...amount, metric: 'cost', value: '500.01' },
  { ...amount, metric: 'grossMargin', unit: '%', value: '40.25' },
];
beforeEach(() => vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900));
afterEach(() => {
  vi.restoreAllMocks();
  plots.clear();
});
it('keeps missing calendar months empty, breaking the margin line and leaving real source rows selectable', () => {
  const select = vi.fn();
  const periods = ['2025-11', '2025-01', '2025-12'];
  const sparse = periods.flatMap((dimension) => rows.map((row) => ({ ...row, dimension })));
  renderApp(<RevenueOverviewChart rows={sparse} dimension="period" trend onSelect={select} />);
  const chart = screen.getByRole('img');
  const config = plots.get(chart)!.config;
  const layout = config as unknown as {
    scale: { x: { domain: string[] } };
    axis: { x: { labelFormatter: (key: string) => string } };
  };
  const labels = layout.scale.x.domain.map(layout.axis.x.labelFormatter);
  expect(labels.map((label) => label.replace(/\D/g, ''))).toEqual(
    Array.from({ length: 12 }, (_, index) => '2025' + String(index + 1).padStart(2, '0')),
  );
  expect(parseFloat(chart.style.minWidth)).toBeLessThanOrEqual(840);
  const marks = adaptor({
    options: mergeWithArrayCoverage({}, DualAxesPlot.getDefaultOptions(), config),
    chart: {},
  } as Parameters<typeof adaptor>[0]).options.children as {
    type: string;
    data: { row: AnalysisRecord; rowKey: string; amount: number; segment?: string }[];
    encode: { series?: string };
    scale: { y: { key: string } };
  }[];
  const line = marks.find((mark) => mark.type === 'line')!;
  const points = marks.find((mark) => mark.type === 'point')!;
  expect(line.encode.series).toBe('segment');
  expect(line.data[0].segment).not.toEqual(line.data[1].segment);
  expect(line.data[1].segment).toEqual(line.data[2].segment);
  expect(points.scale.y.key).toBe(line.scale.y.key);
  expect(points.data.map((datum) => datum.row.dimension)).toEqual(['2025-01', '2025-11', '2025-12']);
  expect(marks.find((mark) => mark.type === 'interval')!.data).toHaveLength(6);
  expect(config.data).toHaveLength(9);
  act(() => clickPlot(chart, Number(points.data[0].rowKey)));
  expect(select).toHaveBeenCalledExactlyOnceWith(sparse[5]);
});
it('shows an isolated monthly margin as a point and retains the original source identity', () => {
  const select = vi.fn();
  renderApp(<RevenueOverviewChart rows={rows} dimension="period" trend onSelect={select} />);
  const chart = screen.getByRole('img');
  const config = plots.get(chart)!.config;
  const marks = config.children as { type: string; data: { row: AnalysisRecord }[] }[];
  expect(marks.find((mark) => mark.type === 'point')?.data.map((datum) => datum.row)).toEqual([rows[2]]);
  act(() => clickPlot(chart, 2));
  expect(select).toHaveBeenCalledExactlyOnceWith(rows[2]);
});
it('keeps both bar series and the margin color when StrictMode initializes the same config twice', () => {
  renderApp(<RevenueOverviewChart rows={rows} trend onSelect={() => {}} />);
  const config = plots.get(screen.getByRole('img'))!.config;
  for (let pass = 0; pass < 3; pass++) {
    // The installed plot reuses the children array; cloning it would hide the regression.
    const options = mergeWithArrayCoverage({}, DualAxesPlot.getDefaultOptions(), config);
    const adapted = adaptor({ options, chart: {} } as Parameters<typeof adaptor>[0]).options;
    const children = adapted.children as {
      type: string;
      encode: { color: string };
      scale: {
        color: { domain: string[]; range: string[] };
        y: { key: string };
      };
      transform?: { type: string }[];
      data: { metric: string }[];
    }[];
    expect(children).toHaveLength(2);
    for (const child of children) {
      expect(child.encode.color).toBe('metric');
      expect(child.scale.color).toMatchObject({
        domain: ['营业收入', '营业成本', '毛利率'],
        range: ['#fc761d', '#8b9098', '#262626'],
      });
    }
    expect(children[0].transform).toContainEqual({ type: 'dodgeX' });
    expect(new Set(children[0].data.map((datum) => datum.metric))).toEqual(new Set(['营业收入', '营业成本']));
    expect(children[0].scale.y.key).not.toBe(children[1].scale.y.key);
  }
});
it('keeps the whole-scope margin visible as a selectable point when aggregation is cancelled', () => {
  const selected = vi.fn();
  const whole = rows.map((row) => ({ ...row, dimension: '所选范围' }));
  renderApp(<RevenueOverviewChart rows={whole} trend={false} dimension="none" onSelect={selected} />);
  const chart = screen.getByRole('img');
  const config = plots.get(chart)!.config;
  const adapted = adaptor({
    options: mergeWithArrayCoverage({}, DualAxesPlot.getDefaultOptions(), config),
    chart: {},
  } as Parameters<typeof adaptor>[0]).options;
  const marks = adapted.children as { type: string; data: { row: AnalysisRecord }[] }[];
  expect(marks.find((mark) => mark.type === 'point')?.data.map((datum) => datum.row)).toEqual([whole[2]]);
  expect(screen.queryByText(/按分组汇总/)).not.toBeInTheDocument();
  act(() => clickPlot(chart, 2));
  expect(selected).toHaveBeenCalledExactlyOnceWith(whole[2]);
});
it('separates amount and percentage axes and keeps currencies and source units independent', () => {
  const selected = vi.fn();
  renderApp(
    <RevenueOverviewChart
      rows={[
        ...rows,
        ...rows.map((row) => ({ ...row, currency: 'USD' })),
        ...rows.map((row) => ({
          ...row,
          sourceUnit: '万元',
          unit: row.metric === 'grossMargin' ? '%' : '万元',
        })),
      ]}
      trend
      onSelect={selected}
    />,
  );
  expect(screen.getAllByRole('img')).toHaveLength(3);
  const plot = [...plots.values()][0].config;
  const children = plot.children as {
    data: { row: AnalysisRecord }[];
    axis: { y: { title: string; position?: string } };
  }[];
  expect(children[0].data.map((datum) => datum.row.metric)).toEqual(['revenue', 'cost']);
  expect(children[1].data.map((datum) => datum.row.metric)).toEqual(['grossMargin']);
  expect(children[1].axis.y).toMatchObject({ position: 'right', title: '毛利率（%）' });
  act(() => clickPlot(screen.getAllByRole('img')[0], 2));
  expect(selected).toHaveBeenCalledExactlyOnceWith(rows[2]);
  showPlotTooltip(screen.getAllByRole('img')[0], 0);
  expect(screen.getByText(/9,007,199,254,740,993.01/)).toBeInTheDocument();
});
it('comparison bars distinguish current and prior selection without rounding displayed money', () => {
  const selected = vi.fn();
  const row = {
    ...amount,
    comparison: { status: 'READY', value: '100.01', change: '9007199254740893.00', changeRate: null },
  };
  renderApp(
    <AnalysisChart
      rows={[row]}
      names={{ revenue: '营业收入' }}
      trend={false}
      horizontal
      compare
      onSelect={selected}
    />,
  );
  const chart = screen.getByRole('img');
  expect(plots.get(chart)?.config.data).toHaveLength(2);
  act(() => clickPlot(chart, 1));
  expect(selected).toHaveBeenCalledExactlyOnceWith(row, true);
  showPlotTooltip(chart, 1);
  expect(screen.getByText(/基期 100.01/)).toBeInTheDocument();
});

it('aligns product amounts and margin in the same category order through the real chart adapter', () => {
  const selected = vi.fn();
  const products: AnalysisRecord[] = [
    { ...amount, dimension: '产品甲', value: '100' },
    { ...amount, dimension: '产品乙', value: '80' },
    { ...amount, dimension: '产品丙', value: '60' },
    { ...amount, metric: 'cost', dimension: '产品乙', value: '70' },
    { ...amount, metric: 'cost', dimension: '产品丙', value: '30' },
    { ...amount, metric: 'cost', dimension: '产品甲', value: '20' },
    { ...amount, metric: 'grossMargin', unit: '%', dimension: '产品丙', value: '50' },
    { ...amount, metric: 'grossMargin', unit: '%', dimension: '产品甲', value: '80' },
    { ...amount, metric: 'grossMargin', unit: '%', dimension: '产品乙', value: '12.5' },
  ];
  renderApp(<RevenueOverviewChart rows={products} trend={false} onSelect={selected} />);
  const chart = screen.getByRole('img');
  const config = plots.get(chart)!.config;
  const adapted = adaptor({ options: { ...config }, chart: {} } as Parameters<typeof adaptor>[0]).options;
  const children = adapted.children as { type: string; data: { key: string; row: AnalysisRecord }[] }[];
  expect(children).toHaveLength(2);
  const line = children.find((child) => child.type === 'line')!;
  expect(line.data.map((datum) => datum.row.dimension)).toEqual(['产品甲', '产品乙', '产品丙']);
  expect(line.data.map((datum) => datum.row.metric)).toEqual(['grossMargin', 'grossMargin', 'grossMargin']);
  const bars = children.find((child) => child.type === 'interval')!;
  expect(bars.data).toHaveLength(6);
  expect(new Set(bars.data.map((datum) => datum.key)).size).toBe(3);
  const chosen = config.data.findIndex((datum: { row: AnalysisRecord }) => datum.row === products[7]);
  act(() => clickPlot(chart, chosen));
  expect(selected).toHaveBeenCalledExactlyOnceWith(products[7]);
});

it('pages whole product groups together and retains the full product and exact row for drilldown', async () => {
  const selected = vi.fn();
  const products = Array.from({ length: 12 }, (_, index) =>
    rows.map((row) => ({ ...row, dimension: `合成产品${index + 1}` })),
  ).flat();
  renderApp(<RevenueOverviewChart rows={products} trend={false} onSelect={selected} />);
  const chart = screen.getByRole('img', { name: /左轴金额、右轴毛利率/ });
  expect(new Set(plots.get(chart)!.config.data.map((datum: { key: string }) => datum.key)).size).toBe(10);
  await userEvent.click(screen.getByRole('button', { name: '下一页' }));
  const { config } = plots.get(chart)!;
  expect(new Set(config.data.map((datum: { label: string }) => datum.label))).toEqual(
    new Set(['合成产品11', '合成产品12']),
  );
  expect(config.data).toHaveLength(6);
  act(() => clickPlot(chart, 0));
  expect(selected).toHaveBeenCalledExactlyOnceWith(products[30]);
});
