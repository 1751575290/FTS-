import { expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderApp } from '../../test/render';
import { RevenueControls } from './RevenueControls';
import type { AnalyticsQuery } from './analyticsTypes';
const fields = ['projectName', 'mappedRegion', 'accountName', 'counterpartyName', 'period'].map((key) => ({
  key,
  label: key,
  type: 'string',
}));
const draft: AnalyticsQuery = {
  companyIds: ['A'],
  periodFrom: '2025-12',
  periodTo: '2025-12',
  currency: 'CNY',
  filters: [],
  sort: [],
  page: 1,
  pageSize: 100,
  metricIds: ['cost'],
  dimension: 'accountName',
  comparison: 'none',
};
it('stages annual cost comparison without changing company or currency', async () => {
  const onChange = vi.fn();
  renderApp(<RevenueControls draft={draft} fields={fields} onChange={onChange} />);
  await userEvent.click(screen.getByRole('button', { name: '成本结构年度同比' }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      companyIds: ['A'],
      currency: 'CNY',
      periodFrom: '2025-01',
      periodTo: '2025-12',
      comparison: 'previous-year',
      metricIds: ['cost'],
      dimension: 'accountName',
    }),
  );
});
it('keeps fixed snapshots and makes project-region splitting explicit', async () => {
  const onChange = vi.fn();
  renderApp(
    <RevenueControls
      draft={{ ...draft, releaseId: 'locked', versionIds: ['v1'] }}
      fields={fields}
      onChange={onChange}
    />,
  );
  expect(screen.getByRole('button', { name: '成本结构年度同比' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: '游戏分区域' }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ dimension: 'projectRegion', releaseId: 'locked', versionIds: ['v1'] }),
  );
});
