import { expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { InvestmentChart } from './InvestmentChart';
import { AccountGuide, assetHint } from '../AccountGuide';
import type { Portfolio, Point } from './investmentData';

const chart = vi.hoisted(() => vi.fn());
it('shows disclosed components when the reported total is missing', () => {
  chart.mockClear();
  const row: Point = { account: null, label: null, id: null, value: null, share: null, income: '8' };
  render(
    <InvestmentChart
      group={{ unit: '元' } as Portfolio}
      topic="profits"
      rows={[row]}
      pct={false}
      open={vi.fn()}
    />,
  );
  expect(chart).toHaveBeenCalled();
  expect(chart.mock.lastCall![0].option.series[1].data).toEqual([8]);
});
vi.mock('../../components/FinancialChart', () => ({
  FinancialChart: (props: unknown) => {
    chart(props);
    return null;
  },
}));
it('keeps the reported total separate from signed components and drills into the original group', () => {
  const row: Point = {
    label: '长期股权投资',
    id: null,
    account: '长期股权投资',
    value: '13',
    share: '100',
    income: '20',
    fair: null,
    loss: '-7',
  };
  const open = vi.fn();
  const view = (pct: boolean) => (
    <InvestmentChart group={{ unit: '元' } as Portfolio} topic="profits" rows={[row]} pct={pct} open={open} />
  );
  const { rerender } = render(view(false));
  const { option, onPoint } = chart.mock.lastCall![0];
  expect(option.series.map((s: { data: unknown[] }) => s.data[0])).toEqual([
    expect.objectContaining({ value: 13 }),
    20,
    null,
    -7,
  ]);
  expect(option.xAxis.data[0]).toContain('1524');
  onPoint(3, 0);
  expect(open).toHaveBeenCalledWith(row, false);
  rerender(view(true));
  expect(chart.mock.lastCall![0].option.series).toHaveLength(1);
  expect(assetHint('长期股权投资基金')).toBe('');
});
it('searches across modules and distinguishes provisions and current losses', () => {
  render(<AccountGuide />);
  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value: '长期股权投资' } });
  expect(screen.getAllByText(/1525/).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/670104/).length).toBeGreaterThan(0);
  fireEvent.change(input, { target: { value: '6603' } });
  expect(screen.getByText('6603 研发费用')).toBeTruthy();
  expect(screen.queryByText(/1525/)).toBeNull();
});
