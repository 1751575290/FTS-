import type { DataQuery, DataRow } from '../../api/types';

export interface TaxResult {
  items: DataRow[];
  chartRows: DataRow[];
  total: number;
  page: number;
  pageSize: number;
  chartTruncated: boolean;
  versionIds: string[];
}
export type TaxDataset = 'tax_observation' | 'tax_case';
export const taxText = (row: DataRow, key: string) => String(row.values[key] ?? '');
export function taxRequest(
  report: string,
  dataset: TaxDataset,
  companies: string[],
  period: string,
  search: string,
  page = 1,
): DataQuery {
  return {
    companyIds: companies,
    periodFrom: period || undefined,
    periodTo: period || undefined,
    filters: [
      ...(dataset === 'tax_observation' && report !== 'all'
        ? [{ field: 'report', operator: 'eq' as const, value: report }]
        : []),
      ...(search
        ? [
            {
              field: dataset === 'tax_case' ? 'description' : 'category',
              operator: 'contains' as const,
              value: search,
            },
          ]
        : []),
    ],
    sort:
      dataset === 'tax_case'
        ? [
            { field: 'dueOn', direction: 'asc' },
            { field: 'caseId', direction: 'asc' },
          ]
        : [],
    page,
    pageSize: 20,
  };
}
