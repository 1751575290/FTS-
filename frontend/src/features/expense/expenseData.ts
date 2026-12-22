import type { DataQuery } from '../../api/types';
import { formatPercentage } from '../../components/format';
import type { ExpenseRow, ExpenseSection } from './expenseTypes';

export function formatExpenseAmount(value: string | null | undefined) {
  return formatPercentage(value);
}

// Use the four server aggregates and their original denominators, including signed amounts.
export function categorySlice(section: ExpenseSection, category: string): ExpenseSection {
  return {
    ...section,
    title: category + '金额与占比',
    monthly: section.monthly.filter((r) => r.dimension === category),
    rows: section.rows.filter((r) => r.dimension === category),
    query: {
      ...section.query,
      filters: [...section.query.filters, { field: 'accountLevel1', operator: 'eq', value: category }],
    },
  };
}

export function expenseSourceQuery(section: ExpenseSection, row?: ExpenseRow): DataQuery {
  if (!row) return section.query;
  return {
    ...section.query,
    ...(row.period ? { periodFrom: row.period, periodTo: row.period } : {}),
    filters: [
      ...section.query.filters,
      { field: section.dimension, operator: 'eq', value: row.dimension },
      { field: 'amountCurrency', operator: 'eq', value: row.currency },
      { field: 'unit', operator: 'eq', value: row.unit },
    ],
  };
}
export function expenseGroup(row: { currency: string; unit?: string; sourceUnit?: string }) {
  return JSON.stringify([row.currency, row.sourceUnit || row.unit]);
}
