import { expect, it } from 'vitest';
import { expenseSourceQuery } from './expenseData';
import type { ExpenseSection, ExpenseRow } from './expenseTypes';

it('pins full exports and point drilldowns to the exact section filters and month', () => {
  const section = {
    id: 'x',
    title: 'x',
    rows: [],
    monthly: [],
    totals: [],
    truncated: false,
    comparisonQueries: {},
    dimension: 'departmentName',
    query: {
      companyIds: ['A'],
      periodFrom: '2025-01',
      periodTo: '2025-12',
      filters: [{ field: 'expenseAccountLevel2', operator: 'eq', value: '职工薪酬' }],
      versionIds: ['v1'],
      sort: [],
      page: 1,
      pageSize: 50,
    },
  } as ExpenseSection;
  const row = { dimension: null, currency: 'CNY', unit: '元', period: '2025-12', value: '10' } as ExpenseRow;
  expect(expenseSourceQuery(section)).toEqual(section.query);
  const query = expenseSourceQuery(section, row);
  expect(query.versionIds).toEqual(['v1']);
  expect(query.periodFrom).toBe('2025-12');
  expect(query.filters).toEqual([
    ...section.query.filters,
    { field: 'departmentName', operator: 'eq', value: null },
    { field: 'amountCurrency', operator: 'eq', value: 'CNY' },
    { field: 'unit', operator: 'eq', value: '元' },
  ]);
  expect(section.query.filters).toHaveLength(1);
});
