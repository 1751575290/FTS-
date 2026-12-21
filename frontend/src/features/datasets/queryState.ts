import { useEffect, useMemo, useState } from 'react';
import type { DataQuery, Field, Filter, Sort } from '../../api/types';
export interface FilterDraft {
  companyIds: string[];
  periodFrom: string;
  periodTo: string;
  currency: string;
  search: string;
  searchField: string;
}
export interface BrowserState {
  draft: FilterDraft;
  applied: FilterDraft;
  page: number;
  pageSize: number;
  sort: Sort[];
  columns: string[];
  searchNotice?: string;
  linkedFilters?: Filter[];
  releaseId?: string;
  versionIds?: string[];
  revenueSource?: DataQuery['revenueSource'];
}
export const emptyFilters: FilterDraft = {
  companyIds: [],
  periodFrom: '',
  periodTo: '',
  currency: '',
  search: '',
  searchField: '',
};
export function buildQuery(state: BrowserState): DataQuery {
  const applied = state.applied;
  return {
    companyIds: applied.companyIds,
    ...(applied.periodFrom && { periodFrom: applied.periodFrom }),
    ...(applied.periodTo && { periodTo: applied.periodTo }),
    ...(applied.currency && { currency: applied.currency }),
    ...(state.releaseId && { releaseId: state.releaseId }),
    ...(state.versionIds !== undefined && { versionIds: state.versionIds }),
    ...(state.revenueSource && { revenueSource: state.revenueSource }),
    filters: [
      ...(state.linkedFilters || []),
      ...(applied.search && applied.searchField
        ? [{ field: applied.searchField, operator: 'contains' as const, value: applied.search }]
        : []),
    ],
    sort: state.sort,
    page: state.page,
    pageSize: state.pageSize,
  };
}
type BrowserAction =
  | { type: 'draft'; value: FilterDraft }
  | { type: 'apply' | 'reset' }
  | { type: 'page'; value: { page: number; pageSize: number } }
  | { type: 'sort'; value: Sort[] }
  | { type: 'columns'; value: string[] }
  | { type: 'restore'; value: BrowserState };
const initialState = (): BrowserState => ({
  draft: { ...emptyFilters },
  applied: { ...emptyFilters },
  page: 1,
  pageSize: 50,
  sort: [],
  columns: [],
});
export function stateFromQuery(query: Partial<DataQuery>, columns: string[] = []): BrowserState {
  const filters = {
    ...emptyFilters,
    companyIds: query.companyIds || [],
    periodFrom: query.periodFrom || '',
    periodTo: query.periodTo || '',
    currency: query.currency || '',
  };
  return {
    draft: filters,
    applied: filters,
    page: query.page || 1,
    pageSize: query.pageSize || 50,
    sort: query.sort || [],
    columns,
    linkedFilters: query.filters || [],
    releaseId: query.releaseId,
    versionIds: query.versionIds,
    revenueSource: query.revenueSource,
  };
}
function reconcileSearch(state: BrowserState, fields: Field[]): BrowserState {
  const textFields = fields.filter((field) => field.type === 'string');
  const defaultField =
    textFields.find((field) => field.key.endsWith('Name'))?.key || textFields[0]?.key || '';
  const valid = (field: string) => textFields.some((candidate) => candidate.key === field);
  const discarded = [state.draft, state.applied].some(
    (filter) => filter.search && !valid(filter.searchField),
  );
  const reconcile = (filter: FilterDraft): FilterDraft =>
    valid(filter.searchField) ? filter : { ...filter, searchField: defaultField, search: '' };
  return {
    ...state,
    draft: reconcile(state.draft),
    applied: reconcile(state.applied),
    searchNotice: discarded
      ? '数据集字段已变化，已清除不再适用的关键词，请重新选择检索条件。'
      : state.searchNotice,
  };
}
export function useBrowserState(
  dataset: string,
  fields: Field[],
  incoming?: Partial<DataQuery>,
  restored?: BrowserState,
): [BrowserState, (action: BrowserAction) => void] {
  const key = `fts:rows:${dataset}`;
  const [storedState, setState] = useState<BrowserState>(() => {
    if (restored) return restored;
    if (incoming) return stateFromQuery(incoming);
    try {
      const stored = JSON.parse(sessionStorage.getItem(key) || 'null') as BrowserState | null;
      if (
        stored &&
        Array.isArray(stored.applied.companyIds) &&
        Array.isArray(stored.sort) &&
        Array.isArray(stored.columns)
      )
        return { ...initialState(), ...stored };
    } catch {
      /* A stale preference never blocks the workbench. */
    }
    return initialState();
  });
  const state = useMemo(() => reconcileSearch(storedState, fields), [storedState, fields]);
  useEffect(() => {
    try {
      sessionStorage.setItem(key, JSON.stringify(state));
    } catch {
      /* Storage may be disabled; query state still works in memory. */
    }
  }, [key, state]);
  return [
    state,
    (action) =>
      setState((previous) => {
        const current = reconcileSearch(previous, fields);
        switch (action.type) {
          case 'draft':
            return { ...current, draft: action.value };
          case 'apply':
            return { ...current, applied: { ...current.draft }, page: 1, searchNotice: undefined };
          case 'reset':
            return { ...(incoming ? stateFromQuery(incoming) : initialState()), columns: current.columns };
          case 'page':
            return { ...current, ...action.value };
          case 'sort':
            return { ...current, sort: action.value, page: 1 };
          case 'columns':
            return { ...current, columns: action.value };
          case 'restore':
            return { ...initialState(), ...action.value, page: 1 };
        }
      }),
  ];
}
