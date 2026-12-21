import { useState } from 'react';
import { expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderApp, testUser } from '../test/render';
import { AnalyticsFilters } from '../features/analytics/AnalyticsFilters';
import { FilterBar } from '../features/datasets/FilterBar';
import type { AnalyticsQuery } from '../features/analytics/analyticsTypes';
import type { FilterDraft } from '../features/datasets/queryState';

const user = {
  ...testUser,
  companyIds: ['C001', 'C002', 'C003'],
  companies: [
    { id: 'C001', name: '合成甲公司' },
    { id: 'C002', name: '合成乙公司' },
    { id: 'NO_ACCESS', name: '不可见公司' },
  ],
};
const query: AnalyticsQuery = {
  companyIds: [],
  metricIds: ['revenue'],
  dimension: 'period',
  comparison: 'none',
  filters: [],
  sort: [],
  page: 1,
  pageSize: 50,
};
function Harness({ details = false }: { details?: boolean }) {
  const [draft, setDraft] = useState(query);
  const [applied, setApplied] = useState(query);
  const detail = (value: AnalyticsQuery): FilterDraft => ({
    companyIds: value.companyIds,
    periodFrom: '',
    periodTo: '',
    currency: '',
    searchField: '',
    search: '',
  });
  return (
    <>
      {details ? (
        <FilterBar
          draft={detail(draft)}
          applied={detail(applied)}
          onChange={(value) => setDraft({ ...draft, companyIds: value.companyIds })}
          onApply={() => setApplied(draft)}
          onReset={() => setDraft(query)}
          busy={false}
          searchFields={[]}
        />
      ) : (
        <AnalyticsFilters
          module="revenue"
          draft={draft}
          applied={applied}
          dimensions={[{ key: 'period', label: '期间', type: 'period' }]}
          onChange={setDraft}
          onApply={() => setApplied(draft)}
          onReset={() => {
            const next = { ...applied, companyIds: [] };
            setDraft(next);
            setApplied(next);
          }}
        />
      )}
      <output aria-label="提交公司编码">{JSON.stringify(applied.companyIds)}</output>
    </>
  );
}
it.each([false, true])(
  'shows searchable authorized company names and submits stable IDs (details=%s)',
  async (details) => {
    renderApp(<Harness details={details} />, user);
    const input = screen.getByRole('combobox', { name: details ? '公司范围' : '分析公司范围' });
    await userEvent.click(input);
    // JSDOM cannot lay out the portaled dropdown; exercise its options and emitted query.
    expect(await screen.findByText('合成甲公司', { selector: '.company-option-name' })).toBeInTheDocument();
    expect(screen.queryByText('不可见公司')).not.toBeInTheDocument();
    await userEvent.type(input, '合成乙');
    expect(screen.queryByText('合成甲公司', { selector: '.company-option-name' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByText('合成乙公司', { selector: '.company-option-name' }));
    expect(screen.getByLabelText('提交公司编码')).toHaveTextContent('[]');
    await userEvent.type(input, 'C001');
    await userEvent.click(screen.getByText('合成甲公司', { selector: '.company-option-name' }));
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: details ? '查询' : '应用分析条件' }));
    expect(screen.getByLabelText('提交公司编码')).toHaveTextContent('["C002","C001"]');
    const summary = document.querySelector('.applied-bar') as HTMLElement;
    expect(within(summary).getByText(/合成乙公司.*合成甲公司/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '清空公司选择' }));
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: details ? '查询' : '应用分析条件' }));
    expect(screen.getByLabelText('提交公司编码')).toHaveTextContent('[]');
    expect(within(summary).getByText('全部授权公司')).toBeInTheDocument();
  },
);
it('keeps a company with an unavailable name identifiable and selectable', async () => {
  renderApp(<Harness />, user);
  await userEvent.click(screen.getByRole('combobox', { name: '分析公司范围' }));
  await userEvent.click(await screen.findByText('名称未维护（C003）', { selector: '.company-option-name' }));
  await userEvent.keyboard('{Escape}');
  await userEvent.click(screen.getByRole('button', { name: '应用分析条件' }));
  expect(screen.getByLabelText('提交公司编码')).toHaveTextContent('["C003"]');
});
