import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { screen, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderApp } from '../../test/render';
import { clickPlot, plots, showPlotTooltip } from '../../test/plotHarness';
import { AnalysisResults } from './AnalysisResults';
import type { AnalysisRecord, AnalyticsQuery, AnalyticsResult } from './analyticsTypes';

vi.mock('@ant-design/plots', async () => {
  const { PlotHarness } = await import('../../test/plotHarness');
  return { Bar: PlotHarness, Column: PlotHarness, Line: PlotHarness };
});
beforeEach(() => vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000));
afterEach(() => {
  vi.restoreAllMocks();
  plots.clear();
});
const row: AnalysisRecord = {
  metric: 'grossProfit',
  dimension: '合成项目',
  dimensionKey: '["20018"]',
  projectGroup: '20018',
  currency: 'CNY',
  unit: '元',
  sourceUnit: '元',
  value: '-1000.00',
  status: 'READY',
  comparison: { status: 'READY', value: '-2000.00' },
};
const margin = { ...row, metric: 'grossMargin', unit: '%', value: '-5.00' };
const applied: AnalyticsQuery = {
  companyIds: ['C001'],
  periodFrom: '2025-01',
  periodTo: '2025-12',
  metricIds: ['grossProfit', 'grossMargin'],
  dimension: 'projectName',
  comparison: 'none',
  filters: [],
  sort: [],
  page: 1,
  pageSize: 100,
};
const data: AnalyticsResult = {
  version: 'synthetic',
  scope: applied,
  readiness: { status: 'READY', reasons: [], groupsTruncated: false },
  metrics: [],
  table: [row, margin],
  breakdowns: [row, margin],
  series: [],
  sourceVersions: [],
  ruleVersions: [],
};
function open(mode = 'chart', metric = 'grossProfit', query = applied, onDrill = vi.fn()) {
  return renderApp(
    <AnalysisResults
      data={data}
      datasets={[]}
      applied={query}
      module="revenue"
      busy={false}
      mode={mode}
      chartMode="breakdown"
      setMode={() => {}}
      setChartMode={() => {}}
      onDrill={onDrill}
      activeMetric={metric}
    />,
  );
}
it('replaces the separate loss table with a live threshold and inline current-period chart marker', async () => {
  const drill = vi.fn();
  open('chart', 'grossProfit', { ...applied, comparison: 'previous-year' }, drill);
  const input = screen.getByRole('spinbutton', { name: '亏损阈值（元）' });
  expect(input).toHaveValue('1000.00');
  expect(screen.queryByRole('region', { name: '亏损项目分析' })).toBeNull();
  const chart = screen.getByRole('img', { name: /毛利 · CNY/ });
  let config = plots.get(chart)!.config;
  const fill = (datum: unknown) => (plots.get(chart)!.config.style as any).fill(datum);
  expect(fill(config.data[0])).not.toBe(fill(config.data[1]));
  expect((config.axis as any).x.labelFormatter('0')).toContain('亏损达阈值');
  showPlotTooltip(chart, 0);
  expect(screen.getByText(/亏损达阈值 · 本期毛利/)).toBeInTheDocument();
  act(() => clickPlot(chart, 0));
  expect(drill).toHaveBeenLastCalledWith(row, 'projectName', undefined);
  const markedFill = fill(config.data[0]);
  const priorFill = fill(config.data[1]);
  await userEvent.clear(input);
  await userEvent.type(input, '1001');
  await userEvent.tab();
  config = plots.get(chart)!.config;
  expect(fill(config.data[0])).not.toBe(markedFill);
  expect(fill(config.data[1])).toBe(priorFill);
  expect((config.axis as any).x.labelFormatter('0')).not.toContain('亏损达阈值');
});
it('marks the existing margin table from loss amount, retains source actions and remembers a valid threshold', async () => {
  const drill = vi.fn();
  const view = open('table', 'grossMargin', applied, drill);
  const table = screen.getByRole('table', { name: '分析等价表格' });
  expect(within(table).getByText('亏损达阈值')).toBeInTheDocument();
  await userEvent.click(within(table).getByRole('button', { name: '查看来源明细' }));
  expect(drill).toHaveBeenLastCalledWith(margin, 'projectName');
  const input = screen.getByRole('spinbutton', { name: '亏损阈值（元）' });
  await userEvent.clear(input);
  await userEvent.type(input, '1500');
  await userEvent.tab();
  expect(within(table).queryByText('亏损达阈值')).toBeNull();
  view.unmount();
  open('chart', 'grossMargin');
  expect(screen.getByRole('spinbutton', { name: '亏损阈值（元）' })).toHaveValue('1500.00');
  await userEvent.clear(screen.getByRole('spinbutton', { name: '亏损阈值（元）' }));
  await userEvent.tab();
  expect(screen.getByRole('spinbutton', { name: '亏损阈值（元）' })).toHaveValue('1500.00');
});
it('does not apply a project loss threshold to monthly or other dimension aggregates', () => {
  open('chart', 'grossProfit', { ...applied, dimension: 'period' });
  expect(screen.queryByRole('spinbutton', { name: '亏损阈值（元）' })).toBeNull();
});
