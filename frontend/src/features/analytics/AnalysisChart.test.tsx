import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderApp } from '../../test/render';
import { clickPlot, plots, showPlotTooltip } from '../../test/plotHarness';
import { AnalysisChart } from './AnalysisChart';
import type { AnalysisRecord } from './analyticsTypes';

vi.mock('@ant-design/plots', async () => {
  const { PlotHarness } = await import('../../test/plotHarness');
  return { Bar: PlotHarness, Column: PlotHarness, Line: PlotHarness };
});

const row: AnalysisRecord = {
  metric: 'revenue',
  dimension: '合成项目',
  currency: 'CNY',
  unit: '元',
  value: '9007199254740993.01',
  status: 'READY',
};
const names = { revenue: '营业收入' };
beforeEach(() => vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900));
afterEach(() => {
  vi.restoreAllMocks();
  plots.clear();
});

it('keeps monetary groups separate and excludes pending or absent values while retaining zero and negative values', () => {
  renderApp(
    <AnalysisChart
      names={names}
      trend={false}
      onSelect={vi.fn()}
      rows={[
        row,
        { ...row, dimension: '零值', value: '0.00' },
        { ...row, dimension: '负值', value: '-12.34' },
        { ...row, value: null },
        { ...row, status: 'PENDING' },
        { ...row, currency: 'USD' },
        { ...row, unit: '万元' },
        { ...row, sourceUnit: '万元' },
      ]}
    />,
  );
  expect(screen.getAllByRole('img')).toHaveLength(4);
  expect([...plots.values()].map((plot) => plot.config.data.length)).toEqual([3, 1, 1, 1]);
  expect([...plots.values()][0].config.data.map((datum: { row: AnalysisRecord }) => datum.row.value)).toEqual(
    ['9007199254740993.01', '0.00', '-12.34'],
  );
});

it('shows the original decimal string in the tooltip and treats dimension names as text', () => {
  const dimension = '<img src=x onerror=alert(1)>';
  renderApp(<AnalysisChart names={names} trend={false} onSelect={vi.fn()} rows={[{ ...row, dimension }]} />);
  const { config } = [...plots.values()][0];
  const tooltipConfig = config.tooltip as {
    title: string;
    items: ((datum: unknown) => { name: string; value: string })[];
  };
  const tooltip = {
    title: config.data[0][tooltipConfig.title],
    items: tooltipConfig.items.map((item) => item(config.data[0])),
  };
  const content = (config.interaction as any).tooltip.render({}, tooltip);
  const { container } = render(content);
  expect(container.textContent).toContain(`${dimension}\n9,007,199,254,740,993.01 CNY 元`);
  expect(container.querySelector('img')).toBeNull();
});

it('formats percentage axes and labels as percentages without monetary abbreviations or rescaling', () => {
  const margin = {
    ...row,
    metric: 'grossMargin',
    unit: '%',
    value: '-12345.6789',
    comparison: { status: 'READY', value: '876543.2199', change: '-888888.8988', changeRate: null },
  };
  renderApp(
    <AnalysisChart
      names={{ grossMargin: '毛利率' }}
      rows={[margin]}
      trend={false}
      horizontal
      compare
      comparisonLabel="上年同期"
      showValues
      onSelect={vi.fn()}
    />,
  );
  const { config } = [...plots.values()][0];
  expect((config.axis as any).y.labelFormatter(-10000)).toBe('-10,000.00%');
  expect((config.axis as any).y.labelFormatter(100)).toBe('100.00%');
  expect(config.data.map((datum: any) => datum.amount)).toEqual([-12345.6789, 876543.2199]);
  expect((config.label as any).text(config.data[0])).toBe('-12,345.68%');
  expect((config.label as any).text(config.data[1])).toBe('876,543.22%');
  expect((config.tooltip as any).items[0](config.data[0]).value).toBe('本期 -12,345.68%');
  expect((config.tooltip as any).items[0](config.data[1]).value).toBe('上年同期 876,543.22%');
});

