import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { renderApp } from '../../test/render';
import { plots, clickPlot } from '../../test/plotHarness';
import { RevenueComposition } from './RevenueComposition';
import type { AnalysisRecord } from './analyticsTypes';
vi.mock('@ant-design/plots', async () => ({ Pie: (await import('../../test/plotHarness')).PlotHarness }));
const row: AnalysisRecord = {
  metric: 'revenue',
  dimension: '甲',
  dimensionKey: 'code',
  currency: 'CNY',
  unit: '元',
  sourceUnit: '元',
  value: '100.00',
  status: 'READY',
  share: '100.00',
  shareStatus: 'READY',
};
beforeEach(() => vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800));
afterEach(() => {
  plots.clear();
  vi.restoreAllMocks();
});
it('uses the latest source callback after a refresh without reusing old version scope', () => {
  const old = vi.fn(),
    latest = vi.fn();
  const app = render(<RevenueComposition rows={[row]} truncated={false} onSelect={old} />);
  app.rerender(
    <RevenueComposition rows={[{ ...row, value: '120.00' }]} truncated={false} onSelect={latest} />,
  );
  act(() => clickPlot(screen.getByRole('img'), 0));
  expect(old).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledWith(expect.objectContaining({ value: '120.00' }));
});
it('does not normalize negative or truncated monetary groups into a misleading pie', () => {
  renderApp(<RevenueComposition rows={[{ ...row, value: '-1' }]} truncated={false} onSelect={vi.fn()} />);
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
});
