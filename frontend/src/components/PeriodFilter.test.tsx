import { useState } from 'react';
import { expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Button } from 'antd';
import { renderApp, setDateField } from '../test/render';
import { AnalyticsFilters } from '../features/analytics/AnalyticsFilters';
import type { AnalyticsQuery } from '../features/analytics/analyticsTypes';

const initial: AnalyticsQuery = {
  companyIds: [],
  metricIds: ['revenue'],
  dimension: 'period',
  comparison: 'none',
  filters: [],
  sort: [],
  page: 1,
  pageSize: 50,
  periodFrom: '2025-01',
  periodTo: '2025-12',
};
function Harness({ query = initial }: { query?: AnalyticsQuery }) {
  const [draft, setDraft] = useState(query);
  const [applied, setApplied] = useState(query);
  return (
    <>
      <AnalyticsFilters
        module="revenue"
        draft={draft}
        applied={applied}
        dimensions={[{ key: 'period', label: '期间', type: 'period' }]}
        onChange={setDraft}
        onApply={() => setApplied(draft)}
        onReset={() => {
          const next = { ...applied, periodFrom: undefined, periodTo: undefined };
          setDraft(next);
          setApplied(next);
        }}
      />
      <output aria-label="已提交期间">
        {JSON.stringify([applied.periodFrom || '', applied.periodTo || ''])}
      </output>
      <Button onClick={() => setDraft(initial)}>恢复默认期间</Button>
    </>
  );
}
it('selects both months in one range popup and applies them together', async () => {
  renderApp(<Harness />);
  await userEvent.click(screen.getByLabelText('分析开始期间'));
  await userEvent.click(screen.getByTitle('2025-02'));
  await userEvent.click(screen.getByTitle('2025-09'));
  expect(screen.getByLabelText('已提交期间')).toHaveTextContent('["2025-01","2025-12"]');
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  expect(screen.getByLabelText('已提交期间')).toHaveTextContent('["2025-02","2025-09"]');
});
it('retains open-ended month filtering and clear/reset behavior', async () => {
  renderApp(<Harness query={{ ...initial, periodFrom: undefined, periodTo: undefined }} />);
  await setDateField('分析开始期间', '2024-11');
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  expect(screen.getByLabelText('已提交期间')).toHaveTextContent('["2024-11",""]');
  await setDateField('分析结束期间', '2025-02');
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  expect(screen.getByLabelText('已提交期间')).toHaveTextContent('["2024-11","2025-02"]');
  await userEvent.click(screen.getByRole('button', { name: '清空期间范围' }));
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  expect(screen.getByLabelText('已提交期间')).toHaveTextContent('["",""]');
  await userEvent.click(screen.getByRole('button', { name: '恢复默认期间' }));
  expect(screen.getByLabelText('分析开始期间')).toHaveValue('2025-01');
  expect(screen.getByLabelText('分析结束期间')).toHaveValue('2025-12');
});
it.each(['分析开始期间', '分析结束期间'])('clears only the manually erased endpoint: %s', async (label) => {
  renderApp(<Harness />);
  await userEvent.clear(screen.getByLabelText(label));
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  expect(screen.getByLabelText('已提交期间')).toHaveTextContent(
    label === '分析开始期间' ? '["","2025-12"]' : '["2025-01",""]',
  );
});