it('keeps null categories distinct from literal empty-value labels and drills the original row', () => {
  const onSelect = vi.fn();
  const rows = [
    { ...row, dimension: null },
    { ...row, dimension: '空值' },
  ];
  renderApp(<AnalysisChart names={names} trend={false} onSelect={onSelect} rows={rows} />);
  const chart = screen.getByRole('img');
  const { config } = plots.get(chart)!;
  expect(new Set(config.data.map((datum: { key: string }) => datum.key)).size).toBe(2);
  act(() => clickPlot(chart, 1));
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(rows[1]);
  act(() => clickPlot(chart, 0));
  expect(onSelect).toHaveBeenLastCalledWith(rows[0]);
});

it('uses updated rows and callback after a query change without registering duplicate click handlers', () => {
  const oldSelection = vi.fn();
  const newSelection = vi.fn();
  const { rerender, unmount } = render(
    <AnalysisChart names={names} trend={false} onSelect={oldSelection} rows={[row]} />,
  );
  const chart = screen.getByRole('img');
  const initial = plots.get(chart)!;
  const updatedRow = { ...row, dimension: '2026-12', value: '123.4500' };
  rerender(<AnalysisChart names={names} trend={false} onSelect={newSelection} rows={[updatedRow]} />);
  expect(plots.get(chart)).toBe(initial);
  expect(initial.handlers.get('element:click')!.size).toBe(1);
  act(() => clickPlot(chart, 0));
  expect(oldSelection).not.toHaveBeenCalled();
  expect(newSelection).toHaveBeenCalledExactlyOnceWith(updatedRow);
  unmount();
  expect(plots.size).toBe(0);
});

it('retains the explicit empty state when no values are ready', () => {
  renderApp(
    <AnalysisChart names={names} trend={false} onSelect={vi.fn()} rows={[{ ...row, status: 'PENDING' }]} />,
  );
  expect(screen.getByText('当前条件没有可绘制的数据，请查看指标状态与口径说明')).toBeInTheDocument();
  expect(screen.queryByRole('img', { name: /精确数值和键盘下钻/ })).toBeNull();
});

it('keeps an undefined project margin expandable and collapsible without plotting a fabricated zero', async () => {
  const parent: AnalysisRecord = {
    ...row,
    metric: 'grossMargin',
    unit: '%',
    value: null,
    status: 'UNDEFINED',
    projectGroup: '20018',
    projectChildCount: 2,
  };
  const toggle = vi.fn();
  const { rerender } = renderApp(
    <AnalysisChart
      names={{ grossMargin: '毛利率' }}
      trend={false}
      horizontal
      rows={[parent]}
      onSelect={vi.fn()}
      projectExpansion={{ expanded: [], onToggle: toggle, busy: false }}
    />,
  );
  await userEvent.click(screen.getByRole('button', { name: '展开合成项目' }));
  expect(toggle).toHaveBeenLastCalledWith(parent);
  expect([...plots.values()][0].config.data).toEqual([]);
  const child = {
    ...parent,
    projectId: '2001804',
    dimension: '合成项目韩国',
    value: '-50.00',
    status: 'READY',
  };
  rerender(
    <AnalysisChart
      names={{ grossMargin: '毛利率' }}
      trend={false}
      horizontal
      rows={[parent, child]}
      onSelect={vi.fn()}
      projectExpansion={{ expanded: ['20018'], onToggle: toggle, busy: false }}
    />,
  );
  expect([...plots.values()][0].config.data.map((point: any) => point.row)).toEqual([child]);
  await userEvent.click(screen.getByRole('button', { name: '收起合成项目' }));
  expect(toggle).toHaveBeenLastCalledWith(parent);
});

it('uses the selected trend tooltip row and the current drilldown callback', async () => {
  const oldSelect = vi.fn();
  const currentSelect = vi.fn();
  const rows = [
    { ...row, dimension: '2026-10' },
    { ...row, dimension: '2026-11' },
  ];
  const { rerender } = render(<AnalysisChart names={names} trend={true} onSelect={oldSelect} rows={rows} />);
  rerender(<AnalysisChart names={names} trend={true} onSelect={currentSelect} rows={rows} />);
  showPlotTooltip(screen.getByRole('img'), 1);
  await userEvent.click(screen.getByRole('button', { name: '查看来源明细' }));
  expect(oldSelect).not.toHaveBeenCalled();
  expect(currentSelect).toHaveBeenCalledExactlyOnceWith(rows[1]);
});
