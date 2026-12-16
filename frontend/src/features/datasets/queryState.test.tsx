import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { buildQuery, emptyFilters, useBrowserState } from './queryState';
import { formatDecimal } from '../../components/format';

describe('financial presentation and server query state', () => {
  it('keeps large decimal precision and distinguishes unknown from zero', () => {
    expect(formatDecimal('9007199254740993.01')).toBe('9,007,199,254,740,993.01');
    expect(formatDecimal('-1234.5678')).toBe('-1,234.5678');
    expect(formatDecimal('0')).toBe('0.00');
    expect(formatDecimal(null)).toBe('—');
  });
  it('encodes only applied dimensions without losing search punctuation or numeric-looking codes', () => {
    const result = buildQuery({
      draft: emptyFilters,
      applied: {
        companyIds: ['001'],
        periodFrom: '2025-01',
        periodTo: '2025-12',
        currency: 'CNY',
        search: '研发 & 海外',
        searchField: 'accountName',
      },
      page: 3,
      pageSize: 50,
      sort: [{ field: 'amount', direction: 'desc' }],
      columns: [],
    });
    expect(result).toEqual({
      companyIds: ['001'],
      periodFrom: '2025-01',
      periodTo: '2025-12',
      currency: 'CNY',
      filters: [{ field: 'accountName', operator: 'contains', value: '研发 & 海外' }],
      sort: [{ field: 'amount', direction: 'desc' }],
      page: 3,
      pageSize: 50,
    });
  });
  it('does not query draft edits, applies atomically, and restores applied filters after drilldown', () => {
    const fields = [{ key: 'accountName', label: '科目名称', type: 'string' }];
    const hook = renderHook(() => useBrowserState('expense', fields));
    act(() =>
      hook.result.current[1]({ type: 'draft', value: { ...hook.result.current[0].draft, search: '研发' } }),
    );
    expect(buildQuery(hook.result.current[0]).filters).toEqual([]);
    expect(hook.result.current[0].draft.search).toBe('研发');
    act(() => hook.result.current[1]({ type: 'apply' }));
    expect(buildQuery(hook.result.current[0]).filters).toEqual([
      { field: 'accountName', operator: 'contains', value: '研发' },
    ]);
    act(() => hook.result.current[1]({ type: 'page', value: { page: 2, pageSize: 50 } }));
    hook.unmount();
    const restored = renderHook(() => useBrowserState('expense', fields));
    expect(restored.result.current[0].page).toBe(2);
    expect(restored.result.current[0].applied.search).toBe('研发');
    const other = renderHook(() => useBrowserState('revenue_cost', fields));
    expect(other.result.current[0].applied.search).toBe('');
  });
});
