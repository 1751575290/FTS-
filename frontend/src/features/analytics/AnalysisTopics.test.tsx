import { expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderApp } from '../../test/render';
import { AnalysisTopics } from './AnalysisTopics';
import type { AnalyticsQuery } from './analyticsTypes';

const datasets = [
  {
    id: 'investment_position',
    module: 'investment',
    name: '持仓',
    fields: [
      { key: 'category', type: 'string', label: '类别' },
      { key: 'investeeName', type: 'string', label: '项目' },
    ],
  },
  {
    id: 'fund_position',
    module: 'investment',
    name: '基金',
    fields: [{ key: 'fundId', type: 'string', label: '基金' }],
  },
];
const query: AnalyticsQuery = {
  companyIds: ['C001'],
  periodFrom: '2025-12',
  currency: 'USD',
  asOfDate: '2025-12-31',
  filters: [],
  sort: [],
  page: 1,
  pageSize: 50,
  metricIds: ['carryingValue'],
  dimension: 'category',
  comparison: 'none',
};

it.each([
  { ...query, versionIds: ['immutable-position-version'] },
  { ...query, versionIds: [] },
  { ...query, filters: [{ field: 'investeeName', operator: 'eq' as const, value: '合成项目' }] },
])('blocks switching dataset when pinned versions or field filters would no longer apply', async (draft) => {
  const change = vi.fn();
  renderApp(<AnalysisTopics module="investment" datasets={datasets} draft={draft} onChange={change} />);
  expect(screen.getByRole('button', { name: '基金管理' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: '基金管理' }));
  expect(change).not.toHaveBeenCalled();
});

it('keeps currency, date, company and period when selecting an available fund topic', async () => {
  const change = vi.fn();
  renderApp(<AnalysisTopics module="investment" datasets={datasets} draft={query} onChange={change} />);
  await userEvent.click(screen.getByRole('button', { name: '基金管理' }));
  expect(change).toHaveBeenCalledWith(
    expect.objectContaining({
      companyIds: ['C001'],
      periodFrom: '2025-12',
      currency: 'USD',
      asOfDate: '2025-12-31',
      metricIds: ['fundCarryingValue'],
      dimension: 'fundId',
    }),
  );
});
